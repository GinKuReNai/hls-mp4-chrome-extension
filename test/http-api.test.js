import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { createRequestHandler } from '../lib/http-api.js';

const authority = '127.0.0.1:18765';
const handler = createRequestHandler({
  authority,
  token: 'test',
  downloads: {
    list: () => [],
    enqueue: (url, title) => ({ status: 201, job: { url, title } }),
  },
});

async function request(method, url, body = '', headers = {}) {
  const request = Object.assign(Readable.from([Buffer.from(body)]), {
    method, url,
    headers: { host: authority, authorization: 'Bearer test', 'content-type': 'application/json', ...headers },
  });
  let result;
  await handler(request, {
    writeHead(status, headers) { result = { status, headers }; },
    end(body) { result.body = JSON.parse(body); },
  });
  return result;
}

test('requires the configured host and bearer token', async () => {
  assert.equal((await request('GET', '/jobs', '', { host: 'example.test' })).status, 403);
  assert.equal((await request('GET', '/jobs', '', { authorization: 'Bearer fail' })).status, 403);
  assert.deepEqual((await request('GET', '/jobs')).body, { jobs: [] });
});

test('validates content type, byte limit, and the source URL', async () => {
  assert.equal((await request('POST', '/jobs', '', { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await request('POST', '/jobs', 'あ'.repeat(12000))).status, 413);
  assert.equal((await request('POST', '/jobs', '{"url":"file:///etc/passwd"}')).status, 400);
  assert.equal((await request('POST', '/jobs', '{"url":"https://user@example.test/"}')).status, 400);
  const result = await request('POST', '/jobs', '{"url":"https://example.test/video.m3u8?key=1#ignored","title":"動画"}');
  assert.equal(result.status, 201);
  assert.equal(result.body.url, 'https://example.test/video.m3u8?key=1');
});
