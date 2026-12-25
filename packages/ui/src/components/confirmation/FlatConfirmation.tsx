import type { ParseItem } from '@folio-mapper/core';

interface FlatConfirmationProps {
  items: ParseItem[];
  totalItems: number;
  onLeaveOutHeader?: () => void;
}

export function FlatConfirmation({ items, totalItems, onLeaveOutHeader }: FlatConfirmationProps) {
  return (
    <div>
      <p className="mb-3 text-sm text-gray-500">
        {totalItems} item{totalItems !== 1 ? 's' : ''} detected
      </p>
      <ol className="space-y-1">
        {items.map((item, i) => (
          <li
            key={item.index}
            className="flex items-baseline gap-3 rounded px-2 py-1 text-sm hover:bg-gray-50"
          >
            <span className="shrink-0 text-xs text-gray-400">{item.index + 1}.</span>
            <span className="min-w-0 break-words text-gray-800">{item.text}</span>
            {i === 0 && onLeaveOutHeader && (
              <button
                type="button"
                className="ml-auto shrink-0 text-blue-600 hover:text-blue-800 hover:underline disabled:opacity-50"
                onClick={onLeaveOutHeader}
              >
                Column name? Leave it out
              </button>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
