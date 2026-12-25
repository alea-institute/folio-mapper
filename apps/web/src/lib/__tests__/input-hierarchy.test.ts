import { describe, expect, it } from 'vitest';
import type { HierarchyNode, InputHierarchyNode, ParseResult } from '@folio-mapper/core';
import { buildInputHierarchy } from '../input-hierarchy';

const node = (label: string, depth: number, children: HierarchyNode[] = []): HierarchyNode => ({
  label,
  depth,
  children,
});

function parsed(hierarchy: HierarchyNode[] | null, labels: string[]): ParseResult {
  return {
    format: hierarchy ? 'hierarchical' : 'flat',
    items: labels.map((text, index) => ({ text, index, ancestry: [] })),
    hierarchy,
  } as unknown as ParseResult;
}

const flatten = (nodes: InputHierarchyNode[]): [string, number | null][] =>
  nodes.flatMap((n) => [[n.label, n.item_index], ...flatten(n.children)]);

describe('buildInputHierarchy', () => {
  it('links rows that share a label to their own items', () => {
    const tree = [
      node('Contracts', 0, [node('Appeals', 1), node('Drafting', 1)]),
      node('Torts', 0, [node('Appeals', 1)]),
    ];
    const labels = ['Contracts', 'Appeals', 'Drafting', 'Torts', 'Appeals'];
    expect(flatten(buildInputHierarchy(parsed(tree, labels))!)).toEqual(
      labels.map((label, i) => [label, i]),
    );
  });

  it('leaves a node without an item unlinked', () => {
    expect(flatten(buildInputHierarchy(parsed([node('A', 0), node('B', 0)], ['A']))!)).toEqual([
      ['A', 0],
      ['B', null],
    ]);
  });

  it('lists flat rows in order', () => {
    expect(flatten(buildInputHierarchy(parsed(null, ['X', 'X']))!)).toEqual([
      ['X', 0],
      ['X', 1],
    ]);
  });

  it('has nothing to show without input', () => {
    expect(buildInputHierarchy(null)).toBeNull();
  });
});
