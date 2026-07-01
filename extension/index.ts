/**
 * pi-superpowers Status Widget - Pi Coding Agent Extension
 *
 * Fork of pi-openspec-status adapted for pi-superpowers.
 * Reads task data from plan files (openspec/plans/*.md) and
 * design docs (openspec/changes/<name>/design.md) instead of the openspec CLI.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { WidgetState } from "./types.ts";
import { fetchActiveChanges, checkCliAvailable } from "./openspec.ts";
import { renderWidget } from "./widget.ts";
import { registerInteractionShortcut } from "./interaction.ts";
import { debounce, arraysEqual } from "./utils.ts";

export default function (pi: ExtensionAPI) {
	// ── State ──────────────────────────────────────────────────────────
	let projectAvailable = false;
	let projectChecked = false;
	let state: WidgetState = {
		changes: [],
		details: new Map(),
		taskGroups: new Map(),
		sddProgress: null,
		error: null,
		lastRefresh: 0,
	};

	let cachedLines: string[] | null = null;
	let cachedWidth: number = 0;

	// ── Stale-ctx guards (unchanged from upstream) ────────────────────
	let sessionGeneration = 0;
	let isShutdown = false;
	let refreshInterval: ReturnType<typeof setInterval> | null = null;

	function getTerminalWidth(): number {
		return process.stdout.columns ?? 80;
	}

	async function refresh(ctx: import("@earendil-works/pi-coding-agent").ExtensionContext, gen?: number): Promise<void> {
		if (!ctx.hasUI) return;

		if (!projectChecked) {
			const result = await checkCliAvailable(pi);
			projectAvailable = result.available;
			projectChecked = true;
			if (!result.available && cachedLines === null) {
				const theme = ctx.ui.theme;
				const width = getTerminalWidth();
				const lines = [theme.fg("warning", result.reason || "No project found")];
				ctx.ui.setWidget("openspec", lines);
				cachedLines = lines;
				cachedWidth = width;
				return;
			}
		}

		if (!projectAvailable) return;

		const { changes, details, taskGroups, sddProgress, error } = await fetchActiveChanges(pi);
		if (gen !== undefined && (isShutdown || sessionGeneration !== gen)) return;

		state = { changes, details, taskGroups, sddProgress, error, lastRefresh: Date.now() };
		updateWidget(ctx);
	}

	function updateWidget(ctx: import("@earendil-works/pi-coding-agent").ExtensionContext): void {
		if (!ctx.hasUI) return;

		const theme = ctx.ui.theme;
		const width = getTerminalWidth();
		const newLines = renderWidget(theme, state.changes, state.details, state.error, width);

		if (cachedLines !== null && cachedWidth === width && arraysEqual(cachedLines, newLines)) {
			return;
		}

		cachedLines = newLines;
		cachedWidth = width;
		ctx.ui.setWidget("openspec", newLines);
	}

	const debouncedRefresh = debounce(
		(ctx: import("@earendil-works/pi-coding-agent").ExtensionContext) => {
			refresh(ctx).catch((err) => {
				console.error("Status widget refresh error:", err);
			});
		},
		500,
	);

	// ── Tool result handler: refresh on plan/design file changes ──────
	function isProjectFileChange(toolName: string, input: Record<string, unknown>): boolean {
		if (toolName === "write" || toolName === "edit") {
			const path = input.path as string | undefined;
			if (path) {
				if (/^openspec\/plans\/.*\.md$/.test(path) || /^openspec\/changes\/.*\/design\.md$/.test(path)) {
					return true;
				}
			}
		}
		// Refresh on any bash command mentioning plan files or design docs
		if (toolName === "bash") {
			const command = input.command as string | undefined;
			if (command && (command.includes("openspec/plans") || command.includes("openspec/changes"))) {
				return true;
			}
		}
		return false;
	}

	// ── Event handlers ────────────────────────────────────────────────

	pi.on("session_start", async (_event, ctx) => {
		if (!ctx.hasUI) return;

		isShutdown = false;
		const gen = ++sessionGeneration;

		// Initial quick render
		const theme = ctx.ui.theme;
		const width = getTerminalWidth();
		const initLines = [theme.fg("muted", "Status: checking...")];
		ctx.ui.setWidget("openspec", initLines);
		cachedLines = initLines;
		cachedWidth = width;

		await refresh(ctx, gen);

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
	});

	pi.on("session_shutdown", async (_event, _ctx) => {
		if (refreshInterval) { clearInterval(refreshInterval); refreshInterval = null; }
		debouncedRefresh.cancel();
		isShutdown = true;
	});

	pi.on("turn_end", async (_event, ctx) => {
		if (!ctx.hasUI || !projectAvailable) return;
		debouncedRefresh(ctx);
	});

	pi.on("agent_end", async (_event, ctx) => {
		if (!ctx.hasUI || !projectAvailable) return;
		debouncedRefresh(ctx);
	});

	pi.on("tool_result", async (event, ctx) => {
		if (!ctx.hasUI || !projectAvailable) return;
		if (isProjectFileChange(event.toolName, event.input as Record<string, unknown>)) {
			debouncedRefresh(ctx);
		}
	});

	// Register interaction shortcut (ctrl+alt+o)
	registerInteractionShortcut(pi);
}
