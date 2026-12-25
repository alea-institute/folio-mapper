import { useDialog } from '../../hooks/useDialog';

interface RestartDialogProps {
  totalItems: number;
  onRestart: () => void;
  onClose: () => void;
}

export function RestartDialog({ totalItems, onRestart, onClose }: RestartDialogProps) {
  const dialog = useDialog(onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-lg bg-white p-4 shadow-lg focus:outline-none"
        {...dialog}
        aria-labelledby="restart-title"
        aria-describedby="restart-text"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="restart-title" className="mb-2 text-sm font-medium text-gray-900">
          Start over?
        </h3>
        <p id="restart-text" className="mb-4 text-sm text-gray-600">
          This deletes your list of {totalItems.toLocaleString('en-US')} item{totalItems === 1 ? '' : 's'} and its
          mappings. To keep a copy, cancel and save the session first.
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="rounded bg-red-600 px-3 py-1.5 text-sm text-white hover:bg-red-700"
          >
            Start over
          </button>
        </div>
      </div>
    </div>
  );
}
