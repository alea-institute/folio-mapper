// @vitest-environment jsdom
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { MappingToolbar } from './MappingToolbar';

it('reaches 100% when every item is completed or skipped', () => {
  const props = { currentIndex: 2, totalItems: 3 } as ComponentProps<typeof MappingToolbar>;
  const percent = (nodeStatuses: typeof props.nodeStatuses) =>
    /(\d+)%<\/span>/.exec(renderToStaticMarkup(<MappingToolbar {...props} nodeStatuses={nodeStatuses} />))?.[1];

  expect(percent({ 0: 'completed', 1: 'skipped', 2: 'pending' })).toBe('67');
  expect(percent({ 0: 'completed', 1: 'skipped', 2: 'completed' })).toBe('100');
});
