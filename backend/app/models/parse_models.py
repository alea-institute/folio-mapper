from __future__ import annotations

from pydantic import BaseModel, Field


class TextRequest(BaseModel):
    text: str
    column: int | None = Field(default=None, ge=0)


class ParseItem(BaseModel):
    text: str
    index: int
    ancestry: list[str] = []


class HierarchyNode(BaseModel):
    label: str
    depth: int
    children: list[HierarchyNode] = []


class ParseResult(BaseModel):
    format: str  # "flat" | "hierarchical" | "text_single" | "text_multi"
    items: list[ParseItem]
    hierarchy: list[HierarchyNode] | None = None
    total_items: int
    headers: list[str] | None = None
    source_filename: str | None = None
    raw_preview: list[list[str]] | None = None
    # Set when rows fill several columns, so the user can pick the one with the items.
    # An outline uses every column, so it has no label column.
    columns: list[str] | None = None
    label_column: int | None = None
    # Set when a workbook shows several sheets, so the user can pick the one with the list.
    sheets: list[str] | None = None
    sheet: str | None = None
    # Names of the columns that the author of a workbook hid. They are left out.
    hidden_columns: list[str] | None = None
    # A title above the table. It is not an item.
    title: str | None = None
    # True when the levels come from the indentation of a workbook's cells.
    indented: bool = False
