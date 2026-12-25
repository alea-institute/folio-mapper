import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { IriDisplay } from './IriDisplay';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function expand(clipboard: unknown) {
  vi.stubGlobal('navigator', { clipboard });
  render(<IriDisplay iri="https://example.org/R1" iriHash="R1" />);
  fireEvent.click(screen.getByTitle('Expand IRI'));
}

it('copies the address where the browser offers a clipboard', () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  expand({ writeText });
  fireEvent.click(screen.getByTitle('Copy IRI'));
  expect(writeText).toHaveBeenCalledWith('https://example.org/R1');
});

it('shows no copy button on plain HTTP, where the browser offers none', () => {
  expand(undefined);
  expect(screen.getByText('https://example.org/R1')).toBeTruthy();
  expect(screen.queryByTitle('Copy IRI')).toBeNull();
});
