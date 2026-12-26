import { ConfirmDialog } from './ConfirmDialog';

interface RestartDialogProps {
  totalItems: number;
  onRestart: () => void;
  onClose: () => void;
}

export function RestartDialog({ totalItems, onRestart, onClose }: RestartDialogProps) {
  return (
    <ConfirmDialog title="Start over?" confirmLabel="Start over" onConfirm={onRestart} onClose={onClose}>
      This deletes your list of {totalItems.toLocaleString('en-US')} item{totalItems === 1 ? '' : 's'} and its
      mappings. To keep a copy, cancel and save the session first.
    </ConfirmDialog>
  );
}
