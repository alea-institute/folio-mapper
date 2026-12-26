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
  onIncludeTitle?: () => void;
  /** Turns the first item into a column name. A one-column list does not tell the two apart. */
  onLeaveOutHeader?: () => void;
  /** Reads the list again with the items in another column. Absent once the source is gone. */
  onChooseColumn?: (column: number) => void;
  /** Reads the list again from another sheet. Absent once the file is gone. */
  onChooseSheet?: (sheet: string) => void;
  isLoading?: boolean;
  error?: string | null;
  /** A review that already exists: of exactly these items, or of other ones. */
  existingReview?: 'same-items' | 'other-items' | null;
  onResumeReview?: () => void;
}

const PRIMARY = 'rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50';
const SECONDARY =
  'rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50';

export function ConfirmationScreen({
  result,
  onEdit,
  onContinue,
  onTreatAsFlat,
  onIncludeHeaderRow,
  onIncludeTitle,
  onLeaveOutHeader,
  onChooseColumn,
  onChooseSheet,
  isLoading,
  error,
  existingReview,
  onResumeReview,
}: ConfirmationScreenProps) {
  const headers = result.headers?.filter(Boolean) ?? [];
  const columns = result.columns ?? [];
  const sheets = result.sheets ?? [];
  const canResume = existingReview === 'same-items' && onResumeReview;
  return (
    // While another column is read, no action may use the items it is about to replace.
    <fieldset className="w-full min-w-0 max-w-2xl" disabled={isLoading}>
      <h2 className="mb-1 text-lg font-medium text-gray-900">Confirm your input</h2>
      {result.source_filename && (
        <p className="mb-4 text-sm text-gray-500">Source: {result.source_filename}</p>
      )}

      {sheets.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-gray-700" role="group" aria-label="Sheet">
          <span aria-hidden="true">Sheet</span>
          {sheets.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === result.sheet}
              disabled={!onChooseSheet}
              onClick={() => name !== result.sheet && onChooseSheet?.(name)}
              className={`max-w-full truncate rounded border px-2 py-1 ${
                name === result.sheet
                  ? 'border-blue-600 bg-blue-50 font-medium text-blue-700'
                  : 'border-gray-300 bg-white hover:bg-gray-50 disabled:text-gray-500'
              }`}
            >
              {name}
            </button>
          ))}
          {!onChooseSheet && <span className="text-gray-500">To use another sheet, load the file again.</span>}
        </div>
      )}

      {result.hidden_columns?.length ? (
        <p className="mb-4 break-words text-sm text-gray-700">
          We left out hidden columns: <strong>{result.hidden_columns.join(', ')}</strong>. To use them, unhide them
          in the workbook and load it again.
        </p>
      ) : null}

      {result.title && !result.title_is_item && (
        <div className="mb-4 flex items-center gap-3 rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          <p className="min-w-0 flex-1 break-words">
            We left out the title above the table: <strong>{result.title}</strong>
          </p>
          {onIncludeTitle && (
            <button
              type="button"
              className="shrink-0 rounded border border-gray-300 bg-white px-2 py-1 font-medium hover:bg-gray-100 disabled:opacity-50"
              onClick={onIncludeTitle}
            >
              Include title as an item
            </button>
          )}
        </div>
      )}

      {result.indented && (
        <div className="mb-4 flex items-center gap-3 rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          <p className="min-w-0 flex-1 break-words">We read the indentation of the cells as levels.</p>
          <button
            type="button"
            className="shrink-0 rounded border border-gray-300 bg-white px-2 py-1 font-medium hover:bg-gray-100 disabled:opacity-50"
            onClick={onTreatAsFlat}
          >
            Ignore indentation
          </button>
        </div>
      )}

      {headers.length > 0 && (
        <div className="mb-4 flex items-center gap-3 rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          <p className="min-w-0 flex-1 break-words">
            We read the first row as column names, not as an item: <strong>{headers.join(', ')}</strong>
            {result.format === 'hierarchical' &&
              '. If it is an item, add a row of column names above it and load the list again.'}
          </p>
          {result.format !== 'hierarchical' && onIncludeHeaderRow && (
            <button
              type="button"
              className="shrink-0 rounded border border-gray-300 bg-white px-2 py-1 font-medium hover:bg-gray-100 disabled:opacity-50"
              onClick={onIncludeHeaderRow}
            >
              Include it as an item
            </button>
          )}
        </div>
      )}

      {columns.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-700">
          <label htmlFor="label-column">Items come from</label>
          <select
            id="label-column"
            className="min-w-0 max-w-full rounded border border-gray-300 bg-white px-2 py-1 disabled:bg-gray-50 disabled:text-gray-500"
            value={result.label_column ?? ''}
            disabled={!onChooseColumn}
            onChange={(e) => onChooseColumn?.(Number(e.target.value))}
          >
            {result.label_column == null && (
              <option value="" disabled>
                All columns
              </option>
            )}
            {columns.map((name, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
          </select>
          {!onChooseColumn && (
            <span className="text-gray-500">To use another column, load the list again.</span>
          )}
        </div>
      )}

      {error && (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      <div className="mb-6">
        {result.format === 'hierarchical' && result.hierarchy ? (
          <HierarchyConfirmation
            hierarchy={result.hierarchy}
            totalItems={result.total_items}
            onTreatAsFlat={result.indented ? undefined : onTreatAsFlat}
          />
        ) : (
          <FlatConfirmation
            items={result.items}
            totalItems={result.total_items}
            onLeaveOutHeader={
              result.headers || result.title_is_item || result.items.length < 2 ? undefined : onLeaveOutHeader
            }
          />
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
    </fieldset>
  );
}
