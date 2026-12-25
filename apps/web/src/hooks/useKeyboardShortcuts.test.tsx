import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { MappingResponse } from '@folio-mapper/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMappingStore } from '../store/mapping-store';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

const onExport = vi.fn();

function Review({ dialog = false }) {
  const { showShortcutsOverlay } = useKeyboardShortcuts(true, onExport);
  return (
    <>
      <button>Edit</button>
      <input type="checkbox" aria-label="candidate" />
      <input type="range" aria-label="limit" />
      <textarea aria-label="notes" />
      {dialog && <div role="dialog"><button>Format</button></div>}
      {showShortcutsOverlay && <div role="dialog" aria-label="shortcuts" />}
    </>
  );
}

const state = () => useMappingStore.getState();
const press = (key: string, target: Element = document.body, init = {}) =>
  fireEvent.keyDown(target, { key, ...init });

beforeEach(() => {
  const items = [0, 1, 2].map((i) => ({
    item_index: i, item_text: `Item ${i}`, branch_groups: [], total_candidates: 0,
  }));
  state().resetMapping();
  state().startMapping(
    { items, total_items: 3, branches_available: [] } as MappingResponse,
    3,
  );
});

afterEach(cleanup);

describe('useKeyboardShortcuts', () => {
  it.each(['Enter', 'ArrowRight', 's', 'A'])('leaves the review alone under a dialog: %s', (key) => {
    render(<Review dialog />);
    const before = { index: state().currentItemIndex, statuses: state().nodeStatuses };
    press(key, screen.getByText('Format'), { shiftKey: key === 'A' });
    expect({ index: state().currentItemIndex, statuses: state().nodeStatuses }).toEqual(before);
  });

  it('lets Enter press a button reached with the keyboard', () => {
    render(<Review />);
    const button = screen.getByText('Edit');
    button.focus();
    expect(press('Enter', button)).toBe(true); // true: not prevented
    expect(state().currentItemIndex).toBe(0);
  });

  it('moves on when Enter follows a mouse click on a button', () => {
    render(<Review />);
    const button = screen.getByText('Edit');
    fireEvent.pointerDown(button);
    button.focus();
    press('Enter', button);
    expect(state().currentItemIndex).toBe(1);
  });

  it('gives Enter back to a clicked button once focus has moved', () => {
    render(<Review />);
    const button = screen.getByText('Edit');
    fireEvent.pointerDown(button);
    button.focus();
    screen.getByLabelText('candidate').focus();
    button.focus();
    press('Enter', button);
    expect(state().currentItemIndex).toBe(0);
  });

  it('works after a click on a candidate checkbox', () => {
    render(<Review />);
    press('Enter', screen.getByLabelText('candidate'));
    expect(state().currentItemIndex).toBe(1);
  });

  it.each(['limit', 'notes'])('leaves arrow keys to the %s field', (name) => {
    render(<Review />);
    press('ArrowRight', screen.getByLabelText(name));
    expect(state().currentItemIndex).toBe(0);
  });

  it('leaves browser history keys alone', () => {
    render(<Review />);
    expect(press('ArrowLeft', document.body, { altKey: true })).toBe(true);
    expect(press('ArrowRight', document.body, { metaKey: true })).toBe(true);
    expect(state().currentItemIndex).toBe(0);
  });

  it('toggles the shortcut list with "?"', () => {
    render(<Review />);
    press('?');
    expect(screen.getByLabelText('shortcuts')).toBeInTheDocument();
    press('?');
    expect(screen.queryByLabelText('shortcuts')).toBeNull();
  });
});
