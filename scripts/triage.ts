// npm run triage -- rev-0001      send one report from today's inbox to the Triage Supervisor (over A2A)
// npm run triage -- --all         send all 20, one after another, and print the tally
import { connect, send } from '../src/a2a/client.js';
import { userMessage } from '../src/a2a/parts.js';
import { loadReports } from '../src/runtime/reports.js';
import { agentUrl, paths } from './lib.js';

const inbox = loadReports(paths);
const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const all = process.argv.includes('--all');
const reports = all ? inbox : inbox.filter((r) => want.includes(r.id));
if (reports.length === 0) {
  console.log('Which report? npm run triage -- rev-0001   (or --all for the whole inbox)');
  process.exit(1);
}

let supervisor;
try {
  supervisor = await connect(agentUrl('triage-supervisor'));
} catch (err) {
  console.log(`✗ ${(err as Error).message}`);
  process.exit(1);
}
console.log(`found ${supervisor.name} · skills ${supervisor.skills.join(', ')}\n`);

const tally: Record<string, number> = {};
for (const r of reports) {
  const out = await send(supervisor, userMessage({ report: r }, { traceId: r.id }), all ? undefined : (l) => console.log(`  ${l}`));
  const d = out.artifacts.decision ?? out.data?.decision;
  const fix = out.artifacts.handoff?.delegates?.[0];
  const label = out.state === 'MESSAGE' ? 'REPLAY' : out.state;
  tally[label] = (tally[label] ?? 0) + 1;
  const why = d ? (d.outcome === 'APPROVED' ? `approved by ${d.decidedBy}` : d.reason ? `${d.reason}${d.duplicateOf ? ` of ${d.duplicateOf}` : ''}` : 'held for staff') : out.text;
  console.log(`${r.id}  ${(d?.faqId ?? '—').padEnd(7)} ${label.padEnd(15)} ${why}${fix ? `  → ${fix.agent}: ${fix.changeRequest ?? fix.state} (${fix.state})` : ''}`);
}
console.log(`\n${reports.length} report(s): ${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(' · ')}`);
