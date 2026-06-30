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
