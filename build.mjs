import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const html = read('src/index.html')
  .replace('/*__CSS__*/', () => read('src/styles.css'))
  .replace('/*__WORLD__*/', () => read('src/world.js'))
  .replace('/*__RENDER__*/', () => read('src/render.js'))
  .replace('/*__PLANNER__*/', () => read('src/planner.js'))
  .replace('/*__INTENT__*/', () => read('src/intent.js'))
  .replace('/*__OPS__*/', () => read('src/ops.js'))
  .replace('/*__PANEL__*/', () => read('src/panel.js'))
  .replace('/*__MAIN__*/', () => read('src/main.js'));

const out = resolve(root, '谷地工坊-Agent复刻.html');
writeFileSync(out, html, 'utf8');
console.log('built', out, (html.length / 1024).toFixed(1) + 'KB');
