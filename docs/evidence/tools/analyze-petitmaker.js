// PetitMaker agent source metrics — static analysis for the report.
const fs = require('fs');
const path = require('path');

const ROOT = 'C:/幕景/upstream-references/PetitMaker';
const AGENT = path.join(ROOT, 'src/agent');

function walk(dir) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(walk(p));
    else out.push(p);
  }
  return out;
}

const files = walk(AGENT);
let totalLines = 0, totalBytes = 0;
const bySub = {};
for (const f of files) {
  const txt = fs.readFileSync(f, 'utf8');
  const lines = txt.split('\n').length;
  const bytes = Buffer.byteLength(txt);
  totalLines += lines; totalBytes += bytes;
  const rel = path.relative(AGENT, f).replace(/\\/g, '/');
  const sub = rel.includes('/') ? rel.split('/')[0] : '(root)';
  bySub[sub] = bySub[sub] || { files: 0, lines: 0, bytes: 0 };
  bySub[sub].files++; bySub[sub].lines += lines; bySub[sub].bytes += bytes;
}
console.log('AGENT files', files.length, 'lines', totalLines, 'bytes', totalBytes);
console.log(JSON.stringify(bySub, null, 1));

const tsFiles = files.filter(f => f.endsWith('.ts'));
let tsLines = 0; for (const f of tsFiles) tsLines += fs.readFileSync(f, 'utf8').split('\n').length;
console.log('agent .ts files', tsFiles.length, 'lines', tsLines);

// key files lines
for (const rel of ['core/loop.ts','core/governor.ts','core/compaction.ts','core/project-messages.ts','core/project-view.ts','core/gates.ts','core/types.ts','core/log.ts','core/steering.ts','core/retry.ts','core/assembler.ts','exec/executor.ts','exec/runner.ts','tools/tools.ts','tools/tools-annotations.ts','skills.ts','system-prompt.ts','session/persist.ts','session/store.ts','providers/defaults.ts']) {
  const f = path.join(AGENT, rel);
  if (fs.existsSync(f)) console.log('LINES', rel, fs.readFileSync(f,'utf8').split('\n').length);
}

// prompts
const pdir = path.join(AGENT, 'prompts');
let pb = 0;
for (const n of fs.readdirSync(pdir).sort()) {
  const b = fs.statSync(path.join(pdir, n)).size; pb += b;
  console.log('PROMPT', n, b);
}
console.log('PROMPTS total', pb);
const sdir = path.join(AGENT, 'skills');
let sb = 0; let sc = 0;
for (const n of fs.readdirSync(sdir).filter(x=>x.endsWith('.md')).sort()) {
  const b = fs.statSync(path.join(sdir, n)).size; sb += b; sc++;
  console.log('SKILL', n, b);
}
console.log('SKILLS', sc, 'bytes', sb);

// Tools: parse TOOL_SCHEMAS names in tools.ts between line 105 and 545 + annotations
const toolsSrc = fs.readFileSync(path.join(AGENT, 'tools/tools.ts'), 'utf8');
const annSrc = fs.readFileSync(path.join(AGENT, 'tools/tools-annotations.ts'), 'utf8');
const names = [...annSrc.matchAll(/name: '([a-z_]+)',\s*\n\s*description:/g)].map(m => m[1]);
const tnames = [...toolsSrc.matchAll(/^\s{4}name: '([a-z_]+)',/gm)].map(m => m[1]);
console.log('ANNOTATION TOOLS', names);
console.log('TOOLS', tnames.length, tnames.join(','));
console.log('TOTAL TOOLS', names.length + tnames.length);
const writePart = toolsSrc.slice(toolsSrc.indexOf('export const TOOL_HANDLERS'), toolsSrc.indexOf('export async function executeToolCall'));
const writes = [...writePart.matchAll(/^\s{2}([a-z_]+): \{ write: true/gm)].map(m => m[1]);
console.log('WRITE FLAGGED', writes.length, writes.join(','));
console.log('WIDE 5 = clear_area, build_road_network, delegate_task, undo, redo');