#!/usr/bin/env node
// Mechanical checks for an implementation plan written with the write-implementation-plan skill.
// Usage: node check-plan.mjs <plan.md> [--docs <file-or-dir> ...] [--template]
//   --docs      also scan source documents (PRD, ADRs, AGENTS.md) for unresolved markers
//   --template  checking a template: {{placeholders}} are allowed
// Exit code 1 when any error is found. No dependencies (Node 18+).
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { join, extname } from 'node:path';

const argv = process.argv.slice(2);
if (!argv.length || argv.includes('-h') || argv.includes('--help')) {
  console.log('Usage: node check-plan.mjs <plan.md> [--docs <file-or-dir> ...] [--template]');
  process.exit(argv.length ? 0 : 2);
}
const template = argv.includes('--template');
const planPath = argv.find((a) => !a.startsWith('--'));
const docs = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--docs') {
    while (argv[i + 1] && !argv[i + 1].startsWith('--')) docs.push(argv[++i]);
  }
}

const errors = [];
const warnings = [];
const text = readFileSync(planPath, 'utf8');
const lines = text.split(/\r?\n/);

const COLUMNS = ['task', 'observable outcome', 'prd/adr links', 'prerequisites', 'owner/model', 'editable files', 'verification and handoff', 'status'];
const STATUSES = new Set(['todo', 'brief-ready', 'running', 'review', 'done', 'blocked', 'cut']);
const FORBIDDEN_HEADING = /(contradiction|open question|unresolved|ambiguit|decisions? (recorded|made|taken) during|first (bounded )?task|to be decided)/i;
// Upper-case markers are matched case-sensitively so ordinary words ("unverified order") pass.
const MARKERS_CS = /\bUNVERIFIED\b|\bTBD\b|\?\?\?/;
const MARKERS_CI = /\bto be (confirmed|decided)\b|\(to confirm\)/i;
const hasMarker = (l) => MARKERS_CS.test(l) || MARKERS_CI.test(l);
const REQUIRED_SECTIONS = [
  ['baseline', /baseline/i],
  ['phases', /phases/i],
  ['dependency matrix', /matrix/i],
  ['critical path', /critical path/i],
  ['parallel windows', /parallel/i],
  ['shared-file hotspots', /hotspot/i],
  ['execution protocol', /execution protocol/i],
  ['failure handling / rollback', /failure|rollback/i],
  ['definition of done', /definition of done/i],
];

// Split a table row on unescaped pipes outside inline code.
function cells(line) {
  const out = [];
  let cur = '';
  let code = false;
  const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (c === '`') code = !code;
    if (c === '|' && !code) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  out.push(cur.trim());
  return out;
}

// Headings and markers
const headings = [];
let inFence = false;
lines.forEach((l, i) => {
  if (/^\s*```/.test(l)) inFence = !inFence;
  if (inFence) return;
  const h = l.match(/^(#{1,6})\s+(.*)$/);
  if (h) {
    headings.push(h[2]);
    if (FORBIDDEN_HEADING.test(h[2])) errors.push(`line ${i + 1}: forbidden section "${h[2]}" — resolve it in the source docs and remove it from the plan`);
  }
  if (hasMarker(l)) errors.push(`line ${i + 1}: unresolved marker: ${l.trim().slice(0, 120)}`);
  if (!template && /\{\{[^}]*\}\}/.test(l)) errors.push(`line ${i + 1}: template placeholder left: ${l.trim().slice(0, 120)}`);
});
for (const [name, re] of REQUIRED_SECTIONS) {
  if (!headings.some((h) => re.test(h))) errors.push(`missing section: ${name}`);
}
if (!/Status:\s*\**\s*(DRAFT|APPROVED)/i.test(text)) errors.push('missing status line ("Status: DRAFT…" or "Status: APPROVED…")');

// Matrix
const headerIdx = lines.findIndex((l) => {
  if (!l.trim().startsWith('|')) return false;
  const c = cells(l).map((x) => x.toLowerCase());
  return c[0] === 'task' && c.includes('observable outcome');
});
const rows = [];
if (headerIdx < 0) {
  errors.push('dependency matrix table not found (header must start with "| Task | Observable outcome |")');
} else {
  const header = cells(lines[headerIdx]).map((x) => x.toLowerCase());
  COLUMNS.forEach((col, k) => {
    if (header[k] !== col) errors.push(`matrix column ${k + 1} should be "${col}", found "${header[k] ?? '(none)'}"`);
  });
  for (let i = headerIdx + 2; i < lines.length && lines[i].trim().startsWith('|'); i++) {
    const c = cells(lines[i]);
    if (c.length !== header.length) errors.push(`line ${i + 1}: ${c.length} columns, header has ${header.length}`);
    const id = (c[0].match(/\bT\d+(?:-fix-\d+)?\b/) || [])[0];
    if (!id) { errors.push(`line ${i + 1}: first cell has no task id (T00, T01, …)`); continue; }
    rows.push({ id, line: i + 1, cells: c });
  }
}

const ids = new Map();
for (const r of rows) {
  if (ids.has(r.id)) errors.push(`line ${r.line}: duplicate task id ${r.id}`);
  ids.set(r.id, r);
}
const base = rows.filter((r) => !r.id.includes('-fix-')).map((r) => Number(r.id.slice(1)));
base.forEach((n, k) => {
  if (k > 0 && n !== base[k - 1] + 1) errors.push(`task numbering jumps from T${String(base[k - 1]).padStart(2, '0')} to T${String(n).padStart(2, '0')} — renumber rows and every reference`);
});

const graph = new Map();
for (const r of rows) {
  // "(parallel with T04, T06)" notes concurrency, not a dependency.
  const prereq = (r.cells[3] ?? '').replace(/\([^)]*parallel[^)]*\)/gi, '');
  const deps = [...new Set(prereq.match(/\bT\d+(?:-fix-\d+)?\b/g) || [])];
  for (const d of deps) {
    if (!ids.has(d)) errors.push(`line ${r.line}: ${r.id} depends on unknown ${d}`);
    if (d === r.id) errors.push(`line ${r.line}: ${r.id} depends on itself`);
  }
  graph.set(r.id, deps.filter((d) => ids.has(d) && d !== r.id));
  const status = (r.cells[7] ?? '').toLowerCase().match(/[a-z-]+/)?.[0];
  if (!STATUSES.has(status)) errors.push(`line ${r.line}: ${r.id} status "${r.cells[7]}" not one of ${[...STATUSES].join(', ')}`);
  if (status === 'done' && !/[0-9a-f]{7,}/i.test(r.cells[7])) warnings.push(`line ${r.line}: ${r.id} is done without a commit hash`);
  if (!(r.cells[5] ?? '').trim()) errors.push(`line ${r.line}: ${r.id} has no editable files`);
  const verify = r.cells[6] ?? '';
  const owner = (r.cells[4] ?? '').toLowerCase();
  if (!/orchestrator/.test(owner) && !/red/i.test(verify) && !/review|qa|close/i.test(r.cells[0])) {
    warnings.push(`line ${r.line}: ${r.id} is delegated but its verification names no Red (failing-first) evidence`);
  }
  if (/\bext\b/.test(owner) && !/fallback/.test(owner)) errors.push(`line ${r.line}: ${r.id} uses an external CLI without a named fallback`);
}
const state = new Map();
function visit(n, path) {
  if (state.get(n) === 2) return;
  if (state.get(n) === 1) { errors.push(`dependency cycle: ${[...path, n].join(' → ')}`); return; }
  state.set(n, 1);
  for (const d of graph.get(n) || []) visit(d, [...path, n]);
  state.set(n, 2);
}
for (const n of graph.keys()) visit(n, []);

// Source documents
function walk(p) {
  const st = statSync(p);
  if (st.isDirectory()) return readdirSync(p).flatMap((f) => walk(join(p, f)));
  return ['.md', '.markdown', '.txt'].includes(extname(p).toLowerCase()) ? [p] : [];
}
const DOC_HEADING = /^#+\s.*(open questions?|unresolved|to confirm)/i;
for (const d of docs) {
  for (const f of walk(d)) {
    readFileSync(f, 'utf8').split(/\r?\n/).forEach((l, i) => {
      if (hasMarker(l) || DOC_HEADING.test(l)) errors.push(`${f}:${i + 1}: unresolved marker in source doc: ${l.trim().slice(0, 120)}`);
    });
  }
}

for (const w of warnings) console.log(`warning: ${w}`);
for (const e of errors) console.log(`error:   ${e}`);
console.log(`\n${planPath}: ${rows.length} matrix rows, ${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
