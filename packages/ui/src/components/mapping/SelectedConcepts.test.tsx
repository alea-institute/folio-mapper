import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { FolioCandidate, ItemMappingResult } from '@folio-mapper/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidateTree } from './CandidateTree';
import { MappingsView } from './MappingsView';
import { SelectionTree } from './SelectionTree';

const service = { label: 'Service', iri_hash: 'Rservice' };
const concept = (path: { label: string; iri_hash: string }[]): FolioCandidate => {
  const { label, iri_hash } = path[path.length - 1];
  return {
    label,
    iri_hash,
    iri: `https://folio.openlegalstandard.org/${iri_hash}`,
    definition: null,
    synonyms: [],
    branch: 'Service',
    branch_color: '#138d75',
    hierarchy_path: path,
    score: 90,
  };
};
const item = (...candidates: FolioCandidate[]): ItemMappingResult => ({
  item_index: 0,
  item_text: 'Bankruptcy',
  branch_groups: [{ branch: 'Service', branch_color: '#138d75', candidates }],
  total_candidates: candidates.length,
});

afterEach(cleanup);

describe('a branch that is a match itself', () => {
  const result = item(concept([service]));

  it('can be unticked in the candidate tree', () => {
    const onToggle = vi.fn();
    render(
      <CandidateTree
        branchGroups={result.branch_groups}
        branchStates={{}}
        selectedIriHashes={['Rservice']}
        selectedCandidateIri={null}
        topN={5}
        threshold={0}
        onToggleCandidate={onToggle}
        onSelectForDetail={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Service', checked: true }));
    expect(onToggle).toHaveBeenCalledWith('Rservice');
  });

  it('shows among the current selections', () => {
    render(
      <SelectionTree
        branchGroups={result.branch_groups}
        selectedIriHashes={['Rservice']}
        selectedCandidateIri={null}
        onSelectForDetail={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: /^Service/ })).toBeTruthy();
  });

  it('shows in the Mappings view', () => {
    render(
      <MappingsView
        inputHierarchy={[{ label: 'Bankruptcy', depth: 0, item_index: 0, children: [] }]}
        mappingResponse={{ items: [result], total_items: 1, branches_available: [] }}
        selections={{ 0: ['Rservice'] }}
        branchStates={{}}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Bankruptcy' }));
    expect(screen.getByRole('button', { name: 'Service' })).toBeTruthy();
  });
});
