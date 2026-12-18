// npm run control-room: starts every agent AND the page on http://localhost:4300. Use it instead of npm run agents.
import { connect } from 'node:net';
import { startAgents } from '../factory/create.js';
import { loadSpecs } from '../factory/spec.js';
import { labPaths } from '../runtime/paths.js';
import { startControlRoom } from './server.js';

const PORT = 4300;
const paths = labPaths();
const specs = loadSpecs(paths.root);

const busy = (port: number) => new Promise<boolean>((ok) => {
  const s = connect(port, 'localhost', () => { s.destroy(); ok(true); });
  s.on('error', () => ok(false));
});
for (const port of [PORT, ...specs.map((s) => s.port)]) {
  if (await busy(port)) {
    console.log(`✗ Port ${port} is already in use. Press Ctrl+C in the terminal running npm run agents (or the control room), then try again.`);
    process.exit(1);
  }
}

const agents = await startAgents(specs);
for (const a of agents.values()) console.log(`  ✓ ${a.spec.name.padEnd(28)} ${a.url}`);
const room = await startControlRoom(paths, agents, { port: PORT });
console.log(`\nControl room: ${room.url}\nThe terminal commands (npm run queue, triage, approve, trace) work alongside it. Ctrl+C to stop.`);
process.on('SIGINT', () => process.exit(0));
