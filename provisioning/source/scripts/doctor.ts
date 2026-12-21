#!/usr/bin/env bun

import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { readCommandArguments, wantsHelp } from "../modules/arguments.ts";
import { buildCleanupPlan, cleanupPlanItems } from "../modules/cleanup.ts";
import { runCommand } from "../modules/command.ts";
import { isSocket, pathExists } from "../modules/files.ts";
import { checkBootstrap, checkDotfiles, type CheckResult as MiseCheckResult } from "../modules/mise.ts";
import { hasSession } from "../modules/session.ts";
import {
    type ListItem,
    type Report,
    type Row,
    type Section,
    type Status,
    writeErrorReport,
    writeReport,
    writeUsage,
} from "../modules/terminal.ts";

const DESKTOP_PROFILES = new Set<string>(["desktop"]);
const EXIT_FAILURE = 1;
const PREFIX_BYTES = 64;
const PROFILES: Array<string> = ["desktop", "server"];
const REPOSITORY_ROOT = resolve(import.meta.dir, "../..");

const COMMANDS: Array<CommandItem> = [
    {
        command: "docker",
        label: "Docker",
    },
    {
        command: "git",
        label: "Git",
    },
    {
        command: "mise",
        label: "Mise",
    },
    {
        command: "op",
        label: "1Password CLI",
    },
];

const USAGE = `Usage: doctor <profile> [--verbose]

Check machine state for a profile.

Arguments:
  profile  One of: ${PROFILES.join(", ")}

Options:
  --verbose   Show all checks.
  -h, --help  Show this help.`;

/**
 * Lists paths that must be absent.
 *
 * @param context - Profile and home directory.
 *
 * @returns Paths that must not exist.
 *
 * @example
 * const items = absentFor({ home: "/home/me", profile: "server" });
 */
function absentFor(context: ProfileContext): Array<AbsentItem> {
    const isDesktop = DESKTOP_PROFILES.has(context.profile);

    if (isDesktop) {
        return [];
    }

    return [
        {
            label: "Zed config",
            path: join(context.home, ".config/zed"),
        },
        {
            label: "Wallpapers",
            path: join(context.home, ".local/share/backgrounds"),
        },
        {
            label: "Brave policies",
            path: "/etc/brave/policies/managed",
        },
    ];
}

/**
 * Builds recovery steps for doctor issues.
 *
 * @param checks - Doctor checks.
 * @param counts - Status counts.
 *
 * @returns Ordered next steps, or undefined when clean.
 *
 * @example
 * const steps = buildNextSteps(checks, counts);
 */
function buildNextSteps(checks: Array<DoctorCheck>, counts: StatusCounts): Array<ListItem> | undefined {
    const clean = counts.fail === 0 && counts.warn === 0;

    if (clean) {
        return undefined;
    }

    const issues = checks.filter((check) => check.status !== "pass");
    const actions = issues.flatMap((check) => doctorSteps(check));
    const hasActions = actions.length > 0;

    const steps: Array<ListItem> =
        hasActions ? actions : (
            [
                {
                    kind: "text",
                    text: "Resolve the issues above.",
                },
            ]
        );

    steps.push({
        command: "mise run doctor",
        kind: "command",
    });

    return steps;
}

/**
 * Checks that a path is absent.
 *
 * @param item - Absent path item.
 *
 * @returns Doctor check.
 *
 * @example
 * const check = await checkAbsent({ label: "Zed config", path: "/home/me/.config/zed" });
 */
async function checkAbsent(item: AbsentItem): Promise<DoctorCheck> {
    const exists = await pathExists(item.path);
    const missing = !exists;

    if (missing) {
        return {
            label: item.label,
            section: "Server",
            status: "pass",
            value: "Absent",
        };
    }

    return {
        details: ["Remove desktop artifacts from the server."],
        label: item.label,
        section: "Server",
        status: "warn",
        value: "Present",
    };
}

/**
 * Checks that the 1Password SSH agent socket exists.
 *
 * @param path - Agent socket path.
 *
 * @returns Doctor check.
 *
 * @example
 * const check = await checkAgentSocket("/home/me/.1password/agent.sock");
 */
async function checkAgentSocket(path: string): Promise<DoctorCheck> {
    const present = await isSocket(path);

    if (present) {
        return {
            label: "1Password agent",
            section: "Desktop",
            status: "pass",
            value: "Connected",
        };
    }

    return {
        details: ["Enable the SSH agent in 1Password settings."],
        label: "1Password agent",
        section: "Desktop",
        status: "warn",
        value: "Not connected",
    };
}

/**
 * Checks for retired tools and approved defaults.
 *
 * @param context - Profile and home directory.
 *
 * @returns Cleanup checks.
 *
 * @example
 * const checks = await checkCleanup({ home: "/home/me", profile: "desktop" });
 */
async function checkCleanup(context: ProfileContext): Promise<Array<DoctorCheck>> {
    const plan = await buildCleanupPlan({ homeDirectory: context.home });
    const items = cleanupPlanItems(plan);
    const hasItems = items.length > 0;
    const empty = !hasItems;
    const label = "Retired items";
    const section = "Cleanup";

    if (empty) {
        return [
            {
                label,
                section,
                status: "pass",
                value: "None",
            },
        ];
    }

    return [
        {
            details: items,
            label,
            section,
            status: "fail",
            value: `${items.length} pending`,
        },
    ];
}

/**
 * Checks that a command exists on `PATH`.
 *
 * @param item - Command item.
 *
 * @returns Doctor check.
 *
 * @example
 * const check = checkCommand({ command: "git", label: "Git" });
 */
function checkCommand(item: CommandItem): DoctorCheck {
    const path = Bun.which(item.command);
    const found = path !== null;

    if (found) {
        return {
            label: item.label,
            section: "Commands",
            status: "pass",
            value: "Available",
        };
    }

    return {
        details: [`Install \`${item.command}\`.`],
        label: item.label,
        section: "Commands",
        status: "fail",
        value: "Missing",
    };
}

/**
 * Checks that the user belongs to the Docker group.
 *
 * @returns Doctor check.
 *
 * @example
 * const check = await checkDockerGroup();
 */
async function checkDockerGroup(): Promise<DoctorCheck> {
    const result = await runCommand({
        commandArguments: ["id", "-nG"],
    });

    const groups = result.stdout.trim().split(" ");
    const member = groups.includes("docker");

    if (member) {
        return {
            label: "Docker group",
            section: "Configuration",
            status: "pass",
            value: "Active",
        };
    }

    return {
        details: ["Log out and back in."],
        label: "Docker group",
        section: "Configuration",
        status: "warn",
        value: "Inactive",
    };
}

/**
 * Checks that a file exists.
 *
 * @param item - File item.
 *
 * @returns Doctor check.
 *
 * @example
 * const check = await checkFile({ label: "Zed launcher", path: "/home/me/zed.desktop" });
 */
async function checkFile(item: FileItem): Promise<DoctorCheck> {
    const exists = await pathExists(item.path);

    if (exists) {
        return {
            label: item.label,
            section: "Desktop",
            status: "pass",
            value: "Installed",
        };
    }

    return {
        details: [`Missing \`${item.path}\`.`],
        label: item.label,
        section: "Desktop",
        status: "fail",
        value: "Missing",
    };
}

/**
 * Checks that a font file is not an LFS pointer.
 *
 * @param item - Font item.
 *
 * @returns Doctor check.
 *
 * @example
 * const check = await checkFont({ label: "Nerd Font", path: "/home/me/font.otf" });
 */
async function checkFont(item: FileItem): Promise<DoctorCheck> {
    const exists = await pathExists(item.path);
    const missing = !exists;

    if (missing) {
        return {
            details: [`Missing \`${item.path}\`.`],
            label: item.label,
            section: "Desktop",
            status: "fail",
            value: "Missing",
        };
    }

    const prefix = await readPrefix(item.path);
    const pointer = prefix.startsWith("version https://git-lfs");

    if (pointer) {
        return {
            details: ["Font file is an LFS pointer; run `git lfs pull`."],
            label: item.label,
            section: "Desktop",
            status: "fail",
            value: "LFS pointer",
        };
    }

    return {
        label: item.label,
        section: "Desktop",
        status: "pass",
        value: "Installed",
    };
}

/**
 * Checks one GNOME setting when a session is available.
 *
 * @returns Doctor check.
 *
 * @example
 * const check = await checkGnome();
 */
async function checkGnome(): Promise<DoctorCheck> {
    const session = await hasSession();
    const missing = !session;

    if (missing) {
        return {
            details: ["No D-Bus session."],
            label: "GNOME theme",
            section: "Desktop",
            status: "warn",
            value: "Check skipped",
        };
    }

    const result = await runCommand({
        commandArguments: ["gsettings", "get", "org.gnome.desktop.interface", "color-scheme"],
    });

    const value = result.stdout.trim();
    const dark = value.includes("prefer-dark");

    if (dark) {
        return {
            label: "GNOME theme",
            section: "Desktop",
            status: "pass",
            value: "Dark",
        };
    }

    return {
        details: ["Use a dark GNOME color scheme."],
        label: "GNOME theme",
        section: "Desktop",
        status: "warn",
        value: "Not dark",
    };
}

/**
 * Runs checks one item at a time.
 *
 * @param options - Items and check function.
 *
 * @returns Check results in order.
 *
 * @example
 * const results = await collect({ check: checkCommand, items: [{ command: "git", label: "Git" }] });
 *
 * @template T - Item type.
 */
async function collect<T>(options: CollectOptions<T>): Promise<Array<DoctorCheck>> {
    const [item, ...remaining] = options.items;
    const exhausted = item === undefined;

    if (exhausted) {
        return [];
    }

    const result = await options.check(item);

    const rest = await collect({
        check: options.check,
        items: remaining,
    });

    return [result, ...rest];
}

/**
 * Converts one mise check result to a doctor check.
 *
 * @param section - Section title.
 * @param result - Mise check result.
 *
 * @returns Doctor check.
 *
 * @example
 * const check = convertMiseResult("Bootstrap", result);
 */
function convertMiseResult(section: string, result: MiseCheckResult): DoctorCheck {
    const check: DoctorCheck = {
        label: result.label,
        section,
        status: result.status,
        value: result.value,
    };

    const details = result.details;
    const hasDetails = details !== undefined;

    if (hasDetails) {
        check.details = details;
    }

    return check;
}

/**
 * Converts mise check results to doctor checks.
 *
 * @param section - Section title.
 * @param results - Mise check results.
 *
 * @returns Doctor checks.
 *
 * @example
 * const checks = convertMiseResults("Bootstrap", results);
 */
function convertMiseResults(section: string, results: Array<MiseCheckResult>): Array<DoctorCheck> {
    return results.map((result) => convertMiseResult(section, result));
}

/**
 * Counts results by status.
 *
 * @param checks - Doctor checks.
 *
 * @returns Counts per status.
 *
 * @example
 * const counts = countStatuses(checks);
 */
function countStatuses(checks: Array<DoctorCheck>): StatusCounts {
    const counts: StatusCounts = {
        fail: 0,
        pass: 0,
        warn: 0,
    };

    for (const check of checks) {
        counts[check.status] += 1;
    }

    return counts;
}

/**
 * Builds recovery steps for one doctor check.
 *
 * @param check - Doctor check.
 *
 * @returns List items.
 *
 * @example
 * const steps = doctorSteps(check);
 */
function doctorSteps(check: DoctorCheck): Array<ListItem> {
    const passing = check.status === "pass";

    if (passing) {
        return [];
    }

    const steps: Array<ListItem> = [];
    const dockerGroup = check.label === "Docker group";
    const dotfiles = check.label === "Dotfiles";
    const agent = check.label === "1Password agent";
    const gnome = check.label === "GNOME theme";
    const cleanup = check.label === "Retired items";

    if (dockerGroup) {
        steps.push({
            kind: "text",
            text: "Log out and back in.",
        });
    }

    if (dotfiles) {
        steps.push({
            command: "mise dot apply",
            kind: "command",
        });
    }

    if (agent) {
        steps.push({
            command: "mise run setup-authentication",
            kind: "command",
        });
    }

    if (gnome) {
        steps.push({
            kind: "text",
            text: "Use a dark GNOME color scheme.",
        });
    }

    if (cleanup) {
        steps.push({
            kind: "text",
            text: "Run bootstrap to remove retired items.",
        });
    }

    return steps;
}

/**
 * Lists files that must exist.
 *
 * @param context - Profile and home directory.
 *
 * @returns Required file items.
 *
 * @example
 * const items = filesFor({ home: "/home/me", profile: "desktop" });
 */
function filesFor(context: ProfileContext): Array<FileItem> {
    const isDesktop = DESKTOP_PROFILES.has(context.profile);

    if (isDesktop) {
        return [
            {
                label: "Zed launcher",
                path: join(context.home, ".local/share/applications/dev.zed.Zed.desktop"),
            },
        ];
    }

    return [];
}

/**
 * Lists font files that must exist on desktops.
 *
 * @param context - Profile and home directory.
 *
 * @returns Required font items.
 *
 * @example
 * const items = fontsFor({ home: "/home/me", profile: "desktop" });
 */
function fontsFor(context: ProfileContext): Array<FileItem> {
    const isDesktop = DESKTOP_PROFILES.has(context.profile);

    if (isDesktop) {
        return [
            {
                label: "Nerd Font",
                path: join(context.home, ".local/share/fonts/nerd-fonts-symbols/symbols-nerd-font-regular.otf"),
            },
        ];
    }

    return [];
}

/**
 * Groups visible checks into sections.
 *
 * @param checks - Doctor checks.
 * @param verbose - Whether to include passing checks.
 *
 * @returns Report sections.
 *
 * @example
 * const sections = groupChecks(checks, false);
 */
function groupChecks(checks: Array<DoctorCheck>, verbose: boolean): Array<Section> {
    const visible = verbose ? checks : checks.filter((check) => check.status !== "pass");
    const grouped = new Map<string, Array<Row>>();

    for (const check of visible) {
        const rows = grouped.getOrInsert(check.section, []);
        const row = toRow(check);
        rows.push(row);
    }

    const sections: Array<Section> = [];

    for (const [title, rows] of grouped) {
        sections.push({
            rows,
            title,
        });
    }

    return sections;
}

/**
 * Runs the machine doctor.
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

    const options = readOptions(commandArguments);
    const profile = options.profile;

    const context = {
        home: homedir(),
        profile,
    };

    const repositoryOptions = {
        profile,
        repositoryRoot: REPOSITORY_ROOT,
    };

    const isDesktop = DESKTOP_PROFILES.has(profile);
    const checks: Array<DoctorCheck> = [];

    const commandChecks = await collect({
        check: checkCommand,
        items: COMMANDS,
    });

    checks.push(...commandChecks);
    const bootstrapResults = await checkBootstrap(repositoryOptions);
    const bootstrapChecks = convertMiseResults("Bootstrap", bootstrapResults);
    checks.push(...bootstrapChecks);
    const dotfilesResult = await checkDotfiles(repositoryOptions);
    const dotfilesChecks = convertMiseResults("Configuration", [dotfilesResult]);
    checks.push(...dotfilesChecks);
    const groupCheck = await checkDockerGroup();
    checks.push(groupCheck);
    const absentItems = absentFor(context);

    const absentChecks = await collect({
        check: checkAbsent,
        items: absentItems,
    });

    checks.push(...absentChecks);
    const cleanupChecks = await checkCleanup(context);
    checks.push(...cleanupChecks);
    const fileItems = filesFor(context);

    const fileChecks = await collect({
        check: checkFile,
        items: fileItems,
    });

    checks.push(...fileChecks);
    const fontItems = fontsFor(context);

    const fontChecks = await collect({
        check: checkFont,
        items: fontItems,
    });

    checks.push(...fontChecks);

    if (isDesktop) {
        const agentPath = join(context.home, ".1password/agent.sock");
        const agentCheck = await checkAgentSocket(agentPath);
        const gnomeCheck = await checkGnome();
        checks.push(agentCheck, gnomeCheck);
    }

    report(checks, options.verbose);
}

/**
 * Reads doctor options.
 *
 * @param commandArguments - Command-line arguments.
 *
 * @returns Parsed options.
 *
 * @example
 * const options = readOptions(["desktop", "--verbose"]);
 */
function readOptions(commandArguments: Array<string>): Options {
    const verbose = commandArguments.includes("--verbose");
    const remaining = commandArguments.filter((argument) => argument !== "--verbose");
    const profile = readProfile(remaining);

    return {
        profile,
        verbose,
    };
}

/**
 * Reads the start of a file.
 *
 * @param path - File path.
 *
 * @returns Initial file text.
 *
 * @example
 * const prefix = await readPrefix("/home/me/font.otf");
 */
async function readPrefix(path: string): Promise<string> {
    const handle = await open(path, "r");

    try {
        const buffer = Buffer.alloc(PREFIX_BYTES);
        const { bytesRead } = await handle.read(buffer, 0, PREFIX_BYTES, 0);

        return buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
        await handle.close();
    }
}

/**
 * Reads and validates the profile argument.
 *
 * @param commandArguments - Command-line arguments.
 *
 * @returns Valid profile name.
 *
 * @example
 * const profile = readProfile(["server"]);
 */
function readProfile(commandArguments: Array<string>): string {
    const [profile = ""] = commandArguments;
    const valid = PROFILES.includes(profile);
    const invalid = !valid;

    if (invalid) {
        reportInvalidProfile(profile);
    }

    return profile;
}

/**
 * Writes and exits according to check results.
 *
 * @param checks - Doctor checks.
 * @param verbose - Whether to include passing checks.
 *
 * @example
 * report(checks, false);
 */
function report(checks: Array<DoctorCheck>, verbose: boolean): void {
    const counts = countStatuses(checks);
    const sections = groupChecks(checks, verbose);
    const nextSteps = buildNextSteps(checks, counts);

    const output: Report = {
        sections,
        title: "Doctor",
    };

    const hasNextSteps = nextSteps !== undefined;

    if (hasNextSteps) {
        output.nextSteps = nextSteps;
    }

    writeReport(output);
    const failed = counts.fail > 0;

    if (failed) {
        process.exit(EXIT_FAILURE);
    }
}

/**
 * Reports an invalid profile and exits.
 *
 * @param profile - Invalid profile argument.
 *
 * @example
 * reportInvalidProfile("");
 */
function reportInvalidProfile(profile: string): never {
    const missing = profile === "";
    const message = missing ? "Missing profile." : `Unknown profile: \`${profile}\``;
    const expected = PROFILES.join(", ");

    writeErrorReport({
        detail: `Expected one of: ${expected}.`,
        message,
    });

    process.exit(EXIT_FAILURE);
}

/**
 * Converts one doctor check to a row.
 *
 * @param check - Doctor check.
 *
 * @returns Report row.
 *
 * @example
 * const row = toRow(check);
 */
function toRow(check: DoctorCheck): Row {
    const row: Row = {
        label: check.label,
        status: check.status,
        value: check.value,
    };

    const details = check.details;
    const hasDetails = details !== undefined;

    if (hasDetails) {
        row.details = details;
    }

    return row;
}

interface AbsentItem {
    /** Row label. */
    label: string;
    /** Path to check. */
    path: string;
}

interface CollectOptions<T> {
    /** Check to run per item. */
    check: (item: T) => DoctorCheck | Promise<DoctorCheck>;
    /** Items to check. */
    items: Array<T>;
}

interface CommandItem {
    /** Command name. */
    command: string;
    /** Row label. */
    label: string;
}

interface DoctorCheck {
    /** Optional details. */
    details?: Array<string>;
    /** Row label. */
    label: string;
    /** Section title. */
    section: string;
    /** Result severity. */
    status: Status;
    /** Row value. */
    value: string;
}

interface FileItem {
    /** Row label. */
    label: string;
    /** File path. */
    path: string;
}

interface Options {
    /** Active profile. */
    profile: string;
    /** Whether to show all checks. */
    verbose: boolean;
}

interface ProfileContext {
    /** User home directory. */
    home: string;
    /** Active profile. */
    profile: string;
}

interface StatusCounts {
    /** Failure count. */
    fail: number;
    /** Passing count. */
    pass: number;
    /** Warning count. */
    warn: number;
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
