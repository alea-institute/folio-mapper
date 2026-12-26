import { useEffect, useRef, useState } from 'react';
import { useDialog } from '../../hooks/useDialog';
import { ConfirmDialog } from './ConfirmDialog';

// SessionRecord shape mirrored from apps/web/src/store/session-registry.ts
// UI package cannot depend on the web app, so we define a compatible interface.
interface SessionRecord {
  tabId: string;
  updatedAt: string;
  createdAt: string;
  totalNodes: number;
  completed: number;
  skipped: number;
  sourceFile: string | null;
  customName?: string | null; // User-supplied name overrides sourceFile in display
}

interface SessionPickerModalProps {
  sessions: SessionRecord[];
  currentTabId: string;
  onResume: (tabId: string) => void;
  onDelete: (tabId: string) => void;
  onRename: (tabId: string, name: string) => void;
  onStartNew: () => void;
  onClose: () => void;
}

export function SessionPickerModal({
  sessions,
  currentTabId,
  onResume,
  onDelete,
  onRename,
  onStartNew,
  onClose,
}: SessionPickerModalProps) {
  // Sort descending by updatedAt (D-14 default sort)
  const sorted = [...sessions].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  // Inline rename edit state: only one row at a time
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [deleting, setDeleting] = useState<{ session: SessionRecord; label: string } | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  // Auto-focus the rename input when edit mode opens
  useEffect(() => {
    if (editingTabId) {
      renameInputRef.current?.focus();
    }
  }, [editingTabId]);

  function startEditing(tabId: string, currentLabel: string) {
    setEditingTabId(tabId);
    setDraft(currentLabel);
  }

  function saveRename(tabId: string) {
    onRename(tabId, draft);
    setEditingTabId(null);
  }

  function cancelRename() {
    setEditingTabId(null);
  }

  const dialog = useDialog(onClose);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"
      onClick={onClose}
    >
      <div
        {...dialog}
        className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl focus:outline-none"
        aria-label="Saved sessions"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">Open Recent Session</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            aria-label="Close session picker"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {sorted.length === 0 ? (
          <div className="py-6 text-center">
            <p className="mb-4 text-sm text-gray-500">No saved sessions yet.</p>
            <button
              onClick={onStartNew}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              aria-label="Open a new tab"
            >
              Start New
            </button>
          </div>
        ) : (
          <>
            <ul className="mb-4 divide-y divide-gray-100" role="list" aria-label="Session list">
              {sorted.map((session) => {
                const pct = session.totalNodes > 0
                  ? Math.round((session.completed / session.totalNodes) * 100)
                  : 0;
                const isCurrent = session.tabId === currentTabId;
                const isEditing = editingTabId === session.tabId;
                // Display priority: user-supplied custom name > auto-derived sourceFile > fallback
                const label = session.customName ?? session.sourceFile ?? 'Untitled';

                return (
                  <li
                    key={session.tabId}
                    className={`py-3 ${isCurrent ? 'rounded-md bg-blue-50 px-2' : ''}`}
                    aria-current={isCurrent ? 'true' : undefined}
                  >
                    <div className="mb-1">
                      {isEditing ? (
                        <div className="flex items-center gap-2">
                          <input
                            ref={renameInputRef}
                            type="text"
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            aria-label={`Rename session: ${label}`}
                            className="flex-1 rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                saveRename(session.tabId);
                              } else if (e.key === 'Escape') {
                                // Cancel edit — stop propagation so the dialog-level
                                // Escape-to-close handler does NOT also fire.
                                e.stopPropagation();
                                cancelRename();
                              }
                            }}
                          />
                          <button
                            onClick={() => saveRename(session.tabId)}
                            className="rounded-md bg-blue-600 px-2 py-1 text-sm font-medium text-white hover:bg-blue-700"
                            aria-label="Save rename"
                          >
                            Save
                          </button>
                          <button
                            onClick={cancelRename}
                            className="rounded-md border border-gray-300 px-2 py-1 text-sm font-medium text-gray-700 hover:bg-gray-50"
                            aria-label="Cancel rename"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <p className="text-sm text-gray-600">
                          <span className="font-medium text-gray-800">
                            {label}
                          </span>
                          {isCurrent && (
                            <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-700">
                              Current
                            </span>
                          )}
                        </p>
                      )}
                      <p className="text-sm text-gray-600">
                        Saved: <span className="font-medium text-gray-800">{formatDate(session.updatedAt)}</span>
                      </p>
                      <p className="text-sm text-gray-600">
                        Progress:{' '}
                        <span className="font-medium text-gray-800">
                          {session.completed} of {session.totalNodes} nodes ({pct}%)
                        </span>
                      </p>
                      {session.skipped > 0 && (
                        <p className="text-sm text-gray-600">
                          Skipped: <span className="font-medium text-gray-800">{session.skipped}</span>
                        </p>
                      )}
                    </div>
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={() => onResume(session.tabId)}
                        className="flex-1 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
                        aria-label={`Resume session: ${label}`}
                      >
                        Resume
                      </button>
                      <button
                        onClick={() => {
                          if (isEditing) {
                            cancelRename();
                          } else {
                            startEditing(session.tabId, label);
                          }
                        }}
                        className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                        aria-label={isEditing ? `Cancel renaming session: ${label}` : `Rename session: ${label}`}
                      >
                        {isEditing ? 'Cancel' : 'Rename'}
                      </button>
                      <button
                        onClick={() => setDeleting({ session, label })}
                        className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                        aria-label={`Delete session: ${label}`}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-between border-t border-gray-100 pt-3">
              <button
                onClick={onStartNew}
                className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                aria-label="Open a new tab"
              >
                Start New
              </button>
              <button
                onClick={onClose}
                className="rounded-md px-4 py-2 text-sm font-medium text-gray-400 hover:text-gray-600"
                aria-label="Close session picker"
              >
                Close
              </button>
            </div>
          </>
        )}
      </div>
      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.label}”?`}
          confirmLabel="Delete session"
          onConfirm={() => {
            onDelete(deleting.session.tabId);
            setDeleting(null);
          }}
          onClose={() => setDeleting(null)}
        >
          This deletes its list{deleting.session.totalNodes > 0 && <> of {itemCount(deleting.session.totalNodes)}</>}{' '}
          and its mappings. To keep a copy, cancel
          {deleting.session.tabId === currentTabId ? ' and save the session first.' : ', resume the session, and save it.'}
        </ConfirmDialog>
      )}
    </div>
  );
}

const itemCount = (n: number) => `${n.toLocaleString('en-US')} item${n === 1 ? '' : 's'}`;

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}
