import type { HierarchyNode, InputHierarchyNode, ParseResult } from '@folio-mapper/core';

/**
 * Link each node of the user's input to its item.
 *
 * The parser lists items in the order of a top-down walk through the hierarchy,
 * so the nth node visited is the nth item. Labels cannot link them, because the
 * same label may appear under several parents.
 */
export function buildInputHierarchy(parseResult: ParseResult | null): InputHierarchyNode[] | null {
  if (!parseResult) return null;
  const { hierarchy, items } = parseResult;

  if (!hierarchy) {
    return items.map((item) => ({
      label: item.text,
      depth: 0,
      item_index: item.index,
      children: [],
    }));
  }

  let position = 0;
  const convert = (node: HierarchyNode): InputHierarchyNode => {
    const item = items[position++];
    return {
      label: node.label,
      depth: node.depth,
      item_index: item?.text === node.label ? item.index : null,
      children: node.children.map(convert),
    };
  };
  return hierarchy.map(convert);
}
