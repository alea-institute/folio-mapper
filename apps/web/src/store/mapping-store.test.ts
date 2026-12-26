import { describe, it, expect, beforeEach } from 'vitest';
import { useMappingStore } from './mapping-store';
import type { ItemMappingResult, MappingResponse, SuggestionEntry } from '@folio-mapper/core';

const mockResponse: MappingResponse = {
  items: [
    {
      item_index: 0,
      item_text: 'Dog Bite Law',
      branch_groups: [
        {
          branch: 'Area of Law',
          branch_color: '#1A5276',
          candidates: [
            {
              label: 'Animal Law',
              iri: 'https://folio.openlegalstandard.org/Rtest1',
              iri_hash: 'Rtest1',
              definition: 'Law relating to animals',
              synonyms: [],
              branch: 'Area of Law',
              branch_color: '#1A5276',
              hierarchy_path: [{ label: 'Area of Law', iri_hash: 'RAoL' }, { label: 'Animal Law', iri_hash: 'Rtest1' }],
              score: 85,
            },
            {
              label: 'Personal Injury',
              iri: 'https://folio.openlegalstandard.org/Rtest2',
              iri_hash: 'Rtest2',
              definition: 'Personal injury law',
              synonyms: [],
              branch: 'Area of Law',
              branch_color: '#1A5276',
              hierarchy_path: [{ label: 'Area of Law', iri_hash: 'RAoL' }, { label: 'Personal Injury', iri_hash: 'Rtest2' }],
              score: 40,
            },
          ],
        },
      ],
      total_candidates: 2,
    },
    {
      item_index: 1,
      item_text: 'Contract Law',
      branch_groups: [
        {
          branch: 'Area of Law',
          branch_color: '#1A5276',
          candidates: [
            {
              label: 'Contract Law',
              iri: 'https://folio.openlegalstandard.org/Rtest3',
              iri_hash: 'Rtest3',
              definition: 'The law of contracts',
              synonyms: [],
              branch: 'Area of Law',
              branch_color: '#1A5276',
              hierarchy_path: [{ label: 'Area of Law', iri_hash: 'RAoL' }, { label: 'Contract Law', iri_hash: 'Rtest3' }],
              score: 100,
            },
          ],
        },
      ],
      total_candidates: 1,
    },
  ],
  total_items: 2,
  branches_available: [{ name: 'Area of Law', color: '#1A5276', concept_count: 500 }],
};

describe('mapping-store', () => {
  beforeEach(() => {
    useMappingStore.getState().resetMapping();
  });

  it('starts with correct defaults', () => {
    const state = useMappingStore.getState();
    expect(state.mappingResponse).toBeNull();
    expect(state.currentItemIndex).toBe(0);
    expect(state.totalItems).toBe(0);
    expect(state.topN).toBe(5);
    expect(state.defaultTopN).toBe(5);
  });

  it('startMapping initializes state and auto-selects only high-confidence candidates', () => {
    useMappingStore.getState().startMapping(mockResponse);
    const state = useMappingStore.getState();

    expect(state.totalItems).toBe(2);
    expect(state.currentItemIndex).toBe(0);
    // Item 0: Animal Law (85) should be auto-selected, Personal Injury (40) should not
    expect(state.selections[0]).toContain('Rtest1');
    expect(state.selections[0]).not.toContain('Rtest2');
    // Item 1: Contract Law (100) should be auto-selected
    expect(state.selections[1]).toContain('Rtest3');
    // All items should be pending
    expect(state.nodeStatuses[0]).toBe('pending');
    expect(state.nodeStatuses[1]).toBe('pending');
    // Area of Law should be mandatory by default
    expect(state.branchStates['Area of Law']).toBe('mandatory');
  });

  it('nextItem marks current as completed and advances', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().nextItem();

    const state = useMappingStore.getState();
    expect(state.nodeStatuses[0]).toBe('completed');
    expect(state.currentItemIndex).toBe(1);
  });

  it('nextItem does not go past last item', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().nextItem();
    useMappingStore.getState().nextItem();

    expect(useMappingStore.getState().currentItemIndex).toBe(1);
  });

  it('prevItem goes back', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().nextItem();
    useMappingStore.getState().prevItem();

    expect(useMappingStore.getState().currentItemIndex).toBe(0);
  });

  it('prevItem does not go below 0', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().prevItem();

    expect(useMappingStore.getState().currentItemIndex).toBe(0);
  });

  it('takes a skip back', () => {
    const store = () => useMappingStore.getState();
    store().startMapping(mockResponse);
    store().skipItem();
    store().prevItem();
    store().unskipItem();
    expect(store().nodeStatuses[0]).toBe('pending');
    expect(store().currentItemIndex).toBe(0);

    // Choosing a concept takes it back too, and "Next" then completes the item.
    store().skipItem();
    store().prevItem();
    store().toggleCandidate(0, 'a-new-choice');
    store().nextItem();
    expect(store().nodeStatuses[0]).toBe('completed');
  });

  it('skipItem marks as skipped and advances', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().skipItem();

    const state = useMappingStore.getState();
    expect(state.nodeStatuses[0]).toBe('skipped');
    expect(state.currentItemIndex).toBe(1);
  });

  it('goToItem navigates to specific item', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().goToItem(1);

    expect(useMappingStore.getState().currentItemIndex).toBe(1);
  });

  it('goToItem rejects out of range', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().goToItem(99);

    expect(useMappingStore.getState().currentItemIndex).toBe(0);
  });

  it('toggleCandidate adds and removes candidates', () => {
    useMappingStore.getState().startMapping(mockResponse);

    // Add Rtest2 (was not pre-selected)
    useMappingStore.getState().toggleCandidate(0, 'Rtest2');
    expect(useMappingStore.getState().selections[0]).toContain('Rtest2');

    // Remove Rtest1 (was pre-selected)
    useMappingStore.getState().toggleCandidate(0, 'Rtest1');
    expect(useMappingStore.getState().selections[0]).not.toContain('Rtest1');
  });

  it('acceptAllDefaults completes all items with visible candidates', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().acceptAllDefaults();

    const state = useMappingStore.getState();
    expect(state.nodeStatuses[0]).toBe('completed');
    expect(state.nodeStatuses[1]).toBe('completed');
    expect(state.selections[0]).toContain('Rtest1');
    expect(state.selections[1]).toContain('Rtest3');
  });

  it('acceptAllDefaults skips already completed items', () => {
    useMappingStore.getState().startMapping(mockResponse);

    // Manually clear selections for item 0 and mark completed
    useMappingStore.getState().toggleCandidate(0, 'Rtest1'); // remove
    useMappingStore.getState().nextItem(); // marks 0 as completed

    useMappingStore.getState().acceptAllDefaults();

    const state = useMappingStore.getState();
    // Item 0 was already completed, should not be overwritten
    expect(state.selections[0]).not.toContain('Rtest1');
  });

  it('acceptAllDefaults keeps the selections that the user edited', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().toggleCandidate(0, 'Rtest1'); // remove

    useMappingStore.getState().acceptAllDefaults();

    const state = useMappingStore.getState();
    expect(state.selections[0]).toEqual([]);
    expect(state.nodeStatuses).toEqual({ 0: 'completed', 1: 'completed' });
  });

  it('acceptAllDefaults keeps the default selections below the cutoff', () => {
    const [item] = mockResponse.items;
    const [group] = item.branch_groups;
    const candidates = Array.from({ length: 12 }, (_, i) => ({
      ...group.candidates[0],
      iri_hash: `R${i}`,
      score: 99 - i,
    }));
    const branch_groups = [{ ...group, candidates }];
    useMappingStore.getState().setDefaultTopN(5);
    useMappingStore.getState().startMapping({ ...mockResponse, items: [{ ...item, branch_groups }] });
    const defaults = useMappingStore.getState().selections[0];
    expect(defaults).toHaveLength(12);

    useMappingStore.getState().acceptAllDefaults();
    expect(useMappingStore.getState().selections[0]).toEqual(defaults);
  });

  it('acceptAllDefaults keeps a skipped item skipped', () => {
    useMappingStore.getState().startMapping(mockResponse);
    const before = useMappingStore.getState().selections[0];
    useMappingStore.getState().skipItem();

    useMappingStore.getState().acceptAllDefaults();

    const state = useMappingStore.getState();
    expect(state.nodeStatuses).toEqual({ 0: 'skipped', 1: 'completed' });
    expect(state.selections[0]).toEqual(before);
  });

  it('setTopN updates topN', () => {
    useMappingStore.getState().setTopN(10);
    expect(useMappingStore.getState().topN).toBe(10);
  });

  it('setDefaultTopN updates both defaultTopN and topN', () => {
    useMappingStore.getState().setDefaultTopN(15);
    const state = useMappingStore.getState();
    expect(state.defaultTopN).toBe(15);
    expect(state.topN).toBe(15);
  });

  it('navigation resets topN to defaultTopN', () => {
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().setDefaultTopN(10);
    useMappingStore.getState().setTopN(20); // temporarily override

    useMappingStore.getState().nextItem();
    expect(useMappingStore.getState().topN).toBe(10);

    useMappingStore.getState().setTopN(20);
    useMappingStore.getState().prevItem();
    expect(useMappingStore.getState().topN).toBe(10);

    useMappingStore.getState().setTopN(20);
    useMappingStore.getState().skipItem();
    expect(useMappingStore.getState().topN).toBe(10);

    useMappingStore.getState().setTopN(20);
    useMappingStore.getState().goToItem(0);
    expect(useMappingStore.getState().topN).toBe(10);
  });

  it('setBranchState cycles through states', () => {
    useMappingStore.getState().startMapping(mockResponse);

    // Set to mandatory
    useMappingStore.getState().setBranchState('Area of Law', 'mandatory');
    expect(useMappingStore.getState().branchStates['Area of Law']).toBe('mandatory');

    // Set to excluded
    useMappingStore.getState().setBranchState('Area of Law', 'excluded');
    expect(useMappingStore.getState().branchStates['Area of Law']).toBe('excluded');

    // Set back to normal
    useMappingStore.getState().setBranchState('Area of Law', 'normal');
    expect(useMappingStore.getState().branchStates['Area of Law']).toBe('normal');
  });

  it('selectCandidateForDetail sets selected IRI', () => {
    useMappingStore.getState().selectCandidateForDetail('Rtest1');
    expect(useMappingStore.getState().selectedCandidateIri).toBe('Rtest1');

    useMappingStore.getState().selectCandidateForDetail(null);
    expect(useMappingStore.getState().selectedCandidateIri).toBeNull();
  });

  it('resetMapping clears state but preserves defaultTopN', () => {
    useMappingStore.getState().setDefaultTopN(15);
    useMappingStore.getState().startMapping(mockResponse);
    useMappingStore.getState().resetMapping();

    const state = useMappingStore.getState();
    expect(state.mappingResponse).toBeNull();
    expect(state.totalItems).toBe(0);
    expect(state.currentItemIndex).toBe(0);
    expect(state.topN).toBe(5);
    // defaultTopN is a user preference — preserved across resets
    expect(state.defaultTopN).toBe(15);
  });

  describe('background results for items under review', () => {
    const candidate = (hash: string, score: number, branch = 'Area of Law') => ({
      label: hash, iri: `https://folio.openlegalstandard.org/${hash}`, iri_hash: hash, definition: null,
      synonyms: [], branch, branch_color: '#1A5276', hierarchy_path: [] as { label: string; iri_hash: string }[], score,
    });
    const item = (index: number, candidates: ReturnType<typeof candidate>[]): ItemMappingResult => {
      const branches = [...new Set(candidates.map((c) => c.branch))];
      return {
        item_index: index,
        item_text: `Item ${index}`,
        branch_groups: branches.map((branch) => ({
          branch, branch_color: '#1A5276', candidates: candidates.filter((c) => c.branch === branch),
        })),
        total_candidates: candidates.length,
      };
    };
    const hashesOf = (index: number) =>
      useMappingStore.getState().mappingResponse!.items[index].branch_groups.flatMap((g) => g.candidates.map((c) => c.iri_hash));

    beforeEach(() => {
      const store = useMappingStore.getState();
      store.startMapping({ items: [item(0, [candidate('Auto', 90), candidate('Low', 40)])], total_items: 1, branches_available: [] }, 3);
      store.appendMappingItems([item(1, [candidate('Auto', 90)]), item(2, [candidate('Auto', 90)])]);
    });

    it('keeps the status and selections of a finished item', () => {
      const store = useMappingStore.getState();
      store.toggleCandidate(0, 'Auto');
      store.toggleCandidate(0, 'Low');
      store.nextItem();

      store.appendMappingItems([item(0, [candidate('Judged', 95)])]);

      const state = useMappingStore.getState();
      expect(state.nodeStatuses[0]).toBe('completed');
      expect(state.selections[0]).toEqual(['Low']);
      // The chosen candidate stays listed, so an export still contains it.
      expect(hashesOf(0)).toEqual(['Judged', 'Low']);
    });

    it('keeps the selected parent of a candidate', () => {
      const store = useMappingStore.getState();
      const child = {
        ...candidate('Child', 60),
        hierarchy_path: [{ label: 'Parent', iri_hash: 'Rparent' }, { label: 'Child', iri_hash: 'Child' }],
      };
      store.appendMappingItems([item(0, [child])]);
      store.toggleCandidate(0, 'Rparent');

      store.appendMappingItems([item(0, [candidate('Judged', 95)])]);

      expect(useMappingStore.getState().selections[0]).toEqual(['Rparent']);
      expect(hashesOf(0)).toEqual(['Judged', 'Rparent']);
    });

    it('keeps a skipped item skipped', () => {
      const store = useMappingStore.getState();
      store.skipItem();
      store.appendMappingItems([item(0, [candidate('Judged', 95)])]);
      expect(useMappingStore.getState().nodeStatuses[0]).toBe('skipped');
    });

    it('keeps edited selections of an item that is still pending', () => {
      const store = useMappingStore.getState();
      store.toggleCandidate(0, 'Auto');
      store.appendMappingItems([item(0, [candidate('Judged', 95)])]);
      const state = useMappingStore.getState();
      expect(state.nodeStatuses[0]).toBe('pending');
      expect(state.selections[0]).toEqual([]);
    });

    it('applies new results to an untouched item', () => {
      useMappingStore.getState().appendMappingItems([item(0, [candidate('Judged', 95)])]);
      expect(useMappingStore.getState().selections[0]).toEqual(['Judged']);
      expect(hashesOf(0)).toEqual(['Judged']);
    });

    it.each(['fallback', 'search'])('does not take unselected %s results for an edit', (source) => {
      const store = useMappingStore.getState();
      const found = item(0, [candidate('Found', 95, 'Service')]);
      if (source === 'fallback') store.mergeFallbackResults(0, found.branch_groups);
      else store.mergeSearchResults(0, { items: [found], total_items: 1, branches_available: [] });

      store.appendMappingItems([item(0, [candidate('Judged', 95)])]);

      expect(useMappingStore.getState().selections[0]).toEqual(['Judged']);
    });

    it('keeps an edit made between two rounds of results', () => {
      const store = useMappingStore.getState();
      store.appendMappingItems([item(0, [candidate('Judged', 95), candidate('Low', 40)])]);
      store.toggleCandidate(0, 'Low');
      store.appendMappingItems([item(0, [candidate('Later', 95)])]);
      expect(useMappingStore.getState().selections[0]).toEqual(['Judged', 'Low']);
    });

    it('keeps the results of the search on screen', () => {
      const store = useMappingStore.getState();
      store.mergeSearchResults(0, { items: [item(0, [candidate('Found', 30, 'Service')])], total_items: 1, branches_available: [] });
      store.appendMappingItems([item(0, [candidate('Judged', 95)])]);
      expect(hashesOf(0)).toEqual(['Judged', 'Found']);
    });

    it('counts each item once', () => {
      expect(useMappingStore.getState().loadedItemCount).toBe(3);
      useMappingStore.getState().appendMappingItems([item(0, []), item(1, [])]);
      expect(useMappingStore.getState().loadedItemCount).toBe(3);
    });

    it('starts a new run without the previous run\'s queues and metadata', () => {
      const store = useMappingStore.getState();
      store.addReview({ id: 'r', item_index: 0, item_text: 'Item 0', flagged_at: '' });
      store.addSuggestion({ id: 's', item_index: 0 } as SuggestionEntry);
      useMappingStore.setState({ pipelineMetadata: [], searchFilterHashes: ['Auto'] });

      store.startMapping(mockResponse);

      expect(useMappingStore.getState()).toMatchObject({
        reviewQueue: [], suggestionQueue: [], pipelineMetadata: null, searchFilterHashes: null,
      });
    });
  });
});

describe('mergeSearchResults', () => {
  const found = (...hashes: string[]): MappingResponse => {
    const [group] = mockResponse.items[0].branch_groups;
    const candidates = hashes.map((iri_hash) => ({ ...group.candidates[0], iri_hash }));
    return {
      ...mockResponse,
      items: [{ ...mockResponse.items[0], branch_groups: [{ ...group, candidates }] }],
    };
  };

  beforeEach(() => {
    useMappingStore.getState().resetMapping();
    useMappingStore.getState().startMapping(structuredClone(mockResponse));
  });

  it('filters to every match, listed before or new', () => {
    useMappingStore.getState().mergeSearchResults(0, found('Rtest2', 'Rnew'));
    expect(useMappingStore.getState().searchFilterHashes).toEqual(['Rtest2', 'Rnew']);
  });

  it('does not filter another item that the user has moved to', () => {
    useMappingStore.getState().goToItem(1);
    useMappingStore.getState().mergeSearchResults(0, found('Rnew'));
    const { searchFilterHashes, mappingResponse } = useMappingStore.getState();
    expect(searchFilterHashes).toBeNull();
    const [group] = mappingResponse!.items[0].branch_groups;
    expect(group.candidates.map((c) => c.iri_hash)).toContain('Rnew');
  });
});
