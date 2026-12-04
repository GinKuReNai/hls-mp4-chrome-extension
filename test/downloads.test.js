import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { createDownloads } from '../lib/downloads.js';

test('deduplicates, queues, cancels, and starts the next job', async () => {
  const running = new Map();
  const downloads = createDownloads({
    concurrency: 1,
    capacity: 2,
    download: ({ url, signal }) => new Promise((resolve, reject) => {
      running.set(url, resolve);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
  });
  const first = 'https://example.test/first.m3u8';
  const next = 'https://example.test/next.m3u8';
  const { job } = downloads.enqueue(first, 'A/B');
  assert.equal(job.state, 'running');
  assert.match(job.filename, /^HLS-A_B-/);
  assert.equal(downloads.enqueue(first, '').job.id, job.id);
  assert.equal(downloads.enqueue(next, '').job.state, 'queued');
  assert.equal(downloads.enqueue('https://example.test/third.m3u8', '').status, 429);
  await setImmediate();

  assert.equal(downloads.cancel(job.id).state, 'cancelling');
  await setImmediate();
  assert.equal(downloads.list()[1].state, 'cancelled');
  running.get(next)(123);
  await setImmediate();
  assert.equal(downloads.list()[0].state, 'complete');
  assert.equal(downloads.list()[0].bytes, 123);
  assert.ok(downloads.list().every(entry => !Object.hasOwn(entry, 'url')));
  await downloads.shutdown();
});

test('shutdown clears queued jobs and cancels a job before it launches', async () => {
  const downloads = createDownloads({
    concurrency: 1,
    download: async ({ signal }) => signal.throwIfAborted(),
  });
  downloads.enqueue('https://example.test/first.m3u8', '');
  downloads.enqueue('https://example.test/next.m3u8', '');
  await downloads.shutdown();
  assert.deepEqual(downloads.list().map(job => job.state), ['cancelled', 'cancelled']);
  assert.equal(downloads.enqueue('https://example.test/next.m3u8', '').status, 503);
});
