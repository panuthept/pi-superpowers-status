import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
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

/**
 * Check if an SDD workspace exists in the given repo root.
 */
export async function sddWorkspacePath(pi: ExtensionAPI, repoRoot: string): Promise<string | null> {
	const check = await pi.exec("test", ["-f", `${repoRoot}/.superpowers/sdd/progress.md`], { timeout: 3000 });
	return check.code === 0 ? `${repoRoot}/.superpowers/sdd` : null;
}

export function renderSddProgress(theme: Theme, sdd: SddProgress | null): string | null {
	if (!sdd || sdd.total === 0) return null;
	const bar = sdd.completed === sdd.total
		? theme.fg("success", `✓ ${sdd.completed}/${sdd.total}`)
		: theme.fg("accent", `${sdd.completed}/${sdd.total}`);
	const nums = sdd.completedTaskNums.join(", ");
	return theme.fg("muted", "SDD: ") + bar + theme.fg("muted", ` tasks (${nums})`);
}
