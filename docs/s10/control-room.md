# The control room (instructor demo)

One page over the same agents and the same `.runs/` state as the terminal commands. It decides nothing itself.

Start it with `npm run control-room`, **instead of** `npm run agents`, then open http://localhost:4300.

| Step | Do this | Check that you see | Say |
| --- | --- | --- | --- |
| 1 | Ask: When is the March pension paid? | "except March … first working day of April" | Last session's app. This answer is out of date. |
| 2 | Choose **It's wrong**, then **Send report** | `rev-0021` at the top of the queue | The resident is done. Who checks it? |
| 3 | **Triage** on `rev-0021` | Approved by policy, fix is CR-0001; a trace with 3 agents | The supervisor decided, then handed it over by A2A. |
| 4 | **Approve** with no name | "Type your name first" | Every decision needs a person behind it. |
| 5 | Open **See the checks and the change**, type a name, **Approve** | CR-0001 Applied; "Same task … resumed" | It was paused, not finished. |
| 6 | **Ask** the same question again | "including March", and Circular 29/2026 as a source | One report, one corrected answer. |
| 7 | **Start over**, then **Triage all** | 1 approved · 2 need a person · 17 rejected | Seventeen handled, each with a reason. |
| 8 | Approve `rev-0002`, then open its **Trace** | "A person took … s to decide" | The slowest step is the human one, on purpose. |

**Start over** clears `.runs/` and restores the data files that approved changes replaced (`git restore`).
If the page fails, the terminal commands carry on from the same state while `npm run control-room` is running.
