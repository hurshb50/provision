import { fileURLToPath } from "node:url";

import {
    type ErrorReport,
    type ListItem,
    type Row,
    writeErrorReport,
    writeInfo,
    writeProgress,
    writeReport,
    writeUsage,
} from "../../../system/source/assets/modules/terminal.ts";
import { readCommandArguments, wantsHelp } from "../modules/arguments.ts";
import { runCommand } from "../modules/command.ts";

const DETAIL_LINE_LIMIT = 20;
const EXIT_FAILURE = 1;
const PROFILES: Array<Profile> = ["desktop", "server"];

const PROFILE_LABELS: Record<Profile, string> = {
    desktop: "Desktop virtual machine",
    server: "Server virtual machine",
};

const REPOSITORY_URL = new URL("../../../", import.meta.url);
const REPOSITORY_ROOT = fileURLToPath(REPOSITORY_URL);

const HELP_STEP: ListItem = {
    command: "bun source/scripts/test-integration.ts --help",
    kind: "command",
};

const USAGE = `Usage: bun source/scripts/test-integration.ts [server|desktop|all]

Run NixOS integration checks using the local working tree.

Arguments:
  profile  One of: server, desktop, all. Defaults to all.

Options:
  -h, --help  Show this help.`;

/**
 * Builds a report row for a command result.
 *
 * @param options - Row label and command result.
 *
 * @returns Passing or failing report row.
 *
 * @example
 * const row = buildRow({ label: "Evaluation", result });
 */
function buildRow(options: RowOptions): Row {
    const result = options.result;
    const failed = result.exitCode !== 0;
    const status = failed ? "fail" : "pass";
    const value = failed ? `Failed (exit ${result.exitCode})` : "Passed";
    const details = failed ? summarizeFailure(result) : [];

    return {
        details,
        label: options.label,
        status,
        value,
    };
}

/**
 * Exits when Nix is unavailable.
 *
 * @example
 * ensureNix();
 */
function ensureNix(): void {
    const hasNix = Bun.which("nix") !== null;
    const missingNix = !hasNix;

    if (missingNix) {
        exitWithError({
            detail: "Install Nix with flakes enabled, then rerun.",
            message: "Nix is required.",
            nextSteps: [
                {
                    kind: "text",
                    text: "Install Nix from https://nixos.org/download/",
                },
            ],
        });
    }
}

/**
 * Writes an error report and exits.
 *
 * @param report - Error report content.
 *
 * @example
 * exitWithError({ message: "Check failed." });
 */
function exitWithError(report: ErrorReport): never {
    writeErrorReport(report);
    process.exit(EXIT_FAILURE);
}

/**
 * Checks whether a value is a supported profile.
 *
 * @param value - Candidate profile name.
 *
 * @returns True when the value is a profile.
 *
 * @example
 * const valid = isProfile("server");
 */
function isProfile(value: string): value is Profile {
    const desktop = value === "desktop";
    const server = value === "server";

    return desktop || server;
}

/**
 * Runs the integration command-line interface.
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

    const profiles = readProfiles(commandArguments);
    ensureNix();
    writeReport({ title: "NixOS integration tests" });
    writeInfo("");
    const rows = await runChecks(profiles);

    writeReport({
        sections: [
            {
                rows,
                title: "Checks",
            },
        ],
    });

    const failed = rows.some((row) => row.status === "fail");

    if (failed) {
        process.exit(EXIT_FAILURE);
    }
}

/**
 * Reads and validates the profile selection.
 *
 * @param commandArguments - Command-line arguments.
 *
 * @returns Selected profiles.
 *
 * @example
 * const profiles = readProfiles(["server"]);
 */
function readProfiles(commandArguments: Array<string>): Array<Profile> {
    const [argument, ...remaining] = commandArguments;
    const hasRemaining = remaining.length > 0;

    if (hasRemaining) {
        const unexpected = remaining.join(" ");

        return exitWithError({
            detail: "Provide at most one profile.",
            message: `Unexpected arguments: \`${unexpected}\``,
            nextSteps: [HELP_STEP],
        });
    }

    const missing = argument === undefined;

    if (missing) {
        return [...PROFILES];
    }

    const allProfiles = argument === "all";

    if (allProfiles) {
        return [...PROFILES];
    }

    const profile = isProfile(argument);

    if (profile) {
        return [argument];
    }

    const option = argument.startsWith("-");

    if (option) {
        return exitWithError({
            detail: "Provide a profile argument.",
            message: `Unknown option: \`${argument}\``,
            nextSteps: [HELP_STEP],
        });
    }

    return exitWithError({
        detail: "Choose `server`, `desktop`, or `all`.",
        message: `Unknown profile: \`${argument}\``,
        nextSteps: [HELP_STEP],
    });
}

/**
 * Runs the flake evaluation and selected VM tests.
 *
 * @param profiles - Profiles to test.
 *
 * @returns Report rows for each check.
 *
 * @example
 * const rows = await runChecks(["server"]);
 */
async function runChecks(profiles: Array<Profile>): Promise<Array<Row>> {
    writeProgress("Evaluating flake checks...");
    const evaluation = await runNixCommand(["flake", "check", "--no-build", "./system"]);

    const evaluationRow = buildRow({
        label: "Evaluation",
        result: evaluation,
    });

    const profileRows = await runProfileChecks(profiles);

    return [evaluationRow, ...profileRows];
}

/**
 * Runs Nix from the repository root.
 *
 * @param commandArguments - Nix arguments.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runNixCommand(["flake", "check", "--no-build"]);
 */
async function runNixCommand(commandArguments: Array<string>): Promise<CommandResult> {
    const wrapped = withRepositoryRoot(["nix", ...commandArguments]);
    const result = await runCommand({ commandArguments: wrapped });

    return result;
}

/**
 * Runs the selected VM tests in order.
 *
 * @param profiles - Remaining profiles.
 *
 * @returns Report rows for each VM test.
 *
 * @example
 * const rows = await runProfileChecks(["desktop"]);
 */
async function runProfileChecks(profiles: Array<Profile>): Promise<Array<Row>> {
    const [profile, ...remaining] = profiles;
    const done = profile === undefined;

    if (done) {
        return [];
    }

    const label = PROFILE_LABELS[profile];
    const progress = `Running ${label} test...`;
    writeProgress(progress);

    const result = await runNixCommand([
        "build",
        "--no-link",
        "--print-build-logs",
        `./system#checks.x86_64-linux.${profile}-virtual-machine`,
    ]);

    const row = buildRow({
        label,
        result,
    });

    const rows = await runProfileChecks(remaining);

    return [row, ...rows];
}

/**
 * Captures the tail of a failing command output.
 *
 * @param result - Failed command result.
 *
 * @returns Output lines or an exit code note.
 *
 * @example
 * const details = summarizeFailure(result);
 */
function summarizeFailure(result: CommandResult): Array<string> {
    const combined = `${result.stdout}\n${result.stderr}`;
    const output = combined.trim();
    const empty = output === "";

    if (empty) {
        return [`Exit code ${result.exitCode}.`];
    }

    const lines = output.split("\n");
    const tail = lines.slice(-DETAIL_LINE_LIMIT);

    return tail;
}

/**
 * Wraps a command to run from the repository root.
 *
 * @param commandArguments - Command and arguments.
 *
 * @returns Shell wrapper arguments.
 *
 * @example
 * const wrapped = withRepositoryRoot(["nix", "flake", "check", "--no-build"]);
 */
function withRepositoryRoot(commandArguments: Array<string>): Array<string> {
    const shellScript = 'cd "$1" && shift && exec "$@"';

    return ["sh", "-c", shellScript, "sh", REPOSITORY_ROOT, ...commandArguments];
}

interface CommandResult {
    /** Process exit code. */
    exitCode: number;
    /** Standard error output. */
    stderr: string;
    /** Standard output. */
    stdout: string;
}

interface RowOptions {
    /** Row label. */
    label: string;
    /** Command result. */
    result: CommandResult;
}

type Profile = "desktop" | "server";

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
