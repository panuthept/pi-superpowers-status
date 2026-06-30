import { assertEquals } from "https://deno.land/std/testing/asserts.ts";
import { parseSddLedger, countPlanTasks, renderSddProgress } from "./sdd-progress.ts";
import type { SddProgress } from "./types.ts";
import type { Theme } from "@earendil-works/pi-coding-agent";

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
