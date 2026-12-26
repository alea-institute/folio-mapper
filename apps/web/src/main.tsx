import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CrashScreen } from './components/CrashScreen';
import { restoreLostSessions } from './store/session-backup';
import './index.css';

async function start() {
  // The stores read the saved session as soon as the app is imported.
  await restoreLostSessions();
  const { App } = await import('./App');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <CrashScreen>
        <App />
      </CrashScreen>
    </StrictMode>,
  );
}

void start();
