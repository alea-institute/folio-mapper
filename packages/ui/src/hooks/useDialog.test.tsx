import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoToDialog } from '../components/mapping/GoToDialog';
import { ShortcutsOverlay } from '../components/mapping/ShortcutsOverlay';
import { useDialog } from './useDialog';

afterEach(cleanup);

function Dialog({ name, onClose }: { name: string; onClose: () => void }) {
  return (
    <div {...useDialog(onClose)} aria-label={name}>
      <button>{name} first</button>
      <button>{name} last</button>
    </div>
  );
}

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      {open && <Dialog name="A" onClose={() => setOpen(false)} />}
    </>
  );
}

const press = (key: string, init = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });

describe('useDialog', () => {
  it('moves focus in, closes on Escape, and returns focus', () => {
    render(<Host />);
    const opener = screen.getByText('Open');
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    press('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('keeps Tab inside', () => {
    render(<Dialog name="A" onClose={vi.fn()} />);
    screen.getByText('A last').focus();
    press('Tab');
    expect(document.activeElement).toBe(screen.getByText('A first'));
    press('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(screen.getByText('A last'));
  });

  it('closes only the top dialog', () => {
    const lower = vi.fn();
    const upper = vi.fn();
    render(
      <>
        <Dialog name="A" onClose={lower} />
        <Dialog name="B" onClose={upper} />
      </>,
    );
    press('Escape');
    expect(upper).toHaveBeenCalledOnce();
    expect(lower).not.toHaveBeenCalled();
  });
});

describe('dialogs', () => {
  it('closes the go-to dialog on Escape while its number field has focus', () => {
    const onClose = vi.fn();
    render(<GoToDialog totalItems={5} onGoTo={vi.fn()} onClose={onClose} />);
    expect(document.activeElement).toBe(screen.getByRole('spinbutton'));
    press('Escape');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes the shortcut list on Escape', () => {
    const onClose = vi.fn();
    render(<ShortcutsOverlay onClose={onClose} />);
    press('Escape');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
