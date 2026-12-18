// npm run queue: today's reports, what was decided, what waits for a person, and every change request.
import { Ledger } from '../src/agents/supervisor/ledger.js';
import { ChangeStore } from '../src/agents/fix/changes.js';
import { listPaused } from '../src/runtime/paused.js';
import { loadReports } from '../src/runtime/reports.js';
import { paths } from './lib.js';

const inbox = loadReports(paths);
const ledger = new Ledger(paths.runs);
let open = 0;
console.log('Report    Reason       Decision      Detail');
for (const r of inbox) {
  const e = ledger.get(r.id);
  if (!e) open++;
  const d = e?.decision;
  const detail = !d ? 'waiting for triage' : d.outcome === 'APPROVED' ? `${d.defect} · by ${d.decidedBy}` : d.outcome === 'NEEDS_STAFF' ? `${d.defect} · ${d.risk}` : `${d.reason}${d.duplicateOf ? ` of ${d.duplicateOf}` : ''}`;
  console.log(`${r.id}  ${r.reason.padEnd(12)} ${(d?.outcome ?? '—').padEnd(13)} ${detail}`);
}
console.log(`\n${inbox.length} reports · ${open} not triaged yet`);
const paused = listPaused(paths.runs);
console.log(`\nWaiting for a person (${paused.length}):`);
for (const p of paused) console.log(`  ${p.key.padEnd(9)} ${p.summary}`);
const crs = new ChangeStore(paths.runs).all();
console.log(`\nChange requests (${crs.length}):`);
for (const c of crs) console.log(`  ${c.id}  ${c.status.padEnd(9)} ${c.defect.padEnd(20)} ${c.files.length} files +${c.added} −${c.removed} · checks ${c.checks.filter((x) => x.ok).length}/${c.checks.length}`);
