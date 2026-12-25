import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

interface InputScreenProps {
  textInput: ReactNode;
  fileDropZone: ReactNode;
  branchOptions?: ReactNode;
  exemplarPanel?: ReactNode;
  syntheticDataPanel?: ReactNode;
  sessionFileInput?: ReactNode;
  modelChooser?: ReactNode;
  error?: string | null;
}

export function InputScreen({ textInput, fileDropZone, branchOptions, exemplarPanel, syntheticDataPanel, sessionFileInput, modelChooser, error }: InputScreenProps) {
  // The page is longer than the screen, so bring a new error into view.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);

  return (
    <div className="w-full max-w-2xl space-y-8">
      {error && (
        <div
          ref={errorRef}
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div>
        <h2 className="mb-4 text-lg font-medium text-gray-900">Upload a file</h2>
        {fileDropZone}
      </div>

      <div className="flex items-center gap-4">
        <div className="h-px flex-1 bg-gray-200" />
        <span className="text-sm text-gray-400">or</span>
        <div className="h-px flex-1 bg-gray-200" />
      </div>

      <div>
        <h2 className="mb-4 text-lg font-medium text-gray-900">Enter text directly</h2>
        {textInput}
      </div>

      {exemplarPanel}

      {syntheticDataPanel}

      {branchOptions}

      {sessionFileInput && (
        <div className="flex items-center gap-4">
          <div className="h-px flex-1 bg-gray-200" />
          <span className="text-sm text-gray-400">or</span>
          <div className="h-px flex-1 bg-gray-200" />
        </div>
      )}
      {sessionFileInput && (
        <div>
          <h2 className="mb-4 text-lg font-medium text-gray-900">Resume a saved session</h2>
          {sessionFileInput}
        </div>
      )}

      {modelChooser && (
        <div>
          <h2 className="mb-4 text-lg font-medium text-gray-900">Choose your model (optional)</h2>
          {modelChooser}
        </div>
      )}
    </div>
  );
}
