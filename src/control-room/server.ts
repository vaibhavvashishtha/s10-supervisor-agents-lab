// The control room: one page over the same agents and the same .runs/ state as the terminal commands.
// It is only an A2A client. It decides nothing: the supervisor triages, guardrails check, a named person approves.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { ask } from '../a2a/client.js';
import { ChangeStore } from '../agents/fix/changes.js';
import { Ledger } from '../agents/supervisor/ledger.js';
import type { RunningAgent } from '../factory/create.js';
import type { LabPaths } from '../runtime/paths.js';
import { getPaused, listPaused } from '../runtime/paused.js';
import { addReport, loadInbox, loadReported, loadReports, type ServedAnswer } from '../runtime/reports.js';
import { readTrace } from '../runtime/trace.js';
import { ReportReason, type ReviewItem } from '../shared/contract.js';
import { findAnswer, loadAnswers, loadSources } from '../shared/faq.js';

const NO_SOURCE = "I can't find that in State Pension Services guidance, so I won't guess. Call 1800-000-0000 (free) or visit any office.";
const ReportBody = z.object({ answerId: z.string(), reason: ReportReason });
const TriageBody = z.object({ ids: z.array(z.string()).min(1) });
const DecideBody = z.object({ key: z.string(), decision: z.enum(['approve', 'reject']), by: z.string().trim().min(1) });

class Refused extends Error { constructor(readonly status: number, message: string) { super(message); } }

export interface ControlRoomOptions { port: number; wordMs?: number }

export async function startControlRoom(paths: LabPaths, agents: Map<string, RunningAgent>, opts: ControlRoomOptions) {
  const served = new Map<string, ServedAnswer>(); // what Sahayak said: a report can only name one of these
  const url = (id: string) => agents.get(id)!.url;
  let nextAnswer = 9001;
  let chain: Promise<unknown> = Promise.resolve();
  // One change at a time: two clicks must not race on the same ledger.
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const run = chain.then(work);
    chain = run.catch(() => {});
    return run;
  };

  const app = express();
  app.use((req, res, next) => {
    // The page can approve changes, so only a page served from here may call it.
    const host = req.headers.host ?? '';
    const origin = req.headers.origin;
    if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host) || (origin && origin !== `http://${host}`)) {
      res.status(403).json({ message: 'Only the control room page can use this address.' });
      return;
    }
    if (req.method === 'POST' && !req.is('application/json')) { res.status(415).json({ message: 'Send JSON.' }); return; }
    next();
  });
  app.use(express.json());
  app.use(express.static(join(import.meta.dirname, 'web')));

  // --- The resident: ask Sahayak, then report a problem with the answer ---------------------------------------
  app.get('/api/ask/stream', async (req, res) => {
    const question = String(req.query.q ?? '').trim().slice(0, 300);
    const answer = question ? findAnswer(question, loadAnswers(paths.root)) : null;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform' });
    const write = (e: object) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    if (!answer) { write({ type: 'error', message: NO_SOURCE }); res.end(); return; }
    const sources = loadSources(paths.root).filter((s) => answer.sources.includes(s.id));
    write({ type: 'sources', sources });
    let open = true;
    res.on('close', () => { open = false; });
    for (const word of answer.answer.split(/\s+/)) {
      if (!open) return;
      write({ type: 'token', text: `${word} ` });
      await new Promise((ok) => setTimeout(ok, opts.wordMs ?? 18));
    }
    const answerId = `ans-${nextAnswer++}`;
    served.set(answerId, { answerId, question, text: answer.answer, sourceIds: answer.sources });
    write({ type: 'done', answerId });
    res.end();
  });

  app.post('/api/reports', (req, res) => {
    const body = ReportBody.parse(req.body);
    const answer = served.get(body.answerId);
    if (!answer) throw new Refused(404, 'That answer has expired. Please ask again.');
    res.status(201).json({ reviewId: addReport(paths, answer, body.reason).id });
  });

  // --- The staff side: the queue, the supervisor, the people who decide ----------------------------------------
  app.get('/api/state', (_req, res) => {
    const ledger = new Ledger(paths.runs);
    const row = (mine: boolean) => (r: ReviewItem) => {
      const e = ledger.get(r.id);
      return { id: r.id, question: r.question, reason: r.reason, mine, decision: e?.decision ?? null, handoff: e?.handoff ?? null };
    };
    res.json({
      agents: [...agents.values()].map((a) => ({ id: a.spec.id, name: a.spec.name, url: a.url, skill: a.spec.skill.id })),
      reports: [...loadReported(paths.runs).reverse().map(row(true)), ...loadInbox(paths.root).map(row(false))],
      paused: listPaused(paths.runs).map((p) => ({ key: p.key, agent: p.agent, task: p.taskId.slice(0, 8) })),
      changes: new ChangeStore(paths.runs).all().map(({ id, defect, reviewId, files, patch, added, removed, checks, status, rebased }) =>
        ({ id, defect, reviewId, files, patch, added, removed, checks, status, rebased })),
    });
  });

  app.get('/api/trace/:id', (req, res) => { res.json(readTrace(paths.runs, req.params.id)); });

  app.post('/api/triage', async (req, res) => {
    const { ids } = TriageBody.parse(req.body);
    const results = await inTurn(async () => {
      const reports = loadReports(paths);
      const out = [];
      for (const id of ids) {
        const report = reports.find((r) => r.id === id);
        if (!report) throw new Refused(404, `There is no report ${id}.`);
        const r = await ask(url('triage-supervisor'), { report }, { traceId: id });
        out.push({ id, state: r.state, text: r.text });
      }
      return out;
    });
    res.json({ results });
  });

  app.post('/api/decide', async (req, res) => {
    const parsed = DecideBody.safeParse(req.body);
    if (!parsed.success) throw new Refused(400, 'Who is deciding? Accountability needs a name.');
    const { key, decision, by } = parsed.data;
    const out = await inTurn(async () => {
      const p = getPaused(paths.runs, key);
      if (!p) throw new Refused(409, `${key} is not waiting for a person any more.`);
      const traceId = key.startsWith('rev-') ? key : new ChangeStore(paths.runs).get(key)?.reviewId;
      try {
        return { task: p.taskId.slice(0, 8), ...(await ask(url(p.agent), { decision, by }, { taskId: p.taskId, contextId: p.contextId, traceId })) };
      } catch {
        throw new Refused(409, `The agents were restarted and forgot ${key}. Press Start over, then triage it again.`);
      }
    });
    res.json({ key, state: out.state, text: out.text, task: out.task });
  });

  // Start over: forget this run, and put back only the files that approved changes replaced.
  app.post('/api/reset', async (_req, res) => {
    await inTurn(async () => {
      const files = [...new Set(new ChangeStore(paths.runs).all().filter((c) => c.status === 'APPLIED').flatMap((c) => c.files))];
      if (files.length) execFileSync('git', ['restore', '--', ...files], { cwd: paths.root, stdio: 'pipe' });
      rmSync(paths.runs, { recursive: true, force: true });
      served.clear();
    });
    res.json({ ok: true });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof Refused ? err.status : err instanceof z.ZodError ? 400 : 500;
    res.status(status).json({ message: err instanceof z.ZodError ? 'That request is not complete.' : err.message });
  });

  const server: Server = await new Promise((ok, fail) => {
    const s = app.listen(opts.port, '127.0.0.1', (err?: Error) => (err ? fail(err) : ok(s)));
  });
  const port = (server.address() as { port: number }).port;
  return { url: `http://localhost:${port}`, close: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }) };
}
