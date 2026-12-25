"""PyInstaller entry point for FOLIO Mapper desktop mode.

Usage:
    python run_desktop.py --port 9876 --web-dir /path/to/web/dist
"""

import argparse
import os
import sys
import threading
import time


def _wait_for_parent_exit() -> None:
    parent = os.getppid()
    if sys.platform != "win32":
        while os.getppid() == parent:
            time.sleep(1)
        return

    from ctypes import WinDLL, c_void_p, wintypes

    kernel32 = WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.restype = c_void_p
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.WaitForSingleObject.argtypes = [c_void_p, wintypes.DWORD]
    synchronize, infinite = 0x00100000, 0xFFFFFFFF
    handle = kernel32.OpenProcess(synchronize, False, parent)
    if not handle:
        raise OSError("Cannot watch the parent process")
    kernel32.WaitForSingleObject(handle, infinite)


def exit_with_parent() -> None:
    """Exit as soon as the app that started this process is gone.

    A crashed app would otherwise leave the server running on the app's port.
    """

    def watch() -> None:
        _wait_for_parent_exit()
        os._exit(0)

    threading.Thread(target=watch, daemon=True).start()


def main() -> None:
    parser = argparse.ArgumentParser(description="FOLIO Mapper Desktop Backend")
    parser.add_argument("--port", type=int, required=True, help="Port to bind to")
    parser.add_argument("--web-dir", type=str, required=True, help="Path to built web app")
    parser.add_argument(
        "--exit-with-parent", action="store_true", help="Exit when the parent process does"
    )
    args = parser.parse_args()
    if args.exit_with_parent:
        exit_with_parent()

    os.environ["FOLIO_MAPPER_WEB_DIR"] = args.web_dir
    os.environ["FOLIO_MAPPER_ORIGIN"] = f"http://127.0.0.1:{args.port}"

    import uvicorn
    from app.main import app

    uvicorn.run(
        app,
        host="127.0.0.1",
        port=args.port,
        log_level="info",
    )


if __name__ == "__main__":
    main()
