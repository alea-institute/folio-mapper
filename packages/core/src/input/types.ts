export type ParseFormat = 'flat' | 'hierarchical' | 'text_single' | 'text_multi';

export interface ParseItem {
  text: string;
  index: number;
  ancestry: string[];
}

export interface HierarchyNode {
  label: string;
  depth: number;
  children: HierarchyNode[];
}

export interface ParseResult {
  format: ParseFormat;
  items: ParseItem[];
  hierarchy: HierarchyNode[] | null;
  total_items: number;
  headers: string[] | null;
  source_filename: string | null;
  raw_preview: string[][] | null;
  /** Column names, set when the rows fill several columns. */
  columns?: string[] | null;
  /** The column that holds the items. Null when every column does. */
  label_column?: number | null;
  /** Sheet names, set when a workbook shows several sheets. */
  sheets?: string[] | null;
  /** The sheet that the items come from. */
  sheet?: string | null;
  /** Names of hidden workbook columns, which are left out. */
  hidden_columns?: string[] | null;
  /** A title above the table, which is not an item unless the user says so. */
  title?: string | null;
  /** Set once the user has included the title as the first item. */
  title_is_item?: boolean;
  /** True when the levels come from the indentation of a workbook's cells. */
  indented?: boolean;
}

export type Screen = 'input' | 'confirming' | 'mapping';
