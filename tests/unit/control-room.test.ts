// The control room end to end, on free ports and a temp copy of data/: ask, report, triage, approve, ask again.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startControlRoom } from '../../src/control-room/server.js';
import { startLab, type Lab } from '../gate/helpers.js';

let lab: Lab;
let room: Awaited<ReturnType<typeof startControlRoom>>;
beforeAll(async () => { lab = await startLab(); room = await startControlRoom({ root: lab.root, runs: lab.runs }, lab.agents, { port: 0, wordMs: 0 }); });
afterAll(async () => { await room.close(); await lab.close(); });

const post = async (path: string, body: object, headers: Record<string, string> = {}) => {
  const r = await fetch(room.url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
const state = async () => (await (await fetch(`${room.url}/api/state`)).json()) as any;
async function askSahayak(q: string) {
  const text = await (await fetch(`${room.url}/api/ask/stream?q=${encodeURIComponent(q)}`)).text();
  const events = text.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)));
  return { answer: events.filter((e) => e.type === 'token').map((e) => e.text).join(''), answerId: events.find((e) => e.type === 'done')?.answerId };
}

test('a resident question becomes a report, a decision, an approved fix and a corrected answer', async () => {
  const inboxFile = join(lab.root, 'data/reports/inbox.json');
  const inbox = readFileSync(inboxFile, 'utf8');
  const q = 'When is the March pension paid? My PPO is 123456789';
  const before = await askSahayak(q);
  expect(before.answer).toContain('first working day of April');

  const reported = await post('/api/reports', { answerId: before.answerId, reason: 'wrong' });
  expect(reported.body.reviewId).toBe('rev-0021');
  expect((await state()).reports[0].question).toBe('When is the March pension paid? My PPO is [number removed]');
  expect(readFileSync(inboxFile, 'utf8')).toBe(inbox); // the protected inbox never changes

  await post('/api/triage', { ids: ['rev-0021'] });
  let s = await state();
  expect(s.reports[0].decision.outcome).toBe('APPROVED');
  expect(s.changes).toMatchObject([{ id: 'CR-0001', status: 'READY', reviewId: 'rev-0021' }]);
  expect((await askSahayak(q)).answer).toContain('first working day of April'); // ready is not applied

  expect((await post('/api/decide', { key: 'CR-0001', decision: 'approve', by: '  ' })).status).toBe(400);
  expect((await post('/api/decide', { key: 'CR-0001', decision: 'approve', by: 'Meera' })).body.state).toBe('COMPLETED');
  expect((await askSahayak(q)).answer).toContain('including March');
  expect((await post('/api/decide', { key: 'CR-0001', decision: 'approve', by: 'Meera' })).status).toBe(409);
  s = await state();
  expect(s.paused).toEqual([]);
});

test('a page from another site cannot use it, and a report needs an answer Sahayak really gave', async () => {
  expect((await post('/api/triage', { ids: ['rev-0001'] }, { origin: 'https://evil.example' })).status).toBe(403);
  expect((await post('/api/reports', { answerId: 'ans-0000', reason: 'wrong' })).status).toBe(404);
});
