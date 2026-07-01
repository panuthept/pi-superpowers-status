# Polling Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a 30-second polling interval as a safety net so the status widget recovers from all staleness scenarios without requiring a pi reload.

**Architecture:** One variable + two event handler additions to `extension/index.ts`. The interval re-checks project availability on failure and calls the existing refresh function. Cleared on shutdown.

**Tech Stack:** TypeScript, pi Extension API

## Global Constraints

- No new dependencies.
- The interval must be cleared on `session_shutdown` to prevent leaks.
- Only one interval active at a time (clear before creating).

---

### Task 1: Add polling interval to index.ts

**Files:**
- Modify: `extension/index.ts`

**Interfaces:**
- Consumes: existing `refresh()`, `projectAvailable`, `projectChecked`, `isShutdown`, `ctx`, `gen` from `session_start`
- Produces: none (self-contained change)

- [ ] **Step 1: Add refreshInterval state variable**

Add after the existing state declarations (~line 30):

```typescript
let refreshInterval: ReturnType<typeof setInterval> | null = null;
```

- [ ] **Step 2: Start interval in session_start**

After `await refresh(ctx, gen);` inside the `session_start` handler (~line 170), add:

```typescript
// ponytail: 30s polling fallback — catches all staleness gaps that
// events miss. Replace with fs.watch if polling is ever a problem.
if (refreshInterval) clearInterval(refreshInterval);
refreshInterval = setInterval(() => {
if (isShutdown) return;
if (!projectAvailable) projectChecked = false;
refresh(ctx, gen).catch((err) => {
console.error("Status widget refresh error:", err);
});
}, 30_000);
```

- [ ] **Step 3: Clear interval in session_shutdown**

In the `session_shutdown` handler (~line 178), before `debouncedRefresh.cancel();`, add:

```typescript
if (refreshInterval) { clearInterval(refreshInterval); refreshInterval = null; }
```

- [ ] **Step 4: Verify the change compiles and review**

```bash
cd /Users/panuthep/.pi/agent/extensions/pi-superpowers-status
deno check extension/index.ts
```

Expected: No type errors.

```bash
# Visual review — check the three insertion points in context
grep -n 'refreshInterval\|refresh(ctx, gen)\|clearInterval' extension/index.ts
```

- [ ] **Step 5: Commit**

```bash
git add extension/index.ts
git commit -m "fix: add 30s polling fallback for widget staleness"
```
