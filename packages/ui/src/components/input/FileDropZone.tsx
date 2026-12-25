import { useCallback, useState } from 'react';
import { ErrorCode, useDropzone } from 'react-dropzone';
import type { FileRejection } from 'react-dropzone';

const ACCEPTED_TYPES: Record<string, string[]> = {
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'text/csv': ['.csv'],
  'text/tab-separated-values': ['.tsv'],
  'text/plain': ['.txt', '.md'],
};

const MB = 1024 * 1024;
const MAX_SIZE_MB = 10;

function rejectionMessage(rejections: FileRejection[]): string {
  if (rejections.length > 1) return 'Upload one file at a time.';
  const [{ file, errors }] = rejections;
  if (errors.some((e) => e.code === ErrorCode.FileTooLarge)) {
    const size = Math.ceil((file.size / MB) * 10) / 10;
    return `${file.name} has ${size} MB. The limit is ${MAX_SIZE_MB} MB.`;
  }
  return `${file.name} is not a supported file. Save it as .xlsx, .csv, .tsv, .txt, or .md, then upload it again.`;
}

interface FileDropZoneProps {
  onFile: (file: File) => void;
  isLoading: boolean;
  selectedFileName?: string | null;
}

export function FileDropZone({ onFile, isLoading, selectedFileName }: FileDropZoneProps) {
  const [rejection, setRejection] = useState<string | null>(null);

  const onDrop = useCallback(
    (accepted: File[], rejections: FileRejection[]) => {
      setRejection(rejections.length > 0 ? rejectionMessage(rejections) : null);
      if (accepted.length > 0) {
        onFile(accepted[0]);
      }
    },
    [onFile],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: ACCEPTED_TYPES,
    maxSize: MAX_SIZE_MB * MB,
    multiple: false,
    disabled: isLoading,
  });

  return (
    <div>
      <div
        {...getRootProps()}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 transition-colors ${
          isDragActive
            ? 'border-blue-500 bg-blue-50'
            : 'border-gray-300 bg-gray-50 hover:border-gray-400'
        } ${isLoading ? 'cursor-not-allowed opacity-50' : ''}`}
      >
        <input {...getInputProps()} />
        {isLoading ? (
          <div className="flex items-center gap-2">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
            <span className="text-sm text-gray-600">Processing {selectedFileName}...</span>
          </div>
        ) : selectedFileName ? (
          <p className="text-sm text-gray-600">
            <span className="font-medium">{selectedFileName}</span> — drop another file to replace
          </p>
        ) : (
          <>
            <p className="mb-1 text-sm text-gray-600">
              {isDragActive ? (
                'Drop the file here...'
              ) : (
                <>
                  <span className="font-medium text-blue-600">Click to browse</span> or drag and drop
                </>
              )}
            </p>
            <p className="text-xs text-gray-400">
              Supported: .xlsx, .csv, .tsv, .txt, .md (max 10MB)
            </p>
          </>
        )}
      </div>
      {rejection && (
        <p
          role="alert"
          className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 [overflow-wrap:anywhere]"
        >
          {rejection}
        </p>
      )}
    </div>
  );
}
