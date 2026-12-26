import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchCandidates, fetchMandatoryFallback } from './folio/api-client';
import { fetchPipelineCandidates } from './pipeline/api-client';

const answer = (status: number, body: object = {}) =>
  new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const llm = { provider: 'custom', api_key: null, base_url: null, model: null };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

it.each([
  ['candidates', () => fetchCandidates([])],
  ['required branches', () => fetchMandatoryFallback('Appeal', 0, ['Service'])],
  ['pipeline', () => fetchPipelineCandidates([], llm)],
])('waits out the request limit: %s', async (_name, send) => {
  fetchMock
    .mockResolvedValueOnce(answer(429, { error: 'Rate limit exceeded' }))
    .mockResolvedValueOnce(answer(200, { ok: true }));
  const result = send();
  await vi.runAllTimersAsync();
  expect(await result).toEqual({ ok: true });
});

it('gives up after about a minute', async () => {
  fetchMock.mockImplementation(async () => answer(429));
  const result = fetchCandidates([]).catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(70_000);
  expect(await result).toMatch('429');
});

it('does not repeat other failures', async () => {
  fetchMock.mockResolvedValue(answer(500, { detail: 'Broken' }));
  await expect(fetchCandidates([])).rejects.toThrow('Broken');
  expect(fetchMock).toHaveBeenCalledOnce();
});
