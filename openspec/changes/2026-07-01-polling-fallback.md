# Polling Fallback for Status Widget Staleness

**Date:** 2026-07-01
**Status:** Spec

## Problem

The pi-superpowers-status widget refreshes solely through pi event handlers
(`turn_end`, `agent_end`, `tool_result`). This event-driven approach has
several gaps that cause the widget to go stale:

1. `projectAvailable` is checked once on first refresh and never retried if it
   fails — the widget stays dead forever.
2. The `tool_result` handler only watches paths matching
   `openspec/plans/*.md` and `openspec/changes/*/design.md` — the SDD
   progress file (`.superpowers/sdd/progress.md`) is invisible to it.
3. The bash command matcher is narrow (`includes("openspec/plans")` or
   `includes("openspec/changes")`) and can miss real commands.
4. External edits (git branch switches, editor changes outside pi) have no
   trigger.

The upstream `pi-openspec-status` had a 30-second `setInterval` fallback that
caught all of these. It was removed during the fork on the assumption that
events alone would suffice — but experience shows gaps remain.

## Solution

Add a 30-second polling interval as a safety net. A single change that covers
all known staleness scenarios and any we haven't found yet.

### Changes to `extension/index.ts`

1. **New state variable:** `let refreshInterval: ReturnType<typeof setInterval> | null = null;`

2. **In `session_start`:** After the initial `await refresh(ctx, gen)`, start
   a `setInterval` at 30,000ms. The callback:
   - Bails if `isShutdown`
   - Resets `projectChecked = false` only when `projectAvailable` is `false`
     (so `checkCliAvailable` retries on next tick)
   - Calls `refresh(ctx, gen)`

   Clear any existing interval first to prevent accumulation across sessions.

3. **In `session_shutdown`:** Clear the interval via `clearInterval()`.

### What it catches

| Scenario | Without polling | With polling |
|----------|----------------|--------------|
| `projectAvailable` stuck at `false` | Never recovers | Retried every 30s |
| SDD progress file changes | Missed (not in watch paths) | Caught within 30s |
| Narrow tool_result matching | Missed commands | Caught within 30s |
| External edits / git switches | No trigger | Caught within 30s |
| Event handler bugs | Permanent stale | Recovered within 30s |

### Trade-off

~10 `pi.exec()` calls per minute on a typical project (5 plan files × 2
calls each for `cat` + `stat`). Trivially cheap for modern hardware.

## Open Questions

None — this is a straightforward bolt-on.

## Future Considerations

If polling ever becomes a concern (battery, CPU on constrained devices),
replace with `fs.watch` on `openspec/` and `.superpowers/sdd/`. Not needed
now.
