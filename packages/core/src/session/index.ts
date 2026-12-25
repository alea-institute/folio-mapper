import type { ParseResult, Screen } from '../input/types';
import type { MappingResponse } from '../folio/types';
import type { BranchState, BranchSortMode, NodeStatus, StatusFilter } from '../mapping/types';
import type { PipelineItemMetadata } from '../pipeline/types';
import type { SuggestionEntry } from '../suggestion/types';
import type { ReviewEntry } from '../review/types';

export const SESSION_VERSION = '1.3';

export interface SessionFile {
  // Metadata
  version: string;
  created: string; // ISO 8601
  updated: string; // ISO 8601
  source_file: string | null;
  input_format: string | null;
  total_nodes: number;
  completed: number;
  skipped: number;
  current_position: number;

  // LLM context
  provider: string | null;
  model: string | null;

  // Reconstructable state
  text_input: string;
  parse_result: ParseResult | null;
  mapping_response: MappingResponse | null;
  pipeline_metadata: PipelineItemMetadata[] | null;
  /** Items that the model did not check. Files from earlier versions lack the list. */
  unchecked_items?: number[];

  // User progress
  selections: Record<number, string[]>;
  node_statuses: Record<number, NodeStatus>;
  notes: Record<number, string>;
  screen: Screen;

  // Preferences
  branch_states: Record<string, BranchState>;
  input_branch_states: Record<string, BranchState>;
  branch_sort_mode: BranchSortMode;
  custom_branch_order: string[];
  status_filter: StatusFilter;

  // Suggestion queue
  suggestion_queue: SuggestionEntry[];

  // Review queue
  review_queue: ReviewEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function field(value: unknown, name: string): unknown {
  return isRecord(value) ? value[name] : undefined;
}

function isListOf(value: unknown, check: (entry: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(check);
}

/** A row's result, or null for a row whose results never arrived. */
function isResult(value: unknown): boolean {
  return (
    value === null ||
    isListOf(field(value, 'branch_groups'), (group) => isListOf(field(group, 'candidates'), isRecord))
  );
}

export function validateSession(data: unknown): SessionFile | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;

  // Required fields check
  if (typeof d.version !== 'string') return null;
  if (typeof d.created !== 'string') return null;
  if (typeof d.updated !== 'string') return null;
  if (typeof d.total_nodes !== 'number') return null;
  if (typeof d.screen !== 'string') return null;

  // Must have a valid screen value
  if (!['input', 'confirming', 'mapping'].includes(d.screen as string)) return null;

  // Check the parts that every screen reads. Older files may lack them; damaged
  // ones must not reach a screen, because the app would save the damage.
  if (d.parse_result != null && !isListOf(field(d.parse_result, 'items'), isRecord)) return null;
  if (d.mapping_response != null && !isListOf(field(d.mapping_response, 'items'), isResult)) return null;

  return d as unknown as SessionFile;
}

export interface SessionSummary {
  created: string;
  totalNodes: number;
  completed: number;
  skipped: number;
}

export function sessionSummary(session: SessionFile): SessionSummary {
  return {
    created: session.created,
    totalNodes: session.total_nodes,
    completed: session.completed,
    skipped: session.skipped,
  };
}
