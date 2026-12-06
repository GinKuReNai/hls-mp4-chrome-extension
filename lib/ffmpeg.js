import { spawn } from 'node:child_process';
import { rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export function createDownloader(directory, { launch = spawn } = {}) {
  return async function download({ url, filename, signal, onBytes, onFinalize }) {
    signal.throwIfAborted();
    const output = join(directory, filename);
    const partial = output + '.part';
    const args = [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-nostats',
      '-progress', 'pipe:1', '-protocol_whitelist', 'http,https,tcp,tls,crypto',
      '-rw_timeout', '30000000', '-i', url,
      '-map', '0:v:0?', '-map', '0:a:0?', '-c', 'copy', '-f', 'mp4', '-n', partial,
    ];
    const child = launch('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let diagnostics = '';
    let launchError;
    let timer;
    let published = false;
    const progress = createInterface({ input: child.stdout });
    progress.on('line', line => {
      const bytes = /^total_size=(\d+)$/.exec(line)?.[1];
      if (bytes) onBytes(Number(bytes));
    });
    child.stderr.setEncoding('utf8').on('data', text => {
      diagnostics = (diagnostics + text).slice(-2000);
    });
    child.once('error', error => { launchError = error; });

    function abort() {
      child.kill('SIGTERM');
      timer = setTimeout(() => child.kill('SIGKILL'), 4000);
      timer.unref();
    }
    signal.addEventListener('abort', abort, { once: true });
    try {
      const code = await new Promise(resolve => child.once('close', resolve));
      signal.throwIfAborted();
      if (code !== 0) {
        if (launchError?.code === 'ENOENT') {
          throw new Error('ffmpeg が見つかりません。保存サービスを起動する端末で ffmpeg -version が実行できるか確認してください。');
        }
        if (/No space left on device/i.test(diagnostics)) throw new Error('保存先の空き容量が不足しています。');
        if (/Permission denied/i.test(diagnostics)) throw new Error('FFmpeg がアクセスを拒否されました。');
        throw new Error(`FFmpeg が終了しました（終了コード: ${code ?? '不明'}）。`);
      }

      onFinalize();
      try {
        const { size } = await stat(partial);
        await rename(partial, output);
        published = true;
        return size;
      } catch (error) {
        throw new Error(`保存先にファイルを確定できませんでした（${error.code ?? '不明'}）。`);
      }
    } finally {
      signal.removeEventListener('abort', abort);
      clearTimeout(timer);
      progress.close();
      if (!published) await rm(partial, { force: true }).catch(error => console.error(error.code));
    }
  };
}
