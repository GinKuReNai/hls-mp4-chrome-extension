import { randomUUID } from 'node:crypto';

const active = new Set(['queued', 'running', 'cancelling', 'finalizing']);

export function createDownloads({ download, concurrency = 3, capacity = 20, history = 80 }) {
  const jobs = new Map();
  const running = new Map();
  let stopping = false;

  function snapshot({ url, ...job }) {
    return job;
  }

  function schedule() {
    if (stopping) return;
    for (const job of jobs.values()) {
      if (running.size >= concurrency) break;
      if (job.state !== 'queued') continue;
      const controller = new AbortController();
      job.state = 'running';
      const task = Promise.resolve().then(async () => {
        try {
          job.bytes = await download({
            url: job.url, filename: job.filename, signal: controller.signal,
            onBytes: bytes => { job.bytes = bytes; },
            onFinalize: () => { job.state = 'finalizing'; },
          });
          job.state = 'complete';
        } catch (error) {
          job.state = controller.signal.aborted ? 'cancelled' : 'error';
          if (job.state === 'error') job.error = error.message;
        } finally {
          delete job.url;
          running.delete(job.id);
          schedule();
        }
      });
      running.set(job.id, { controller, task });
    }
  }

  function cancel(id) {
    const job = jobs.get(id);
    if (!job) return undefined;
    if (job.state === 'queued') {
      job.state = 'cancelled';
      delete job.url;
    } else if (job.state === 'running') {
      job.state = 'cancelling';
      running.get(id).controller.abort();
    }
    return snapshot(job);
  }

  return {
    list: () => [...jobs.values()].reverse().map(snapshot),
    enqueue(url, title) {
      if (stopping) return { status: 503, error: '保存サービスは停止中です。' };
      const current = [...jobs.values()].filter(job => active.has(job.state));
      const existing = current.find(job => job.url === url && job.state !== 'cancelling');
      if (existing) return { status: 200, job: snapshot(existing) };
      if (current.length >= capacity) return { status: 429, error: 'ダウンロード待ちが上限に達しました。' };

      const id = randomUUID();
      const safeTitle = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
      const stem = [...safeTitle].slice(0, 40).join('').trim().replace(/[. ]+$/g, '');
      const job = { id, url, filename: `HLS-${stem || 'video'}-${id}.mp4`, state: 'queued', bytes: 0 };
      jobs.set(id, job);
      for (const entry of jobs.values()) {
        if (jobs.size <= history) break;
        if (!active.has(entry.state)) jobs.delete(entry.id);
      }
      schedule();
      return { status: 201, job: snapshot(job) };
    },
    cancel,
    async shutdown() {
      stopping = true;
      for (const id of jobs.keys()) cancel(id);
      await Promise.all([...running.values()].map(({ task }) => task));
    },
  };
}
