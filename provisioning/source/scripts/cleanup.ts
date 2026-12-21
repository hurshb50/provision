#!/usr/bin/env bun

import { homedir } from "node:os";

import { readCommandArguments, wantsHelp } from "../modules/arguments.ts";
import { applyCleanupPlan, buildCleanupPlan, type CleanupPlan, cleanupPlanItems } from "../modules/cleanup.ts";
import { type Report, type Row, writeErrorReport, writeReport, writeUsage } from "../modules/terminal.ts";

const DRY_RUN_FLAG = "--dry-run";
const EXIT_FAILURE = 1;
const NO_ITEMS = "None";

const USAGE = `Usage: cleanup [--dry-run]

Remove retired tools and approved Ubuntu defaults.

Options:
  --dry-run   Show what would be removed.
  -h, --help  Show this help.`;

/**
 * Builds a cleanup report.
 *
 * @param plan - Cleanup plan.
 *
 * @returns Cleanup report.
 *
 * @example
 * const report = buildCleanupReport(plan);
 */
function buildCleanupReport(plan: CleanupPlan): Report {
    const items = cleanupPlanItems(plan);
    const hasItems = items.length > 0;
    const empty = !hasItems;

    if (empty) {
        return {
            sections: [
                {
                    rows: [
                        {
                            label: "Retired items",
                            status: "pass",
                            value: NO_ITEMS,
                        },
                    ],
                    title: "Cleanup",
                },
            ],
            title: "Cleanup",
        };
    }

    const rows = buildRows(plan);

    return {
        sections: [
            {
                rows,
                title: "Pending removals",
            },
        ],
        title: "Cleanup",
    };
}

/**
 * Builds report rows for a cleanup plan.
 *
 * @param plan - Cleanup plan.
 *
 * @returns Report rows.
 *
 * @example
 * const rows = buildRows(plan);
 */
function buildRows(plan: CleanupPlan): Array<Row> {
    const rows: Array<Row> = [];

    for (const name of plan.aptPackages) {
        rows.push({
            label: name,
            value: "Package",
        });
    }

    for (const name of plan.snaps) {
        rows.push({
            label: name,
            value: "Snap",
        });
    }

    for (const item of plan.paths) {
        rows.push({
            label: item.label,
            value: "Path",
        });
    }

    return rows;
}

/**
 * Converts an unknown thrown value to text.
 *
 * @param error - Thrown value.
 *
 * @returns Error message.
 *
 * @example
 * const message = errorMessage(new Error("failed"));
 */
function errorMessage(error: unknown): string {
    const isError = error instanceof Error;

    if (isError) {
        return error.message;
    }

    return String(error);
}

/**
 * Runs the cleanup.
 *
 * @example
 * await main();
 */
async function main(): Promise<void> {
    const commandArguments = readCommandArguments();
    const help = wantsHelp(commandArguments);

    if (help) {
        writeUsage(USAGE);

        return;
    }

    const dryRun = readDryRun(commandArguments);
    const homeDirectory = homedir();
    const plan = await buildCleanupPlan({ homeDirectory });
    const items = cleanupPlanItems(plan);
    const hasItems = items.length > 0;
    const empty = !hasItems;

    if (dryRun) {
        const report = buildCleanupReport(plan);
        writeReport(report);
    }

    const skipApply = dryRun || empty;

    if (skipApply) {
        return;
    }

    try {
        await applyCleanupPlan(plan);
    } catch (error) {
        const message = errorMessage(error);
        writeErrorReport({ message });
        process.exit(EXIT_FAILURE);
    }
}

/**
 * Reads the dry-run flag and rejects unknown arguments.
 *
 * @param commandArguments - Command-line arguments.
 *
 * @returns Whether dry-run mode is active.
 *
 * @example
 * const dryRun = readDryRun(["--dry-run"]);
 */
function readDryRun(commandArguments: Array<string>): boolean {
    const unknown = commandArguments.find((argument) => argument !== DRY_RUN_FLAG);
    const hasUnknown = unknown !== undefined;

    if (hasUnknown) {
        writeErrorReport({
            detail: "Use `--help` for usage.",
            message: `Unknown argument: \`${unknown}\``,
        });

        process.exit(EXIT_FAILURE);
    }

    const dryRun = commandArguments.includes(DRY_RUN_FLAG);

    return dryRun;
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
