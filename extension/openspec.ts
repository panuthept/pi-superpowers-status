/**
 * Data layer for pi-superpowers status widget.
 * Reads plan files and design docs from the filesystem.
 * No openspec CLI dependency.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ChangeSummary, ChangeDetail, TaskGroup } from "./types.ts";
import { parseTaskGroups } from "./tasks-parser.ts";
import { parseSddLedger, countPlanTasks, sddWorkspacePath } from "./sdd-progress.ts";
import type { SddProgress } from "./types.ts";

export interface CliCheckResult {
	available: boolean;
	reason?: string;
}

// ── Directory resolution ──────────────────────────────────────────────

let _openSpecDir: string | null | undefined = undefined;

async function resolveOpenSpecDir(pi: ExtensionAPI): Promise<string | null> {
	try {
		const cwdResult = await pi.exec("test", ["-d", "openspec"], { timeout: 5000 });
		if (cwdResult.code === 0) return process.cwd();
	} catch { /* fall through to git root */ }

	try {
		const gitResult = await pi.exec("git", ["rev-parse", "--show-toplevel"], { timeout: 5000 });
		if (gitResult.code === 0) {
			const gitRoot = gitResult.stdout?.trim();
			if (gitRoot) {
				const check = await pi.exec("test", ["-d", `${gitRoot}/openspec`], { timeout: 3000 });
				if (check.code === 0) return gitRoot;
			}
		}
	} catch { /* not a git repo */ }

	return null;
}

export async function getOpenSpecDir(pi: ExtensionAPI): Promise<string | null> {
	if (_openSpecDir === undefined) _openSpecDir = await resolveOpenSpecDir(pi);
	return _openSpecDir;
}

export function resetOpenSpecDir(): void {
	_openSpecDir = undefined;
}

// ── Project check ─────────────────────────────────────────────────────

export async function checkCliAvailable(pi: ExtensionAPI): Promise<CliCheckResult> {
	const dir = await getOpenSpecDir(pi);
	if (!dir) return { available: false, reason: "No openspec/ directory found" };

	// Use directory listing instead of glob patterns (pi.exec doesn't expand globs)
	const plans = await pi.exec("ls", ["openspec/plans/"], { cwd: dir, timeout: 5000 });
	const changes = await pi.exec("ls", ["openspec/changes/"], { cwd: dir, timeout: 5000 });

	const hasPlans = plans.code === 0 && (plans.stdout?.trim().split("\n").filter(Boolean).some(f => f.endsWith(".md")) ?? false);
	const hasChanges = changes.code === 0 && (changes.stdout?.trim().split("\n").filter(Boolean).some(e => e !== "archive" && !e.startsWith(".")) ?? false);

	if (!hasPlans && !hasChanges) {
		return { available: false, reason: "No plans or design docs found" };
	}
	return { available: true };
}

// ── Name discovery ────────────────────────────────────────────────────

async function findUniqueNames(pi: ExtensionAPI): Promise<string[]> {
	const dir = await getOpenSpecDir(pi);
	if (!dir) return [];

	const names = new Set<string>();

	// Scan openspec/changes/ for specs — flat .md files or <name>/design.md subdirectories
	const lsResult = await pi.exec("ls", ["openspec/changes/"], { cwd: dir, timeout: 5000 });
	if (lsResult.code === 0 && lsResult.stdout) {
		const entries = lsResult.stdout.trim().split("\n").filter(Boolean);
		for (const entry of entries) {
			if (entry === "archive" || entry.startsWith(".")) continue;
			if (entry.endsWith(".md")) {
				// Flat file: openspec/changes/<name>.md
				names.add(entry.slice(0, -3));
			} else {
				// Subdirectory: openspec/changes/<name>/design.md
				const check = await pi.exec("test", ["-f", `openspec/changes/${entry}/design.md`], { cwd: dir, timeout: 3000 });
				if (check.code === 0) names.add(entry);
			}
		}
	}

	// Scan openspec/plans/*.md
	const plansResult = await pi.exec("ls", ["openspec/plans/"], { cwd: dir, timeout: 5000 });
	if (plansResult.code === 0 && plansResult.stdout) {
		const files = plansResult.stdout.trim().split("\n").filter(Boolean);
		for (const file of files) {
			if (file.endsWith(".md") && !file.startsWith(".")) {
				names.add(file.slice(0, -3));
			}
		}
	}

	return Array.from(names).sort();
}

// ── Plan file helpers ─────────────────────────────────────────────────

async function readPlanContent(pi: ExtensionAPI, name: string): Promise<string | null> {
	const dir = await getOpenSpecDir(pi);
	if (!dir) return null;
	const result = await pi.exec("cat", [`openspec/plans/${name}.md`], { cwd: dir, timeout: 5000 });
	return result.code === 0 && result.stdout ? result.stdout : null;
}

async function getPlanMtime(pi: ExtensionAPI, name: string): Promise<string> {
	const dir = await getOpenSpecDir(pi);
	if (!dir) return new Date().toISOString();
	const result = await pi.exec("stat", ["-f", "%Sm", "-t", "%Y-%m-%dT%H:%M:%S.000Z", `openspec/plans/${name}.md`], { cwd: dir, timeout: 3000 });
	if (result.code === 0 && result.stdout?.trim()) return result.stdout.trim();
	return new Date().toISOString();
}

// ── CLI-compatible exports ────────────────────────────────────────────

export async function listChanges(pi: ExtensionAPI): Promise<{ changes: ChangeSummary[]; error: string | null }> {
	const names = await findUniqueNames(pi);
	const changes: ChangeSummary[] = [];

	for (const name of names) {
		const planContent = await readPlanContent(pi, name);
		let completedTasks = 0;
		let totalTasks = 0;

		if (planContent) {
			for (const line of planContent.split("\n")) {
				if (/^- \[x\]/i.test(line)) { completedTasks++; totalTasks++; }
				else if (/^- \[ \]/.test(line)) { totalTasks++; }
			}
		}

		const hasTasks = totalTasks > 0;
		const status = !planContent || !hasTasks ? "no-tasks"
			: completedTasks === totalTasks ? "complete"
			: "in-progress";

		const lastModified = planContent ? await getPlanMtime(pi, name) : new Date().toISOString();

		changes.push({ name, completedTasks, totalTasks, lastModified, status });
	}

	return { changes, error: null };
}

export async function getChangeStatus(pi: ExtensionAPI, name: string): Promise<{ detail: ChangeDetail | null; error: string | null }> {
	const dir = await getOpenSpecDir(pi);
	if (!dir) return { detail: null, error: "No openspec directory" };

	const hasDesign = (await pi.exec("test", ["-f", `openspec/changes/${name}.md`], { cwd: dir, timeout: 3000 })).code === 0
		|| (await pi.exec("test", ["-f", `openspec/changes/${name}/design.md`], { cwd: dir, timeout: 3000 })).code === 0;
	const hasPlan = (await pi.exec("test", ["-f", `openspec/plans/${name}.md`], { cwd: dir, timeout: 3000 })).code === 0;

	// Determine completeness from plan checkboxes
	let isComplete = false;
	if (hasPlan) {
		const content = await readPlanContent(pi, name);
		if (content) {
			let total = 0, done = 0;
			for (const line of content.split("\n")) {
				if (/^- \[x\]/i.test(line)) { done++; total++; }
				else if (/^- \[ \]/.test(line)) total++;
			}
			if (total > 0 && done === total) isComplete = true;
		}
	}

	const artifacts = [
		{ id: "design", status: hasDesign ? "done" as const : "ready" as const },
		{ id: "plan", status: hasPlan ? "done" as const : "ready" as const },
	];

	return {
		detail: { changeName: name, schemaName: "plan", isComplete, applyRequires: [], artifacts },
		error: null,
	};
}

export async function fetchTaskGroups(pi: ExtensionAPI, changeName: string): Promise<TaskGroup[]> {
	const content = await readPlanContent(pi, changeName);
	if (!content) return [];
	return parseTaskGroups(content);
}

export async function fetchActiveChanges(pi: ExtensionAPI): Promise<{
	changes: ChangeSummary[];
	details: Map<string, ChangeDetail>;
	taskGroups: Map<string, TaskGroup[]>;
	sddProgress: SddProgress | null;
	error: string | null;
}> {
	const { changes, error } = await listChanges(pi);
	if (error) return { changes: [], details: new Map(), taskGroups: new Map(), sddProgress: null, error };

	const details = new Map<string, ChangeDetail>();
	const taskGroups = new Map<string, TaskGroup[]>();

	for (const change of changes) {
		const { detail } = await getChangeStatus(pi, change.name);
		if (detail) details.set(change.name, detail);
		const groups = await fetchTaskGroups(pi, change.name);
		taskGroups.set(change.name, groups);
	}

	// Read SDD progress ledger (displayed in overlay, not in per-change counter)
	const sddProgress = await readSddProgress(pi, changes);

	return { changes, details, taskGroups, sddProgress, error: null };
}

/**
 * Read SDD progress from the .superpowers/sdd/progress.md ledger.
 * Returns null if no ledger exists or no progress data found.
 */
async function readSddProgress(pi: ExtensionAPI, changes: ChangeSummary[]): Promise<SddProgress | null> {
	const dir = await getOpenSpecDir(pi);
	if (!dir) return null;

	const sddPath = await sddWorkspacePath(pi, dir);
	if (!sddPath) return null;

	const result = await pi.exec("cat", [`${sddPath}/progress.md`], { timeout: 3000 });
	if (result.code !== 0 || !result.stdout) return null;

	if (changes.length === 0) return null;

	const planContent = await readPlanContent(pi, changes[0]!.name);
	const total = planContent ? countPlanTasks(planContent) : 0;

	return parseSddLedger(result.stdout, total);
}
