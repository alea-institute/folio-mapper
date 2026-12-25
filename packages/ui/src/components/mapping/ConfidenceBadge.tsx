import { getConfidenceColor, getConfidenceLabel } from '@folio-mapper/core';

interface ConfidenceBadgeProps {
  /** Null for a concept that the user chose by hand and nothing scored. */
  score: number | null;
  isSelected?: boolean;
}

export function ConfidenceBadge({ score, isSelected }: ConfidenceBadgeProps) {
  if (score === null) {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full border border-gray-300 bg-white px-2 py-0.5 text-xs font-medium text-gray-600">
        By hand
      </span>
    );
  }
  const color = getConfidenceColor(score);
  const label = getConfidenceLabel(score);
  const rounded = Math.round(score);

  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold tabular-nums"
      style={{
        backgroundColor: isSelected ? '#ffffff' : color + '28',
        color: isSelected ? color : color,
        border: `1.5px solid ${isSelected ? '#ffffff' : color + '70'}`,
      }}
      title={label}
    >
      {rounded}{rounded >= 90 && <span aria-hidden="true" className="ml-0.5">★</span>}
    </span>
  );
}
