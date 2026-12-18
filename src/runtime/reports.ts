// Every report the supervisor can be sent: the day's inbox (protected data) plus the ones made in the control room.
// Control-room reports live in .runs/reported.json, so npm run reset forgets them and the inbox never changes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ReviewItem, type ReportReason } from '../shared/contract.js';
import { readJson, writeJson, type LabPaths } from './paths.js';

const file = (runs: string) => join(runs, 'reported.json');

export const loadInbox = (root: string) =>
  ReviewItem.array().parse(JSON.parse(readFileSync(join(root, 'data/reports/inbox.json'), 'utf8')));
export const loadReported = (runs: string) => ReviewItem.array().parse(readJson(file(runs), []));
export const loadReports = (p: LabPaths) => [...loadInbox(p.root), ...loadReported(p.runs)];

export interface ServedAnswer { answerId: string; question: string; text: string; sourceIds: string[] }

export function addReport(p: LabPaths, a: ServedAnswer, reason: ReportReason): ReviewItem {
  const last = Math.max(0, ...loadReports(p).map((r) => Number(r.id.slice(4))));
  const item = ReviewItem.parse({
    id: `rev-${String(last + 1).padStart(4, '0')}`, answerId: a.answerId, question: redact(a.question), answer: a.text,
    sourceIds: a.sourceIds, reason, reportedAt: new Date().toISOString(), status: 'waiting',
  });
  writeJson(file(p.runs), [...loadReported(p.runs), item]);
  return item;
}

// Same rule as Session 9: staff see the question, never the identifiers residents type into it.
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email removed]')
    .replace(/\d(?:[\s-]?\d){3,}/g, '[number removed]');
}
