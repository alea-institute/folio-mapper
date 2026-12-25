import { Component } from 'react';
import type { ReactNode } from 'react';

/**
 * Shows a way out when the app cannot render. The app reopens the last session
 * at each start, so a session that crashes it would otherwise leave a blank page
 * after every reload.
 */
export class CrashScreen extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main role="alert" className="mx-auto max-w-lg px-4 py-16 text-gray-900">
        <h1 className="text-xl font-semibold">FOLIO Mapper cannot show this session</h1>
        <p className="mt-3 text-sm text-gray-700">
          Your saved sessions stay in this browser. Reload the page first. If this message comes
          back, open a new session.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            onClick={() => window.location.reload()}
            className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Reload
          </button>
          <a
            href="?new=1"
            className="rounded border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Open a New Session
          </a>
        </div>
      </main>
    );
  }
}
