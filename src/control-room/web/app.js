// The page: shows what is in .runs/ and sends clicks to the server. All text goes in as text, never as HTML.
const $ = (id) => document.getElementById(id);
const REASONS = { wrong: "It's wrong", out_of_date: "It's out of date", unclear: "It's hard to understand", other: 'Something else' };
const OUTCOME = { APPROVED: 'Approved', NEEDS_STAFF: 'Needs a person', REJECTED: 'Rejected' };
const STATUS = { READY: 'Ready', APPLIED: 'Applied', DISCARDED: 'Discarded', BLOCKED: 'Blocked by guardrails' };
const WHY = { not_an_error: 'the answer is right', unknown_answer: 'not an approved answer', invalid: 'not a valid report' };

let state = null;
let shown = ''; // what is on screen, so a poll that changes nothing redraws nothing
let selected = null; // the report whose trace is open
let busy = null; // which button is working
const openDiffs = new Set();

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'onclick' || k === 'onsubmit' || k === 'ontoggle') el[k] = v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

function say(text, bad = false) {
  $('notice').textContent = text;
  $('notice').className = bad ? 'notice bad' : 'notice';
}

async function call(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const json = await res.json();
  if (!res.ok) throw new Error(json.message);
  return json;
}

// Run one action with its button disabled, then show the new state.
async function act(key, work) {
  if (busy) return;
  busy = key;
  draw(true);
  try { await work(); } catch (err) { say(err instanceof TypeError ? 'The control room is not answering. Is npm run control-room still running?' : err.message, true); }
  busy = null;
  await refresh(true);
}

async function refresh(force = false) {
  try {
    state = await call('/api/state');
    $('agents').classList.remove('down');
  } catch {
    $('agents').classList.add('down');
    say('The control room is not answering. Is npm run control-room still running?', true);
    return;
  }
  await draw(force);
}

async function draw(force) {
  if (!state) return;
  const next = JSON.stringify(state);
  if (!force && next === shown) return;
  shown = next;
  const focused = document.activeElement?.dataset?.key;
  $('agents').replaceChildren(...state.agents.map((a) => h('li', { title: `${a.url} · skill ${a.skill}` }, a.name.replace('Sahayak ', ''))));
  drawQueue();
  drawPeople();
  await drawTrace();
  if (focused) document.querySelector(`[data-key="${focused}"]`)?.focus({ preventScroll: true });
}

// --- Resident -------------------------------------------------------------------------------------------------
let stream = null;
$('ask').onsubmit = (e) => {
  e.preventDefault();
  const q = $('question').value.trim();
  if (!q) return;
  stream?.close();
  const text = h('p', { 'aria-busy': 'true' });
  const after = h('div');
  $('answer').replaceChildren(h('div', { class: 'card' }, text, after));
  const es = stream = new EventSource(`/api/ask/stream?q=${encodeURIComponent(q)}`);
  es.onmessage = (m) => {
    const ev = JSON.parse(m.data);
    if (ev.type === 'token') text.textContent += ev.text;
    if (ev.type === 'sources') {
      after.append(h('h3', {}, 'Sources'), h('ul', {}, ev.sources.map((s) => h('li', {}, s.title, h('span', { class: 'hint' }, ` · updated ${s.updated}`)))));
    }
    if (ev.type === 'error') { text.textContent = ev.message; es.close(); }
    if (ev.type === 'done') { es.close(); text.removeAttribute('aria-busy'); after.parentElement.append(reportForm(ev.answerId)); }
  };
  es.onerror = () => { es.close(); say('The answer was cut off. Please ask again.', true); };
};

function reportForm(answerId) {
  const error = h('p', { class: 'error', role: 'alert' });
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const reason = new FormData(form).get('reason');
      if (!reason) { error.textContent = 'Choose what is wrong with the answer.'; return; }
      try {
        const { reviewId } = await call('/api/reports', { answerId, reason });
        form.replaceWith(h('p', { role: 'status' }, `Thank you. Your report is ${reviewId}. It is now in the supervisor's queue.`));
        await refresh(true);
      } catch (err) { error.textContent = err.message; }
    },
  },
  h('fieldset', {}, h('legend', {}, 'Report a problem with this answer'),
    Object.entries(REASONS).map(([value, label]) => h('label', {}, h('input', { type: 'radio', name: 'reason', value }), ` ${label}`))),
  error, h('button', { type: 'submit' }, 'Send report'));
  return form;
}

// --- Supervisor -----------------------------------------------------------------------------------------------
function explain(d, handoff) {
  if (d.outcome === 'REJECTED') return d.reason === 'duplicate' ? `duplicate of ${d.duplicateOf}` : d.decidedBy === 'policy' ? WHY[d.reason] : `by ${d.decidedBy}`;
  if (d.outcome === 'NEEDS_STAFF') return d.rationale.split('Held for staff: ')[1] ?? d.rationale;
  const fix = handoff?.[0];
  return `by ${d.decidedBy}${fix ? `, ${fix.changeRequest ? `fix is ${fix.changeRequest}` : `fix builder: ${fix.state}`}` : ''}`;
}

function drawQueue() {
  const open = state.reports.filter((r) => !r.decision);
  const count = (o) => state.reports.filter((r) => r.decision?.outcome === o).length;
  $('tally').textContent = `${state.reports.length} reports · ${open.length} to triage · ${count('APPROVED')} approved · ${count('NEEDS_STAFF')} need a person · ${count('REJECTED')} rejected`;
  $('triage-all').disabled = Boolean(busy) || open.length === 0;
  $('triage-all').textContent = busy === 'all' ? 'Triaging…' : 'Triage all';
  $('queue').replaceChildren(...state.reports.map((r) => {
    const d = r.decision;
    return h('li', { class: r.mine ? 'mine' : null },
      h('div', {},
        h('span', { class: 'id' }, r.id), ' ', r.question,
        h('p', { class: 'say' }, d ? [h('span', { class: `chip ${d.outcome}` }, OUTCOME[d.outcome]), ` ${explain(d, r.handoff)}`] : `Reported: ${REASONS[r.reason].toLowerCase()}`)),
      d ? h('button', { type: 'button', class: 'quiet', 'data-key': r.id, 'aria-label': `Show trace of ${r.id}`, onclick: () => { selected = r.id; void draw(true); $('h-queue').scrollIntoView({ block: 'nearest' }); } }, 'Trace')
        : h('button', { type: 'button', class: r.mine ? null : 'quiet', 'data-key': r.id, 'aria-label': `Triage ${r.id}`, disabled: Boolean(busy), onclick: () => triage(r.id, [r.id]) }, busy === r.id ? 'Triaging…' : 'Triage'));
  }));
}

const triage = (key, ids) => act(key, async () => {
  const { results } = await call('/api/triage', { ids });
  if (ids.length === 1) { selected = ids[0]; const r = results[0]; say(`${r.id}: ${r.text.replace(/ ?Run: npm run .*$/, '')}`, r.state === 'FAILED'); }
  else say(`The supervisor went through ${results.length} reports.`);
});
$('triage-all').onclick = () => triage('all', state.reports.filter((r) => !r.decision).map((r) => r.id).sort());

async function drawTrace() {
  const id = selected;
  if (!id) { $('trace').replaceChildren(); return; }
  const events = await call(`/api/trace/${id}`).catch(() => []);
  if (selected !== id) return;
  if (!events.length) { selected = null; $('trace').replaceChildren(); return; }
  const t0 = Date.parse(events[0].at);
  const names = Object.fromEntries(state.agents.map((a) => [a.id, a.name.replace('Sahayak ', '')]));
  const rows = [];
  events.forEach((e, i) => {
    const prev = events[i - 1];
    const gap = prev ? Date.parse(e.at) - Date.parse(prev.at) : 0;
    // A resumed task is the same task: the gap before it is how long a person took.
    if (e.event === 'resume') rows.push(h('li', { class: 'wait' }, `A person took ${(gap / 1000).toFixed(1)} s to decide`));
    const flag = e.state === 'PASS' || e.state === 'FAIL';
    rows.push(h('li', { class: prev && prev.agent !== e.agent ? 'new-agent' : null },
      h('span', { class: 'ms' }, `+${Date.parse(e.at) - t0} ms`), h('strong', {}, names[e.agent] ?? e.agent),
      h('span', {}, `${e.event} `, flag ? h('span', { class: `chip ${e.state}` }, e.state === 'PASS' ? 'Pass' : 'Fail') : (e.state ?? ''), ` ${e.detail ?? ''}`)));
  });
  $('trace').replaceChildren(h('div', { class: 'card trace' },
    h('div', { class: 'head' }, h('h3', {}, `Trace of ${id}: ${events.length} events, ${new Set(events.map((e) => e.agent)).size} agents`),
      h('button', { type: 'button', class: 'quiet', onclick: () => { selected = null; void draw(true); } }, 'Close')),
    h('ol', { tabindex: '0', 'aria-label': 'Trace events' }, rows)));
}

// --- Person ---------------------------------------------------------------------------------------------------
const decide = (key, decision) => {
  const by = $('by').value.trim();
  $('by-error').textContent = by ? '' : 'Type your name first. Every decision needs a person behind it.';
  if (!by) { $('by').focus(); return; }
  void act(key, async () => {
    const out = await call('/api/decide', { key, decision, by });
    say(`Same task ${out.task} resumed. ${out.text}`, out.state === 'FAILED');
  });
};
$('by').oninput = () => { $('by-error').textContent = ''; };

const buttons = (key) => h('div', { class: 'row' },
  h('button', { type: 'button', 'data-key': `approve-${key}`, disabled: Boolean(busy), 'aria-label': `Approve ${key}`, onclick: () => decide(key, 'approve') }, busy === key ? 'Working…' : 'Approve'),
  h('button', { type: 'button', class: 'quiet', 'data-key': `reject-${key}`, disabled: Boolean(busy), 'aria-label': `Reject ${key}`, onclick: () => decide(key, 'reject') }, 'Reject'));

function changeCard(c, waiting) {
  const passed = c.checks.filter((x) => x.ok).length;
  const lines = c.patch.split('\n').map((l) => h('span', { class: /^\+(?!\+\+)/.test(l) ? 'add' : /^-(?!--)/.test(l) ? 'del' : 'ctx' }, l || ' '));
  return h('div', { class: 'card' },
    h('div', { class: 'row' }, h('h3', { class: 'id' }, c.id), h('span', { class: `chip ${c.status}` }, STATUS[c.status]), h('span', { class: 'hint' }, `from ${c.reviewId}`)),
    h('p', {}, `Fix for ${c.defect}: ${c.files.length} files, +${c.added} −${c.removed}. ${passed}/${c.checks.length} checks passed${c.rebased ? ', after a rebuild on the latest files' : ''}.`),
    h('details', { open: openDiffs.has(c.id), ontoggle: (e) => { if (e.target.open) openDiffs.add(c.id); else openDiffs.delete(c.id); } },
      h('summary', { 'data-key': `diff-${c.id}` }, 'See the checks and the change'),
      h('ul', {}, c.checks.map((x) => h('li', {}, h('span', { class: `chip ${x.ok ? 'PASS' : 'FAIL'}` }, x.ok ? 'Pass' : 'Fail'), ` ${x.id}: ${x.detail}`))),
      h('pre', { tabindex: '0', 'aria-label': `Change in ${c.id}` }, lines)),
    waiting ? buttons(c.id) : null);
}

function drawPeople() {
  const waiting = new Set(state.paused.map((p) => p.key));
  const reports = state.reports.filter((r) => waiting.has(r.id)).sort((a, b) => a.id.localeCompare(b.id));
  const now = state.changes.filter((c) => waiting.has(c.id));
  const done = state.changes.filter((c) => !waiting.has(c.id));
  $('people').replaceChildren(
    ...(waiting.size ? [] : [h('p', { class: 'hint' }, 'Nothing is waiting. Held reports and finished fixes appear here.')]),
    ...reports.map((r) => h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { class: 'id' }, r.id), h('span', { class: 'chip NEEDS_STAFF' }, 'Is this report right?')),
      h('p', {}, r.question), h('p', { class: 'hint' }, r.decision?.rationale ?? ''), buttons(r.id))),
    ...now.map((c) => changeCard(c, true)),
    ...(done.length ? [h('h2', { style: 'margin-top:1.5rem' }, 'Finished')] : []),
    ...done.map((c) => changeCard(c, false)));
}

// --- Start over -----------------------------------------------------------------------------------------------
function drawReset(asking = false) {
  $('reset').replaceChildren(...(asking
    ? [h('span', {}, 'Forget every decision and undo applied fixes?'),
      h('button', { type: 'button', onclick: () => { drawReset(); void act('reset', async () => {
        await call('/api/reset', {});
        selected = null; openDiffs.clear(); stream?.close();
        $('answer').replaceChildren(); $('question').value = '';
        say('Back to the start: 20 reports, nothing decided.');
      }); } }, 'Yes, start over'),
      h('button', { type: 'button', class: 'quiet', onclick: () => drawReset() }, 'Cancel')]
    : [h('button', { type: 'button', class: 'quiet', onclick: () => drawReset(true) }, 'Start over')]));
  if (asking) $('reset').querySelector('button').focus();
}

drawReset();
await refresh(true);
setInterval(() => { if (!busy) void refresh(); }, 1500); // picks up terminal commands too
