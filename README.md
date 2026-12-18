# s10-supervisor-agents-lab

Session 10 lab for the AI-Native Full-Stack Engineering course: **Supervisor agents, A2A and the Agent Factory**.
It builds on Session 9's Sahayak, the State Pension Services citizen assistant (a fictional agency). Residents'
"Report a problem" reports go to a **Triage Supervisor** agent that validates each report against the approved
answers and the latest circulars, then approves it, rejects it, or holds it for staff. Approved reports go over
**A2A** to a **Fix Builder** agent that builds the citation and sample data, drafts the change in a sandbox, runs
guardrails, and waits for a person to apply it. Every agent is made from a spec by the **Agent Factory**.

- Learner guide: [LAB-S10.md](LAB-S10.md) · Case: [docs/s10/case.md](docs/s10/case.md)
- Architecture: [docs/s10/architecture.md](docs/s10/architecture.md) · Design review (deliverable): [docs/s10/design-review.md](docs/s10/design-review.md)
- Control room demo: [docs/s10/control-room.md](docs/s10/control-room.md)
- Working on this repo with Claude Code: [docs/CLAUDE-CODE-HANDOFF.md](docs/CLAUDE-CODE-HANDOFF.md)

| Command | What it does |
| --- | --- |
| `npm run agents` | Start every agent in `agents/*.agent.yaml` (supervisor :4310, fix builder :4320, notifier :4330) |
| `npm run factory -- list` / `card <id>` / `new <id> <template>` | The Agent Factory: specs, generated Agent Cards, a new spec from a template |
| `npm run control-room` | The agents plus one page to run them from: http://localhost:4300 (instead of `npm run agents`) |
| `npm run triage -- rev-0001` / `--all` | Send one report, or the day's 20, to the Triage Supervisor over A2A |
| `npm run queue` | Decisions, what waits for a person, change requests |
| `npm run approve -- <rev-…/CR-…> --by <name>` / `npm run reject -- …` | A person resumes a paused task |
| `npm run trace -- rev-0001` | One report's journey across agents |
| `npm run eval` | Regression set and stale answers |
| `npm run gate` | The checkpoint: seven checks, ends `✓ AGENT GATE PASSED` |
| `npm run reset` | Forget decisions and traces (`.runs/`); `git restore data/` undoes applied changes |
| `npm run check` / `npm run task -- T-1001` / `npm run scope` | Tests and type check / set a task card / stay inside it |

Branches: `main` = `origin/s10/demo-0-start`, `origin/s10/demo-1-triage`, `origin/s10/demo-2-handoff` (learners start
here), `origin/s10/sample-ai-draft`, `origin/s10/solution` (tag `s10-agents-solution`). In a fresh clone they exist
only under `origin/`, so type the prefix: `git switch -c mine origin/s10/solution`.

No API keys and no network by default: the judge and the drafter are scripted.
