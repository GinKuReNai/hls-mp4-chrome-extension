import { timingSafeEqual } from 'node:crypto';

const maxBodyBytes = 32 * 1024;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readSource(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new RequestError(415, 'JSON が必要です。');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      request.resume();
      throw new RequestError(413, 'リクエストが長すぎます。');
    }
    chunks.push(chunk);
  }
  try {
    const { url: raw, title } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof raw !== 'string') throw new Error();
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    url.hash = '';
    return { url: url.href, title: typeof title === 'string' ? title : '' };
  } catch {
    throw new RequestError(400, '有効な HTTP または HTTPS の HLS URL が必要です。');
  }
}

export function createRequestHandler({ authority, token, downloads }) {
  const expected = Buffer.from(`Bearer ${token}`);
  return async (request, response) => {
    function send(status, payload) {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(payload));
    }

    const supplied = Buffer.from(request.headers.authorization ?? '');
    if (request.headers.host !== authority ||
        supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      return send(403, { error: '接続キーを確認してください。' });
    }
    try {
      if (request.method === 'GET' && request.url === '/jobs') {
        return send(200, { jobs: downloads.list() });
      }
      if (request.method === 'POST' && request.url === '/jobs') {
        const { url, title } = await readSource(request);
        const { status, job, error } = downloads.enqueue(url, title);
        return send(status, job ?? { error });
      }
      const id = /^\/jobs\/([0-9a-f-]{36})$/.exec(request.url)?.[1];
      if (request.method === 'DELETE' && id) {
        const job = downloads.cancel(id);
        if (job) return send(200, job);
      }
      return send(404, { error: '処理が見つかりません。' });
    } catch (error) {
      if (error instanceof RequestError) return send(error.status, { error: error.message });
      return send(500, { error: '保存サービスで処理に失敗しました。' });
    }
  };
}
