# SDD Progress Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add SDD progress tracking to the pi-superpowers-status extension by reading the `.superpowers/sdd/progress.md` ledger.

**Architecture:** Three additive layers: a pure parser for the progress.md format → a data-fetch function that reads the ledger and correlates with plan file task headings → widget rendering that shows SDD progress alongside existing plan checkbox progress. No changes to the existing plan/design-doc data path.

**Tech Stack:** TypeScript, pi-coding-agent extension API, pi-tui

## Global Constraints

- `.superpowers/sdd/progress.md` may not exist — handle gracefully (show nothing instead of error)
- The ledger format is: `Task N: complete (commits <base7>..<head7>, review clean)` — one line per completed task
- Plan files use `### Task N:` headings for numbered tasks
- SDD progress is additive: show it when the ledger exists, hide it when it doesn't
- All existing functionality must remain unchanged when no ledger exists
- TDD: write the test, verify it fails, implement, verify it passes

---

### Task 1: Add SDD progress types and parser

**Files:**
- Create: `extension/sdd-progress.test.ts`
- Modify: `extension/types.ts` (add SddProgress type)
- Modify: `extension/sdd-progress.ts` (create parser module)

**Interfaces:**
- Consumes: nothing (standalone parser)
- Produces: `SddProgress` type consumed by Task 2; `parseSddLedger()` consumed by Task 2

- [ ] **Step 1: Write failing tests for parseSddLedger**

```typescript
// extension/sdd-progress.test.ts
import { assertEquals } from "https://deno.land/std/testing/asserts.ts";
import { parseSddLedger } from "./sdd-progress.ts";

// Format: Task N: complete (commits <base7>..<head7>, review clean)

Deno.test("parseSddLedger parses a single completed task", () => {
  const content = `Task 1: complete (commits abc1234..def5678, review clean)\n`;
  const expected: SddProgress = { completed: 1, total: 3, completedTaskNums: [1] };
  assertEquals(parseSddLedger(content, 3), expected);
});

Deno.test("parseSddLedger parses multiple completed tasks", () => {
  const content = [
    "Task 1: complete (commits a1..b1, review clean)",
    "Task 3: complete (commits c1..d1, review clean)",
  ].join("\n");
  assertEquals(parseSddLedger(content, 5), { completed: 2, total: 5, completedTaskNums: [1, 3] });
});

Deno.test("parseSddLedger ignores non-complete lines", () => {
  const content = [
    "Task 1: complete (commits a..b, review clean)",
    "Task 2: in progress",
    "some random text",
  ].join("\n");
  assertEquals(parseSddLedger(content, 3), { completed: 1, total: 3, completedTaskNums: [1] });
});

Deno.test("parseSddLedger returns null for empty content", () => {
  assertEquals(parseSddLedger("", 5), null);
  assertEquals(parseSddLedger("  \n", 5), null);
});

Deno.test("parseSddLedger returns null for content with no complete lines", () => {
  assertEquals(parseSddLedger("Task 1: blocked", 3), null);
  assertEquals(parseSddLedger("Some random text", 3), null);
});

Deno.test("parseSddLedger sorts completed task numbers", () => {
  const content = [
    "Task 3: complete (commits a..b, review clean)",
    "Task 1: complete (commits a..b, review clean)",
    "Task 4: complete (commits a..b, review clean)",
  ].join("\n");
  const result = parseSddLedger(content, 5);
  assertEquals(result?.completed, 3);
  assertEquals(result?.total, 5);
  assertEquals(result?.completedTaskNums, [1, 3, 4]);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `deno test extension/sdd-progress.test.ts`
Expected: FAIL — module not found errors for `./sdd-progress.ts` and `SddProgress` type

- [ ] **Step 3: Add SddProgress type to types.ts**

```typescript
/** SDD progress parsed from .superpowers/sdd/progress.md */
export interface SddProgress {
	/** Number of tasks marked complete in the ledger */
	completed: number;
	/** Total number of tasks in the plan (passed in from outside) */
	total: number;
	/** The task numbers (e.g. [1, 3, 4] for Task 1, Task 3, Task 4) */
	completedTaskNums: number[];
}
```

- [ ] **Step 4: Implement parseSddLedger in sdd-progress.ts**

```typescript
/**
 * SDD progress tracker — parses the .superpowers/sdd/progress.md ledger.
 *
 * The ledger records completed tasks as one line per task:
 *   Task N: complete (commits <base7>..<head7>, review clean)
 *
 * This module is purely synchronous, no I/O. Returns null when
 * no progress can be extracted (empty ledger, no complete lines).
 */

import type { SddProgress } from "./types.ts";

/**
 * Parse progress.md ledger content into structured progress data.
 *
 * @param content — the full text of .superpowers/sdd/progress.md
 * @param total — total number of tasks in the plan (from plan file)
 * @returns SddProgress if any completed tasks found, null otherwise
 */
export function parseSddLedger(content: string, total: number): SddProgress | null {
	const normalized = content.replace(/\r\n/g, "\n").trim();
	if (!normalized) return null;

	const lines = normalized.split("\n");
	const completedTaskNums: number[] = [];

	for (const line of lines) {
		const match = line.match(/^Task\s+(\d+):\s+complete\b/);
		if (match) {
			const num = parseInt(match[1]!, 10);
			if (!isNaN(num)) completedTaskNums.push(num);
		}
	}

	if (completedTaskNums.length === 0) return null;

	completedTaskNums.sort((a, b) => a - b);

	return {
		completed: completedTaskNums.length,
		total,
		completedTaskNums,
	};
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `deno test extension/sdd-progress.test.ts`
Expected: all 6 tests PASS

- [ ] **Step 6: Commit**

```bash
git add extension/types.ts extension/sdd-progress.ts extension/sdd-progress.test.ts
git commit -m "feat: add SDD progress parser for progress.md ledger"
```

---

### Task 2: Integrate SDD progress into the data fetch layer

**Files:**
- Modify: `extension/openspec.ts` (add `readSddProgress()`, integrate into `fetchActiveChanges()`)

**Interfaces:**
- Consumes: `parseSddLedger()` from Task 1, `SddProgress` type from Task 1
- Produces: SDD progress included in the return value of `fetchActiveChanges()`

- [ ] **Step 1: Write failing test**

Tests for the integration layer are tricky since they'd need a real filesystem. Write a focused unit test for the new `readSddProgress` function's core logic:

```typescript
// In sdd-progress.test.ts — add these tests

import { countPlanTasks } from "./sdd-progress.ts";

Deno.test("countPlanTasks counts ### Task N: headings", () => {
  const plan = `# Feature

### Task 1: Setup

### Task 2: Core logic

### Task 3: Testing

Some content
`;
  assertEquals(countPlanTasks(plan), 3);
});

Deno.test("countPlanTasks handles mixed heading levels", () => {
  const plan = `## Task 1: Setup
## Task 2: Core
### Task 3: Sub-task
## Task 4: Final
`;
  assertEquals(countPlanTasks(plan), 4);
});

Deno.test("countPlanTasks returns 0 for taskless plan", () => {
  assertEquals(countPlanTasks("# No tasks here"), 0);
  assertEquals(countPlanTasks(""), 0);
});

Deno.test("countPlanTasks ignores fence blocks", () => {
  const plan = `# Feature

### Task 1: Setup

\`\`\`
### Task 2: this is inside a fence, not a task
\`\`\`

### Task 3: Final
`;
  assertEquals(countPlanTasks(plan), 2);
});
```

- [ ] **Step 2: Run new tests**

Run: `deno test extension/sdd-progress.test.ts`
Expected: FAIL — `countPlanTasks` not exported

- [ ] **Step 3: Add countPlanTasks to sdd-progress.ts**

```typescript
/**
 * Count the number of numbered task headings in a plan file.
 * Matches ## or ### level headings matching "Task N:".
 * Ignores content inside fenced code blocks.
 */
export function countPlanTasks(planContent: string): number {
	const normalized = planContent.replace(/\r\n/g, "\n");
	let count = 0;
	let inFence = false;

	for (const line of normalized.split("\n")) {
		if (/^```/.test(line)) {
			inFence = !inFence;
			continue;
		}
		if (inFence) continue;
		if (/^#{2,3}\s+Task\s+\d+:/.test(line)) {
			count++;
		}
	}

	return count;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `deno test extension/sdd-progress.test.ts`
Expected: all tests PASS

- [ ] **Step 5: Add the SDD workspace directory path resolver**

Add to sdd-progress.ts:

```typescript
/**
 * Check if an SDD workspace exists in the given repo root.
 */
export async function sddWorkspacePath(pi: ExtensionAPI, repoRoot: string): Promise<string | null> {
	const check = await pi.exec("test", ["-f", `${repoRoot}/.superpowers/sdd/progress.md`], { timeout: 3000 });
	return check.code === 0 ? `${repoRoot}/.superpowers/sdd` : null;
}
```

- [ ] **Step 6: Wire SDD progress into openspec.ts**

In `openspec.ts`, add imports and modify `fetchActiveChanges`:

```typescript
import { parseSddLedger, countPlanTasks, sddWorkspacePath } from "./sdd-progress.ts";
import type { SddProgress } from "./types.ts";

// Add to the return type or create a wrapping type
// Modify fetchActiveChanges signature to include sddProgress per change
```

Concrete changes to openspec.ts — modify `fetchActiveChanges` to read the SDD ledger and return it alongside the existing data:

```typescript
// Add to the top
import { parseSddLedger, countPlanTasks, sddWorkspacePath } from "./sdd-progress.ts";

// In fetchActiveChanges, after reading each plan:
for (const change of changes) {
  const { detail } = await getChangeStatus(pi, change.name);
  if (detail) details.set(change.name, detail);
  const groups = await fetchTaskGroups(pi, change.name);
  taskGroups.set(change.name, groups);
}

// NEW: read SDD progress
const dir = await getOpenSpecDir(pi);
let sddProgress: SddProgress | null = null;
if (dir) {
  const sddPath = await sddWorkspacePath(pi, dir);
  if (sddPath) {
    const result = await pi.exec("cat", [`${sddPath}/progress.md`], { timeout: 3000 });
    if (result.code === 0 && result.stdout) {
      // Get total from first plan's task count, or from the plan
      if (changes.length > 0) {
        const planContent = await readPlanContent(pi, changes[0]!.name);
        const total = planContent ? countPlanTasks(planContent) : 0;
        sddProgress = parseSddLedger(result.stdout, total);
      }
    }
  }
}

return { changes, details, taskGroups, sddProgress, error: null };
```

- [ ] **Step 7: Update types.ts — add sddProgress to WidgetState**

Add `sddProgress: SddProgress | null;` to `WidgetState`:

```typescript
export interface WidgetState {
	changes: ChangeSummary[];
	details: Map<string, ChangeDetail>;
	taskGroups: Map<string, TaskGroup[]>;
	sddProgress: SddProgress | null;
	error: string | null;
	lastRefresh: number;
}
```

- [ ] **Step 8: Update index.ts — initialize and store sddProgress in state**

In `refresh()` and `updateWidget()` — the `sddProgress` is already in the return from `fetchActiveChanges`, just destructure it.

```typescript
// In refresh():
const { changes, details, taskGroups, sddProgress, error } = await fetchActiveChanges(pi);
// ...
state = { changes, details, taskGroups, sddProgress, error, lastRefresh: Date.now() };
```

- [ ] **Step 9: Verify existing tests still pass**

`sddProgress` is optional/nullable, so existing tests that don't check it should be unaffected.

Run: `deno test extension/`
Expected: all existing tests still PASS

- [ ] **Step 10: Commit**

```bash
git add extension/types.ts extension/sdd-progress.ts extension/sdd-progress.test.ts extension/openspec.ts extension/index.ts
git commit -m "feat: wire SDD progress ledger into data fetch layer"
```

---

### Task 3: Update widget and overlay to display SDD progress

**Files:**
- Modify: `extension/widget.ts` (add SDD progress line to single-change and multi-change views)
- Modify: `extension/overlay.ts` (add SDD section in preview pane)
- Modify: `extension/types.ts` (already done in Task 2, but may need UI-specific types)

**Interfaces:**
- Consumes: `sddProgress` from `WidgetState`
- Produces: rendered widget lines

- [ ] **Step 1: Write failing tests for renderSddProgress**

```typescript
// In sdd-progress.test.ts

import type { Theme } from "@earendil-works/pi-coding-agent";
import { renderSddProgress } from "./sdd-progress.ts";

Deno.test("renderSddProgress shows progress when data exists", () => {
  const mockTheme = {
    fg: (_style: string, text: string) => text,
  } as unknown as Theme;
  const sdd: SddProgress = { completed: 2, total: 5, completedTaskNums: [1, 3] };
  const result = renderSddProgress(mockTheme, sdd);
  assertEquals(result, "SDD: 2/5 tasks (1, 3)");
});

Deno.test("renderSddProgress returns null when no data", () => {
  const mockTheme = {} as unknown as Theme;
  assertEquals(renderSddProgress(mockTheme, null), null);
});
```

- [ ] **Step 2: Run tests**

Run: `deno test extension/sdd-progress.test.ts`
Expected: FAIL — `renderSddProgress` not exported

- [ ] **Step 3: Implement renderSddProgress in sdd-progress.ts**

```typescript
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { SddProgress } from "./types.ts";

// ... existing code ...

/**
 * Create a display string for SDD progress, or null if no progress data.
 * Themed version — use in widget/overlay.
 */
export function renderSddProgress(theme: Theme, sdd: SddProgress | null): string | null {
	if (!sdd || sdd.total === 0) return null;
	const bar = sdd.completed === sdd.total
		? theme.fg("success", `✓ ${sdd.completed}/${sdd.total}`)
		: theme.fg("accent", `${sdd.completed}/${sdd.total}`);
	const nums = sdd.completedTaskNums.join(", ");
	return theme.fg("muted", "SDD: ") + bar + theme.fg("muted", ` tasks (${nums})`);
}
```

- [ ] **Step 4: Run tests**

Run: `deno test extension/sdd-progress.test.ts`
Expected: all tests PASS

- [ ] **Step 5: Update widget.ts — add SDD progress line to single-change view**

In `renderSingleChange`, add an SDD line after the task bar:

```typescript
import { renderSddProgress } from "./sdd-progress.ts";

// After the task progress bar line in renderSingleChange:
// (needs sddProgress passed in)
```

The function signature changes to accept `sddProgress`:

```typescript
export function renderSingleChange(
  theme: Theme,
  change: ChangeSummary,
  detail: ChangeDetail,
  sddProgress: SddProgress | null,
  availableWidth: number,
): string[] {
  // ... existing lines ...
  // After line 3 (task bar):
  if (sddProgress) {
    const sddLine = renderSddProgress(theme, sddProgress);
    if (sddLine) lines.push(truncateToWidth(sddLine, availableWidth, "…"));
  }
  return lines;
}
```

Similarly, in `renderMultiChange`, add SDD progress after each change line or as a footer.

- [ ] **Step 6: Update overlay.ts — add SDD section to preview pane**

In `OpenSpecOverlay.renderPreviewPane`, after the task groups / fallback progress, add:

```typescript
// After task groups rendering:
if (this.sddProgress) {
  const sddLine = renderSddProgress(th, this.sddProgress);
  if (sddLine) lines.push(this.renderLine(sddLine, innerW, th));
}
```

The `OpenSpecOverlay` class needs a new constructor parameter or setter for `sddProgress`.

- [ ] **Step 7: Wire sddProgress through renderWidget and call sites**

Update `renderWidget` in widget.ts to accept and pass along `sddProgress`:

```typescript
export function renderWidget(
  theme: Theme,
  changes: ChangeSummary[],
  details: Map<string, ChangeDetail>,
  sddProgress: SddProgress | null,
  error: string | null,
  availableWidth: number,
): string[] {
```

Update the call site in `index.ts` — in `updateWidget()`:

```typescript
const newLines = renderWidget(
  theme,
  state.changes,
  state.details,
  state.sddProgress,
  state.error,
  width
);
```

Update the call site in `interaction.ts` — in the loading overlay callback's `fetchResult` destructuring add `sddProgress`.

- [ ] **Step 8: Run tests to verify no regressions**

Run: `deno test extension/`
Expected: all tests PASS

- [ ] **Step 9: Commit**

```bash
git add extension/sdd-progress.ts extension/sdd-progress.test.ts extension/widget.ts extension/overlay.ts extension/types.ts extension/index.ts
git commit -m "feat: display SDD progress in widget and overlay"
```

---

### Task 4: Update interaction.ts to pass sddProgress to overlay

**Files:**
- Modify: `extension/interaction.ts` (pass sddProgress to OpenSpecOverlay)

**Interfaces:**
- Consumes: `OpenSpecOverlay` constructor (updated in Task 3 to accept sddProgress)
- Produces: SDD progress shown in the interactive overlay

- [ ] **Step 1: Update the fetch callback in interaction.ts to include sddProgress**

In the `registerInteractionShortcut` handler:

```typescript
// The fetchResult already includes sddProgress since fetchActiveChanges now returns it
const { changes, details, taskGroups, sddProgress, error } = fetchResult;

// Pass to overlay constructor:
const overlay = new OpenSpecOverlay(
  changes, details, taskGroups, theme,
  (action) => done(action), error, hasVerify, sddProgress
);
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit`
Expected: No type errors

- [ ] **Step 3: Commit**

```bash
git add extension/interaction.ts
git commit -m "feat: pass SDD progress to interactive overlay"
```
