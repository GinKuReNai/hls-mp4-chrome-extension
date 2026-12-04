import { cp, rm } from 'node:fs/promises';

await Promise.all(['vendor', 'save.html', 'save.css', 'save.js', 'hls.js'].map(name =>
  rm(`dist/${name}`, { recursive: true, force: true }),
));
await cp('src', 'dist', { recursive: true });
