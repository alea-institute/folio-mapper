import { describe, expect, it } from 'vitest';
import { SESSION_VERSION, validateSession } from './index';

const group = { branch: 'Area of Law', branch_color: '#000', candidates: [] };
const item = { item_index: 0, item_text: 'Contract Law', branch_groups: [group], total_candidates: 0 };
const file = {
  version: SESSION_VERSION,
  created: '2026-12-25T00:00:00Z',
  updated: '2026-12-25T00:00:00Z',
  total_nodes: 1,
  screen: 'mapping',
  parse_result: { format: 'flat', items: [{ text: 'Contract Law', index: 0, ancestry: [] }] },
  mapping_response: { items: [item], total_items: 1, branches_available: [] },
};

describe('validateSession', () => {
  it.each([
    ['a whole file', {}],
    ['a file saved before any mapping', { screen: 'input', parse_result: null, mapping_response: null }],
    ['an older file without the newer fields', { parse_result: undefined, mapping_response: undefined }],
    ['a row whose results never arrived', { mapping_response: { items: [null, item] } }],
  ])('accepts %s', (_name, change) => {
    expect(validateSession({ ...file, ...change })).not.toBeNull();
  });

  it.each([
    ['results without items', { mapping_response: {} }],
    ['a result without its branches', { mapping_response: { items: [{ item_index: 0 }] } }],
    ['a branch without candidates', { mapping_response: { items: [{ ...item, branch_groups: [{}] }] } }],
    ['a list without items', { parse_result: { format: 'flat' } }],
    ['a list with empty items', { parse_result: { format: 'flat', items: [null] } }],
    ['a text in place of the results', { mapping_response: 'cut off' }],
  ])('rejects %s, which no screen can show', (_name, change) => {
    expect(validateSession({ ...file, ...change })).toBeNull();
  });
});
