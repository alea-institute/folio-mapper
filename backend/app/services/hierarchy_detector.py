from __future__ import annotations

import re

from app.models.parse_models import HierarchyNode, ParseItem, ParseResult


def _indent_level(row: list[str]) -> int:
    """Return the index of the first non-empty cell."""
    for i, cell in enumerate(row):
        if cell.strip():
            return i
    return len(row)


def _non_empty_count(row: list[str]) -> int:
    return sum(1 for c in row if c.strip())


def detect_hierarchy(rows: list[list[str]]) -> bool:
    """Determine if tabular data represents a hierarchical structure.

    Criteria (from PRD FR-3.1.2):
    - Multiple columns exist (>1)
    - >=3 rows have indent level > 0
    - >=60% of rows have exactly one non-empty cell
    - >=2 distinct indent levels
    """
    if not rows:
        return False

    max_cols = max(len(r) for r in rows)
    if max_cols <= 1:
        return False

    # Filter out completely blank rows
    non_blank = [r for r in rows if any(c.strip() for c in r)]
    if len(non_blank) < 2:
        return False

    # Scan first 20 non-blank rows
    sample = non_blank[:20]

    indent_levels: set[int] = set()
    rows_with_indent = 0
    rows_single_value = 0

    for row in sample:
        level = _indent_level(row)
        indent_levels.add(level)
        if level > 0:
            rows_with_indent += 1
        if _non_empty_count(row) == 1:
            rows_single_value += 1

    single_value_ratio = rows_single_value / len(sample) if sample else 0

    return (
        rows_with_indent >= 3
        and single_value_ratio >= 0.6
        and len(indent_levels) >= 2
    )


# Below this share, blank leading cells look like missing values, not like an outline.
_MIN_INDENTED_SHARE = 0.25
# Three letters, or one letter of a script that writes words with fewer.
_WORD = re.compile(r"[^\W\d_]{3}|[^\W\d_a-zA-Z]")
# Cells that name a column. An outline's first row holds labels instead.
_COLUMN_NAME = re.compile(
    r"(?:.* )?(?:id|ids|iri|name|description|notes?)"
    r"|code|label|number|no\.?|#|definition|comments?|category|type|status|owner"
    r"|topic|subtopic|sub-topic|subcategory|term|(?:practice )?area|area of law",
    re.IGNORECASE,
)


def is_code(text: str) -> bool:
    """True for a row number, identifier, or link, as opposed to a label."""
    text = text.strip()
    if "://" in text:
        return True
    if not _WORD.search(text):
        return True
    return len(text.split()) == 1 and any(char.isdigit() for char in text)


def _blank_repeated_parents(rows: list[list[str]]) -> list[list[str]]:
    """Blank the leading cells that repeat the row above, as merged cells would.

    A row's last filled cell always stays, so a repeated row keeps its label.
    """
    result: list[list[str]] = []
    above: list[str] = []
    for row in rows:
        cells = list(row)
        for i in range(min(len(row) - 1, len(above))):
            if not row[i].strip() or row[i].strip() != above[i].strip():
                break
            if not any(cell.strip() for cell in row[i + 1 :]):
                break
            cells[i] = ""
        result.append(cells)
        above = row
    return result


def read_outline(rows: list[list[str]]) -> list[list[str]] | None:
    """Return the rows with one cell per known parent, or None for a flat table.

    Beyond what detect_hierarchy accepts, this finds outlines that put a parent on
    its first child's row, repeat the parent on every row, or have few children.
    """
    if detect_hierarchy(rows):
        return rows

    filled = _blank_repeated_parents([r for r in rows if any(c.strip() for c in r)])
    if len(filled) < 2:
        return None

    levels = [_indent_level(row) for row in filled]
    top = min(levels)
    if levels[0] != top:
        return None  # An outline opens with a parent.
    if sum(level > top for level in levels) < _MIN_INDENTED_SHARE * len(levels):
        return None
    # Row numbers and codes identify rows; they are not parents.
    if all(is_code(row[top]) for row, level in zip(filled, levels) if level == top):
        return None
    return filled


def opens_with_parent(rows: list[list[str]]) -> bool:
    """True if the first row is an outline's first parent, so it cannot be a header.

    The row below a header starts at the top level. A row below a parent may not.
    A header above an unfilled column looks the same, so its wording decides.
    """
    first = next((row for row in rows if any(c.strip() for c in row)), [])
    if any(_COLUMN_NAME.fullmatch(cell.strip()) for cell in first):
        return False
    outline = read_outline(rows)
    if outline is None:
        return False
    levels = [_indent_level(row) for row in outline if any(c.strip() for c in row)]
    return levels[1] > levels[0]


def build_tree(rows: list[list[str]]) -> list[HierarchyNode]:
    """Build a tree from hierarchical tabular data using a stack-based approach."""
    # Virtual root
    root_children: list[HierarchyNode] = []
    # Stack of (depth, node) — we track root implicitly
    stack: list[tuple[int, HierarchyNode]] = []

    for row in rows:
        if not any(c.strip() for c in row):
            continue  # skip blank rows

        depth = _indent_level(row)
        # Get the label: first non-empty cell
        label = ""
        for cell in row:
            if cell.strip():
                label = cell.strip()
                break

        if not label:
            continue

        node = HierarchyNode(label=label, depth=depth)

        # Pop stack until we find a parent with depth < current
        while stack and stack[-1][0] >= depth:
            stack.pop()

        if stack:
            stack[-1][1].children.append(node)
        else:
            root_children.append(node)

        stack.append((depth, node))

    return root_children


def expand_multi_value_rows(rows: list[list[str]]) -> list[list[str]]:
    """Give each filled cell its own row so the tree keeps every value.

    A row like ["Parent", "Child"] puts the parent at column 0 and its first
    child at column 1, so it becomes ["Parent", ""] and ["", "Child"].
    """
    expanded: list[list[str]] = []
    for row in rows:
        filled_indices = [i for i, cell in enumerate(row) if cell.strip()]
        if len(filled_indices) <= 1:
            expanded.append(row)
            continue
        for idx in filled_indices:
            new_row = [""] * len(row)
            new_row[idx] = row[idx]
            expanded.append(new_row)
    return expanded


def _collect_all_nodes(
    nodes: list[HierarchyNode], ancestry: list[str]
) -> list[ParseItem]:
    """Recursively collect all nodes (parents and leaves) with their ancestry paths."""
    items: list[ParseItem] = []
    for node in nodes:
        items.append(
            ParseItem(
                text=node.label,
                index=0,  # will be re-indexed
                ancestry=ancestry,
            )
        )
        if node.children:
            items.extend(_collect_all_nodes(node.children, ancestry + [node.label]))
    return items


def parse_hierarchical(
    rows: list[list[str]],
    headers: list[str] | None = None,
    filename: str | None = None,
) -> ParseResult:
    """Parse tabular data detected as hierarchical into a tree + all items."""
    tree = build_tree(expand_multi_value_rows(rows))
    all_items = _collect_all_nodes(tree, [])
    # Re-index
    for i, item in enumerate(all_items):
        item.index = i

    raw_preview = rows[:5] if rows else None

    return ParseResult(
        format="hierarchical",
        items=all_items,
        hierarchy=tree,
        total_items=len(all_items),
        headers=headers,
        source_filename=filename,
        raw_preview=raw_preview,
    )
