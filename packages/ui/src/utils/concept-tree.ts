import type { FolioCandidate, HierarchyPathEntry } from '@folio-mapper/core';

/**
 * The nodes that lead to a concept, below the header of its branch.
 *
 * A branch can be a match itself: "Service" scores above 80 for "Bankruptcy". It
 * has no place below its own header, so it gets a node there. Without one, the user
 * could neither see nor remove a concept that every export contains.
 */
export function pathBelowBranch(candidate: FolioCandidate): HierarchyPathEntry[] {
  const { hierarchy_path, label, iri_hash } = candidate;
  return hierarchy_path.length > 1 ? hierarchy_path.slice(1) : [{ label, iri_hash }];
}
