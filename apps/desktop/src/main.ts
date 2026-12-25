import { app, BrowserWindow, dialog, ipcMain, safeStorage } from "electron";
import * as path from "path";
import * as fs from "fs";
import log from "electron-log";
import { chooseAppPort } from "./app-port";
import { BackendManager } from "./backend-manager";
import { LlamafileManager } from "./llamafile-manager";
import { findFreePort } from "./port-finder";

const isDev = process.argv.includes("--dev");

let mainWindow: BrowserWindow | null = null;
let backendManager: BackendManager | null = null;
let llamafileManager: LlamafileManager | null = null;
let isQuitting = false;

async function createWindow(port: number): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    title: "FOLIO Mapper",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (isDev) {
    await mainWindow.loadURL("http://localhost:5173");
    mainWindow.webContents.openDevTools();
  } else {
    await mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function registerAuthIPC(): void {
  ipcMain.handle("auth:get-local-token", () => {
    return backendManager?.localToken ?? null;
  });
}

function getKeychainPath(): string {
  return path.join(app.getPath("userData"), "api-keys.json");
}

function readKeychainFile(): Record<string, string> {
  try {
    const raw = fs.readFileSync(getKeychainPath(), "utf-8");
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}

function writeKeychainFile(data: Record<string, string>): void {
  fs.writeFileSync(getKeychainPath(), JSON.stringify(data, null, 2), "utf-8");
}

function registerKeychainIPC(): void {
  ipcMain.handle("keychain:is-available", () => {
    return safeStorage.isEncryptionAvailable();
  });

  ipcMain.handle("keychain:get-key", (_event, provider: string) => {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const data = readKeychainFile();
    const encrypted = data[provider];
    if (!encrypted) return null;
    try {
      return safeStorage.decryptString(Buffer.from(encrypted, "base64"));
    } catch {
      return null;
    }
  });

  ipcMain.handle("keychain:set-key", (_event, provider: string, apiKey: string) => {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("Encryption not available");
    }
    const data = readKeychainFile();
    data[provider] = safeStorage.encryptString(apiKey).toString("base64");
    writeKeychainFile(data);
  });

  ipcMain.handle("keychain:delete-key", (_event, provider: string) => {
    const data = readKeychainFile();
    delete data[provider];
    writeKeychainFile(data);
  });

  ipcMain.handle("keychain:list-providers", () => {
    if (!safeStorage.isEncryptionAvailable()) return [];
    return Object.keys(readKeychainFile());
  });

  ipcMain.handle("keychain:clear-all", () => {
    try {
      fs.unlinkSync(getKeychainPath());
    } catch {
      // File didn't exist
    }
  });
}

function registerLlamafileIPC(): void {
  ipcMain.handle("llamafile:get-status", () => {
    return llamafileManager?.getStatus() ?? { state: "idle" };
  });

  ipcMain.handle("llamafile:get-port", () => {
    return llamafileManager?.getPort() ?? null;
  });

  ipcMain.handle("llamafile:list-models", () => {
    return llamafileManager?.listModels() ?? [];
  });

  ipcMain.handle("llamafile:download-model", async (_event, modelId: string) => {
    if (!llamafileManager) throw new Error("Llamafile manager not initialized");
    await llamafileManager.downloadModel(modelId);
  });

  ipcMain.handle("llamafile:delete-model", (_event, modelId: string) => {
    if (!llamafileManager) throw new Error("Llamafile manager not initialized");
    llamafileManager.deleteModel(modelId);
  });

  ipcMain.handle("llamafile:set-active-model", async (_event, modelId: string) => {
    if (!llamafileManager) throw new Error("Llamafile manager not initialized");
    llamafileManager.setActiveModel(modelId);
    // Restart llamafile if currently running
    const status = llamafileManager.getStatus();
    if (status.state === "ready") {
      await llamafileManager.restart();
    }
  });

  ipcMain.handle("llamafile:get-active-model", () => {
    return llamafileManager?.getActiveModel() ?? null;
  });
}

/** Ask whether to open without the saved sessions. Returns false to quit. */
async function confirmWithoutSessions(): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    type: "warning",
    title: "FOLIO Mapper",
    message: "Your saved sessions are not available right now",
    detail:
      "Another program is using the network port that FOLIO Mapper keeps for itself. " +
      "Your sessions are safe. To see them, quit, close the other program or restart " +
      "your computer, and open FOLIO Mapper again.",
    buttons: ["Quit", "Open Without Them"],
    defaultId: 0,
    cancelId: 0,
  });
  return response === 1;
}

/** Ask whether to start the backend again. Returns false to quit. */
async function confirmBackendStart(
  message: string,
  detail: string,
  retry: string,
): Promise<boolean> {
  const options: Electron.MessageBoxOptions = {
    type: "error",
    title: "FOLIO Mapper",
    message,
    detail: `${detail}\n\nLog file: ${log.transports.file.getFile().path}`,
    buttons: [retry, "Quit"],
    defaultId: 0,
    cancelId: 1,
  };
  const { response } = mainWindow
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options);
  return response === 0;
}

/** Start the backend, and offer another try each time it fails. Returns false to quit. */
async function runBackend(backend: BackendManager): Promise<boolean> {
  for (;;) {
    try {
      backend.start(process.resourcesPath);
      await backend.waitForReady();
      log.info("Backend is ready");
      return true;
    } catch (err) {
      if (isQuitting) return false;
      log.error("Backend failed to start:", err);
      await backend.stop();
    }
    const again = await confirmBackendStart(
      "FOLIO Mapper could not start",
      "Its background service stopped or did not answer. Try again. " +
        "If the problem stays, restart your computer or reinstall FOLIO Mapper.",
      "Try Again",
    );
    if (!again || isQuitting) return false;
  }
}

async function recoverFromCrash(backend: BackendManager, err: Error): Promise<void> {
  if (isQuitting) return;
  log.error("Backend stopped while the app was open:", err);
  const restart = await confirmBackendStart(
    "FOLIO Mapper's background service stopped",
    "Your work is still on screen. Restart the service to go on, " +
      "and repeat the last step if it did not finish.",
    "Restart Service",
  );
  if (isQuitting) return;
  if (!restart || !(await runBackend(backend))) app.quit();
}

async function startApp(): Promise<void> {
  let port = 8000;

  if (!isDev) {
    const chosen = await chooseAppPort(path.join(app.getPath("userData"), "app-port.json"));
    if (!chosen.usual) {
      log.warn("The app's usual port is taken");
      if (!(await confirmWithoutSessions())) {
        app.quit();
        return;
      }
    }
    port = chosen.port;

    const backend = new BackendManager(port);
    backendManager = backend;
    backend.onCrash((err) => {
      recoverFromCrash(backend, err).catch((error) => log.error("Recovery failed:", error));
    });
    if (!(await runBackend(backend))) {
      app.quit();
      return;
    }
  }

  // Register IPC handlers before window creation
  registerAuthIPC();
  registerKeychainIPC();
  registerLlamafileIPC();

  await createWindow(port);

  // Start llamafile setup in background (non-blocking)
  const llamafilePort = await findFreePort();
  llamafileManager = new LlamafileManager(app.getPath("userData"), llamafilePort);
  llamafileManager.setup().catch((err) => {
    log.error("[llamafile] Background setup failed:", err);
  });
}

// A second copy would find the port taken and share the first copy's files.
if (!isDev && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    startApp().catch((err) => {
      log.error("Failed to start:", err);
      app.quit();
    });
  });
}

app.on("window-all-closed", () => {
  app.quit();
});

app.on("before-quit", (e) => {
  if (isQuitting) return;
  e.preventDefault();
  isQuitting = true;

  const cleanup = async () => {
    if (llamafileManager) {
      await llamafileManager.stop();
    }
    if (backendManager) {
      await backendManager.stop();
    }
  };

  cleanup()
    .catch((err) => log.error("Cleanup error:", err))
    .finally(() => app.quit());
});
