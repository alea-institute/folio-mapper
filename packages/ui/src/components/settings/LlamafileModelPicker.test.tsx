import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ModelStatus } from '@folio-mapper/core';
import { LlamafileModelPicker } from './LlamafileModelPicker';

const model: ModelStatus = {
  id: 'small',
  name: 'Small Model',
  filename: 'small.gguf',
  description: 'A model.',
  sizeBytes: 2_000_000_000,
  downloaded: false,
  active: false,
  downloadState: 'error',
};

it('says that a download failed and offers another try', () => {
  const onDownload = vi.fn();
  render(
    <LlamafileModelPicker
      models={[model]}
      onDownload={onDownload}
      onDelete={vi.fn()}
      onSetActive={vi.fn()}
    />,
  );
  expect(screen.getByRole('alert').textContent).toContain('The download did not finish.');
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  expect(onDownload).toHaveBeenCalledWith('small');
});

it('offers to start the active model only while it does not run', () => {
  const onSetActive = vi.fn();
  const active: ModelStatus = { ...model, downloaded: true, active: true, downloadState: 'complete' };
  const picker = (stopped: boolean) => (
    <LlamafileModelPicker
      models={[active]}
      stopped={stopped}
      onDownload={vi.fn()}
      onDelete={vi.fn()}
      onSetActive={onSetActive}
    />
  );
  const { rerender } = render(picker(false));
  expect(screen.queryByRole('button', { name: 'Start Small Model' })).toBeNull();
  rerender(picker(true));
  fireEvent.click(screen.getByRole('button', { name: 'Start Small Model' }));
  expect(onSetActive).toHaveBeenCalledWith('small');
});
