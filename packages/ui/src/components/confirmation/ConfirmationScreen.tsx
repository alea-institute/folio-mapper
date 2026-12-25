import type { ParseResult } from '@folio-mapper/core';
import { FlatConfirmation } from './FlatConfirmation';
import { HierarchyConfirmation } from './HierarchyConfirmation';

interface ConfirmationScreenProps {
  result: ParseResult;
  onEdit: () => void;
  onContinue: () => void;
  onTreatAsFlat: () => void;
  /** Turns the row that was read as column names into the first item. */
  onIncludeHeaderRow?: () => void;
  /** A review that already exists: of exactly these items, or of other ones. */
  existingReview?: 'same-items' | 'other-items' | null;
  onResumeReview?: () => void;
}

const PRIMARY = 'rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700';
const SECONDARY =
  'rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50';

export function ConfirmationScreen({
  result,
  onEdit,
  onContinue,
  onTreatAsFlat,
  onIncludeHeaderRow,
  existingReview,
  onResumeReview,
}: ConfirmationScreenProps) {
  const headers = result.headers?.filter(Boolean) ?? [];
  const canResume = existingReview === 'same-items' && onResumeReview;
  return (
    <div className="w-full max-w-2xl">
      <h2 className="mb-1 text-lg font-medium text-gray-900">Confirm your input</h2>
      {result.source_filename && (
        <p className="mb-4 text-sm text-gray-500">Source: {result.source_filename}</p>
      )}

      {headers.length > 0 && (
        <div className="mb-4 flex items-center gap-3 rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          <p className="min-w-0 flex-1 break-words">
            We read the first row as column names, not as an item: <strong>{headers.join(', ')}</strong>
            {result.format === 'hierarchical' &&
              '. If it is an item, add a row of column names above it and load the list again.'}
          </p>
          {result.format === 'flat' && onIncludeHeaderRow && (
            <button
              type="button"
              className="shrink-0 rounded border border-gray-300 bg-white px-2 py-1 font-medium hover:bg-gray-100"
              onClick={onIncludeHeaderRow}
            >
              Include it as an item
            </button>
          )}
        </div>
      )}

      <div className="mb-6">
        {result.format === 'hierarchical' && result.hierarchy ? (
          <HierarchyConfirmation
            hierarchy={result.hierarchy}
            totalItems={result.total_items}
            onTreatAsFlat={onTreatAsFlat}
          />
        ) : (
          <FlatConfirmation items={result.items} totalItems={result.total_items} />
        )}
      </div>

      {existingReview && (
        <p className="mb-3 text-sm text-amber-800" role="status">
          {canResume
            ? 'Your review of these items is still here. A new search replaces it.'
            : 'If you continue, a new search replaces your current review.'}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="button" className={SECONDARY} onClick={onEdit}>
          Edit
        </button>
        {canResume ? (
          <>
            <button type="button" className={SECONDARY} onClick={onContinue}>
              Search again
            </button>
            <button type="button" className={PRIMARY} onClick={onResumeReview}>
              Back to review &rarr;
            </button>
          </>
        ) : (
          <button type="button" className={PRIMARY} onClick={onContinue}>
            Continue &rarr;
          </button>
        )}
      </div>
    </div>
  );
}
