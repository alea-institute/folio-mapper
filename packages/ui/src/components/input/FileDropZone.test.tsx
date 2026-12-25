import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FileDropZone } from './FileDropZone';

function file(name: string, size = 10): File {
  const result = new File(['x'], name);
  Object.defineProperty(result, 'size', { value: size });
  return result;
}

function drop(...files: File[]) {
  const input = document.querySelector('input[type=file]')!;
  const items = files.map((f) => ({ kind: 'file', type: f.type, getAsFile: () => f }));
  fireEvent.drop(input, { dataTransfer: { files, items, types: ['Files'] } });
}

function setup() {
  const onFile = vi.fn();
  render(<FileDropZone onFile={onFile} isLoading={false} />);
  return onFile;
}

it.each([
  ['an old Excel file', [file('list.xls')], 'list.xls is not a supported file.'],
  ['a file over the limit', [file('list.csv', 12.34 * 1024 * 1024)], 'list.csv has 12.4 MB.'],
  ['a file just over the limit', [file('list.csv', 10 * 1024 * 1024 + 1)], 'list.csv has 10.1 MB.'],
  ['two files', [file('a.csv'), file('b.csv')], 'Upload one file at a time.'],
])('says why it refuses %s', async (_name, files, message) => {
  const onFile = setup();
  drop(...files);
  expect((await screen.findByRole('alert')).textContent).toContain(message);
  expect(onFile).not.toHaveBeenCalled();
});

it('takes the message away when a file is accepted', async () => {
  const onFile = setup();
  drop(file('list.xls'));
  await screen.findByRole('alert');
  drop(file('list.csv'));
  await waitFor(() => expect(onFile).toHaveBeenCalled());
  expect(screen.queryByRole('alert')).toBeNull();
});
