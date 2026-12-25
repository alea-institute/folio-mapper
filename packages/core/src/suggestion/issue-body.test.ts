import { describe, expect, it } from 'vitest';
import { newIssueLink } from './issue-body';

const REPO = 'https://github.com/example/ontology';

describe('newIssueLink', () => {
  it('fills in a short issue', () => {
    const link = newIssueLink(REPO, 'Title & more', 'Line 1\nLine 2', 'Paste here');
    expect(link.isComplete).toBe(true);
    const url = new URL(link.url);
    expect(url.origin + url.pathname).toBe(`${REPO}/issues/new`);
    expect(url.searchParams.get('title')).toBe('Title & more');
    expect(url.searchParams.get('body')).toBe('Line 1\nLine 2');
  });

  it.each([
    ['long text', 'word '.repeat(2000)],
    ['text that grows when encoded', '法'.repeat(1000)],
  ])('replaces %s with the placeholder', (_name, body) => {
    const link = newIssueLink(REPO, 'Title', body, 'Paste here');
    expect(link.isComplete).toBe(false);
    expect(new URL(link.url).searchParams.get('body')).toBe('Paste here');
  });
});
