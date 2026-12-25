import { expect, it } from 'vitest';
import type { ItemMappingResult } from '../folio/types';
import { selectedCandidates } from './selected-candidates';

const path = [
  { label: 'Area of Law', iri_hash: 'Rroot' },
  { label: 'Labor and Employment Law', iri_hash: 'Rlabor' },
  { label: 'Workers Compensation Law', iri_hash: 'Rcomp' },
];
const candidate = {
  label: 'Workers Compensation Law',
  iri: 'https://folio.openlegalstandard.org/Rcomp',
  iri_hash: 'Rcomp',
  definition: 'About injured workers.',
  synonyms: ['WC'],
  branch: 'Area of Law',
  branch_color: '#123456',
  hierarchy_path: path,
  score: 64,
};
const item = {
  item_index: 0,
  item_text: 'Injury',
  total_candidates: 1,
  branch_groups: [{ branch: 'Area of Law', branch_color: '#123456', candidates: [candidate] }],
} as ItemMappingResult;

it('returns a selected parent of a candidate as a concept of its own', () => {
  expect(selectedCandidates(item, ['Rlabor', 'Rcomp'])).toEqual([
    candidate,
    {
      ...candidate,
      label: 'Labor and Employment Law',
      iri: 'https://folio.openlegalstandard.org/Rlabor',
      iri_hash: 'Rlabor',
      definition: null,
      synonyms: [],
      hierarchy_path: path.slice(0, 2),
      score: 0,
      chosen_by_hand: true,
    },
  ]);
});

it('returns nothing for an unselected item, an unknown hash, or an item without results', () => {
  expect(selectedCandidates(item, [])).toEqual([]);
  expect(selectedCandidates(item, ['Rgone'])).toEqual([]);
  expect(selectedCandidates(undefined, ['Rcomp'])).toEqual([]);
});

it('returns a concept once when an older session holds it in two branches', () => {
  const [group] = item.branch_groups;
  const twice = { ...item, branch_groups: [group, { ...group, branch: 'Service' }] };
  expect(selectedCandidates(twice, ['Rcomp'])).toEqual([candidate]);
});

it('leaves out an excluded branch, and brings it back when the user includes it', () => {
  const select = (state: 'excluded' | 'normal') =>
    selectedCandidates(item, ['Rcomp', 'Rlabor'], { 'Area of Law': state }).map((c) => c.iri_hash);
  expect(select('excluded')).toEqual([]);
  expect(select('normal')).toEqual(['Rcomp', 'Rlabor']);
});
