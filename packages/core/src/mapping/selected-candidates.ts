import type { FolioCandidate, ItemMappingResult } from '../folio/types';
import type { BranchState } from './types';

/**
 * The concepts selected for an item, in the order of its results.
 *
 * The candidate tree also offers the parents of each candidate. A selected
 * parent is not a candidate itself, so it is read from a candidate's path. It
 * is marked as chosen by hand, because nothing scored it.
 *
 * With `branchStates`, the concepts of an excluded branch are left out. They stay
 * selected, so they come back when the user includes the branch again.
 */
export function selectedCandidates(
  item: ItemMappingResult | null | undefined,
  selected: string[],
  branchStates: Record<string, BranchState> = {},
): FolioCandidate[] {
  if (!item) return [];
  const missing = new Set(selected);
  const candidates = item.branch_groups
    .filter((group) => branchStates[group.branch] !== 'excluded')
    .flatMap((group) => group.candidates);
  // An older session can hold one concept in two branches. It counts once.
  const found = candidates.filter((c) => missing.delete(c.iri_hash));

  for (const candidate of candidates) {
    if (missing.size === 0) break;
    candidate.hierarchy_path?.forEach(({ label, iri_hash }, depth, path) => {
      if (!missing.delete(iri_hash)) return;
      found.push({
        ...candidate,
        label,
        iri: candidate.iri.replace(candidate.iri_hash, iri_hash),
        iri_hash,
        definition: null,
        synonyms: [],
        hierarchy_path: path.slice(0, depth + 1),
        score: 0,
        chosen_by_hand: true,
      });
    });
  }
  return found;
}
