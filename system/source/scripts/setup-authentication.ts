#!/usr/bin/env bun

import { chmod, mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
    type ErrorReport,
    type ListItem,
    type Report,
    type Row,
    type Section,
    writeErrorReport,
    writeReport,
    writeUsage,
} from "../modules/terminal.ts";

const ARGUMENT_OFFSET = 2;
const COUNT_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const DEFAULT_DEEPSEEK_REFERENCE = "op://Personal/Deepseek/credential";
const DEFAULT_REFERENCE = "op://Personal/GitHub/token";
const DEFAULT_VAULT = "Personal";
const DEEPSEEK_REFERENCE_ENV = "DEEPSEEK_API_KEY_REFERENCE";
const DESKTOP_PROFILE = "desktop";
const EXIT_FAILURE = 1;
const HELP_FLAGS = new Set(["--help", "-h"]);

const HELP_STEP: ListItem = {
    command: "setup-authentication --help",
    kind: "command",
};

const KEY_TITLE = "provision-personal";
const ONE_KEY_COUNT = 1;
const OPENCODE_DIRECTORY_MODE = 0o700;
const OPENCODE_DIRECTORY_RELATIVE_PATH = ".local/share/opencode";
const OPENCODE_TOKEN_FILENAME = "deepseek-token";
const OPENCODE_TOKEN_MODE = 0o600;
const SERVER_PROFILE = "server";
const PROFILE_SET = new Set([DESKTOP_PROFILE, SERVER_PROFILE]);
const REQUIRED_COMMANDS = ["op", "gh", "ssh-add"];
const SCRIPT_COMMAND = "setup-authentication";
const SOCKET_RELATIVE_PATH = ".1password/agent.sock";
const SSH_ADD_NO_IDENTITIES_STATUS = 1;
const SSH_ADD_OK_STATUS = 0;
const TEXT_ENCODER = new TextEncoder();

const USAGE = `Usage: ${SCRIPT_COMMAND} <desktop|server> [op-reference]

Set up GitHub, SSH, and OpenCode using 1Password.

Arguments:
  desktop|server  Active machine profile.
  op-reference    1Password token reference; GITHUB_TOKEN_REFERENCE overrides it.

Environment:
  GITHUB_TOKEN_REFERENCE      Override the GitHub token reference.
  DEEPSEEK_API_KEY_REFERENCE  Override the DeepSeek API key reference.
  SSH_KEY_VAULT               Vault for the SSH key item (default: Personal).

Options:
  -h, --help  Show this help.`;

/**
 * Builds the authenticated report.
 *
 * @param options - Active profile and token references.
 *
 * @returns Authentication report.
 *
 * @example
 * const report = await buildAuthenticatedReport({ deepSeekReference, profile: "desktop", reference });
 */
async function buildAuthenticatedReport(options: AuthenticatedReportOptions): Promise<Report> {
    const desktop = options.profile === DESKTOP_PROFILE;

    const profileSections =
        desktop ?
            await buildDesktopSections(options.reference, options.deepSeekReference)
        :   await buildServerSections(options.reference);

    const sections = [buildSessionSection(), ...profileSections];
    const warningRows = warningRowsFrom(sections);
    const hasWarnings = warningRows.length > 0;
    const hasNoWarnings = !hasWarnings;

    if (hasNoWarnings) {
        return {
            sections,
            title: "Authentication setup",
        };
    }

    const nextSteps = buildWarningNextSteps({
        profile: options.profile,
        rows: warningRows,
    });

    return {
        nextSteps,
        sections,
        title: "Authentication setup",
    };
}

/**
 * Builds desktop profile sections.
 *
 * @param reference - GitHub token reference.
 * @param deepSeekReference - DeepSeek API key reference.
 *
 * @returns Desktop sections.
 *
 * @example
 * const sections = await buildDesktopSections("op://Personal/GitHub/token", "op://Personal/Deepseek/credential");
 */
async function buildDesktopSections(reference: string, deepSeekReference: string): Promise<Array<Section>> {
    const githubRows = await signIn(reference);
    const openCodeRows = await configureOpenCode(deepSeekReference);
    const keyRow = await ensureSshKey();
    const agentRows = await checkAgent();

    return [
        {
            rows: [keyRow],
            title: "SSH key",
        },
        {
            rows: githubRows,
            title: "GitHub",
        },
        {
            rows: openCodeRows,
            title: "OpenCode",
        },
        {
            rows: agentRows,
            title: "SSH agent",
        },
    ];
}

/**
 * Builds server profile sections.
 *
 * @param reference - GitHub token reference.
 *
 * @returns Server sections.
 *
 * @example
 * const sections = await buildServerSections("op://Personal/GitHub/token");
 */
async function buildServerSections(reference: string): Promise<Array<Section>> {
    const githubRows = await signIn(reference);

    return [
        {
            rows: githubRows,
            title: "GitHub",
        },
    ];
}

/**
 * Builds the session section for a signed-in user.
 *
 * @returns Session section.
 *
 * @example
 * const section = buildSessionSection();
 */
function buildSessionSection(): Section {
    return {
        rows: [
            {
                label: "1Password",
                status: "pass",
                value: "Signed in",
            },
        ],
        title: "Session",
    };
}

/**
 * Builds the signed-out report.
 *
 * @param options - Active profile.
 *
 * @returns Authentication setup report.
 *
 * @example
 * const report = buildSignedOutReport({ profile: "desktop" });
 */
function buildSignedOutReport(options: ProfileOptions): Report {
    const desktop = options.profile === DESKTOP_PROFILE;
    const nextSteps = desktop ? desktopSignInSteps(options.profile) : serverSignInSteps(options.profile);

    return {
        nextSteps,
        sections: [
            {
                rows: [
                    {
                        label: "1Password",
                        status: "fail",
                        value: "Not signed in",
                    },
                ],
                title: "Session",
            },
        ],
        title: "Authentication setup",
    };
}

/**
 * Builds recovery steps for authentication warnings.
 *
 * @param options - Active profile and warning rows.
 *
 * @returns Ordered next steps.
 *
 * @example
 * const steps = buildWarningNextSteps({ profile: "desktop", rows });
 */
function buildWarningNextSteps(options: WarningNextStepsOptions): Array<ListItem> {
    const actions = options.rows.flatMap((row) => warningStep(row));

    return [
        ...actions,
        {
            command: `${SCRIPT_COMMAND} ${options.profile}`,
            kind: "command",
        },
    ];
}

/**
 * Checks the 1Password SSH agent and its keys.
 *
 * @returns Agent rows.
 *
 * @example
 * const rows = await checkAgent();
 */
async function checkAgent(): Promise<Array<Row>> {
    const homeDirectory = process.env.HOME ?? "";
    const socketPath = join(homeDirectory, SOCKET_RELATIVE_PATH);
    const socketAvailable = await isSocket(socketPath);
    const socketMissing = !socketAvailable;

    if (socketMissing) {
        return [
            {
                details: ["Enable the SSH agent in 1Password settings.", `Socket: \`${socketPath}\``],
                label: "Agent",
                status: "warn",
                value: "Not available",
            },
        ];
    }

    const agentRow: Row = {
        label: "Agent",
        status: "pass",
        value: "Running",
    };

    const environment = {
        ...process.env,
        SSH_AUTH_SOCK: socketPath,
    };

    const result = await runCommand({
        commandArguments: ["ssh-add", "-l"],
        environment,
    });

    const success = result.exitCode === SSH_ADD_OK_STATUS;
    const noIdentities = result.exitCode === SSH_ADD_NO_IDENTITIES_STATUS;
    const vault = resolveVault();
    const keyAction = `Ensure \`${KEY_TITLE}\` is in the \`${vault}\` vault.`;

    const noKeysRow: Row = {
        details: [keyAction],
        label: "Keys",
        status: "warn",
        value: "No keys loaded",
    };

    if (success) {
        const output = `${result.stdout}${result.stderr}`;
        const count = countNonEmptyLines(output);
        const noKeys = count === 0;

        const keysRow: Row =
            noKeys ? noKeysRow : (
                {
                    label: "Keys",
                    status: "pass",
                    value: keyCountValue(count),
                }
            );

        return [agentRow, keysRow];
    }

    if (noIdentities) {
        return [agentRow, noKeysRow];
    }

    const output = `${result.stdout}${result.stderr}`;
    const detail = removeBlankLines(output);
    const hasDetail = detail !== "";
    const failureDetail = hasDetail ? detail : "Run `ssh-add -l` to inspect the SSH agent.";

    return [
        agentRow,
        {
            details: [failureDetail],
            label: "Keys",
            status: "warn",
            value: "Check failed",
        },
    ];
}

/**
 * Configures the OpenCode DeepSeek API key.
 *
 * @param reference - DeepSeek API key reference.
 *
 * @returns OpenCode status rows.
 *
 * @example
 * const rows = await configureOpenCode("op://Personal/Deepseek/credential");
 */
async function configureOpenCode(reference: string): Promise<Array<Row>> {
    const readResult = await runCommand({
        commandArguments: ["op", "read", reference],
    });

    const readFailed = readResult.exitCode !== 0;

    if (readFailed) {
        fail({
            detail: `Reference: \`${reference}\``,
            message: "Could not read DeepSeek API key from 1Password.",
        });
    }

    const apiKey = readResult.stdout.trim();
    const apiKeyEmpty = apiKey === "";

    if (apiKeyEmpty) {
        fail({
            detail: `Reference: \`${reference}\``,
            message: "1Password returned an empty DeepSeek API key.",
        });
    }

    const homeDirectory = process.env.HOME ?? "";
    const directory = join(homeDirectory, OPENCODE_DIRECTORY_RELATIVE_PATH);
    const tokenPath = join(directory, OPENCODE_TOKEN_FILENAME);

    try {
        await mkdir(directory, {
            mode: OPENCODE_DIRECTORY_MODE,
            recursive: true,
        });

        await writeFile(tokenPath, apiKey, { mode: OPENCODE_TOKEN_MODE });
        await chmod(tokenPath, OPENCODE_TOKEN_MODE);
    } catch (error) {
        const isError = error instanceof Error;
        const detail = isError ? error.message : "Check the file path and rerun.";

        fail({
            detail,
            message: "Could not write OpenCode credentials.",
        });
    }

    return [
        {
            label: "DeepSeek",
            status: "pass",
            value: "Configured",
        },
    ];
}

/**
 * Counts non-empty lines in output.
 *
 * @param text - Output text.
 *
 * @returns Number of non-empty lines.
 *
 * @example
 * const count = countNonEmptyLines(output);
 */
function countNonEmptyLines(text: string): number {
    const lines = text.split("\n");
    const nonEmpty = lines.filter((line) => isNonEmptyLine(line));

    return nonEmpty.length;
}

/**
 * Builds desktop sign-in steps.
 *
 * @param profile - Active profile.
 *
 * @returns Ordered next steps.
 *
 * @example
 * const steps = desktopSignInSteps("desktop");
 */
function desktopSignInSteps(profile: string): Array<ListItem> {
    return [
        {
            kind: "text",
            text: "Open 1Password and sign in.",
        },
        {
            kind: "text",
            text: "Enable system authentication in Settings -> Security.",
        },
        {
            kind: "text",
            text: "In Settings -> Developer, enable CLI integration and SSH agent.",
        },
        {
            kind: "text",
            text: "Confirm `op vault list` shows your vaults.",
        },
        {
            command: `${SCRIPT_COMMAND} ${profile}`,
            kind: "command",
        },
    ];
}

/**
 * Verifies 1Password is signed in.
 *
 * @param options - Active profile.
 *
 * @example
 * await ensureSignedIn({ profile: SERVER_PROFILE });
 */
async function ensureSignedIn(options: ProfileOptions): Promise<void> {
    const result = await runCommand({ commandArguments: ["op", "vault", "list"] });
    const signedIn = result.exitCode === 0;
    const signedOut = !signedIn;

    if (signedOut) {
        const report = buildSignedOutReport({ profile: options.profile });
        writeReport(report);
        process.exit(EXIT_FAILURE);
    }
}

/**
 * Ensures a 1Password SSH key exists.
 *
 * @returns SSH key status row.
 *
 * @example
 * const row = await ensureSshKey();
 */
async function ensureSshKey(): Promise<Row> {
    const vault = resolveVault();

    const getResult = await runCommand({
        commandArguments: ["op", "item", "get", KEY_TITLE, "--vault", vault],
    });

    const exists = getResult.exitCode === 0;

    if (exists) {
        return {
            label: "Key",
            status: "pass",
            value: `Using \`${KEY_TITLE}\` in \`${vault}\``,
        };
    }

    const createResult = await runCommand({
        commandArguments: [
            "op",
            "item",
            "create",
            "--category",
            "SSH Key",
            "--title",
            KEY_TITLE,
            "--vault",
            vault,
            "--ssh-generate-key",
            "ed25519",
        ],
    });

    const createFailed = createResult.exitCode !== 0;

    if (createFailed) {
        fail({
            detail: "Inspect 1Password and rerun.",
            message: "Could not create SSH key item in 1Password.",
        });
    }

    return {
        details: ["Add the public key to target hosts."],
        label: "Key",
        status: "pass",
        value: `Created \`${KEY_TITLE}\` in \`${vault}\``,
    };
}

/**
 * Writes an error report and exits.
 *
 * @param options - Error report content.
 *
 * @example
 * fail({ message: "Unknown profile." });
 */
function fail(options: ErrorReport): never {
    writeErrorReport(options);
    process.exit(EXIT_FAILURE);
}

/**
 * Checks whether a command is missing from `PATH`.
 *
 * @param command - Command name.
 *
 * @returns True when the command is missing.
 *
 * @example
 * const missing = isCommandMissing("op");
 */
function isCommandMissing(command: string): boolean {
    return Bun.which(command) === null;
}

/**
 * Checks whether an argument requests help.
 *
 * @param argument - Command-line argument.
 *
 * @returns True when help was requested.
 *
 * @example
 * const help = isHelpFlag("--help");
 */
function isHelpFlag(argument: string): boolean {
    return HELP_FLAGS.has(argument);
}

/**
 * Checks whether a line contains non-whitespace text.
 *
 * @param line - Output line.
 *
 * @returns True when the line is not blank.
 *
 * @example
 * const nonEmpty = isNonEmptyLine("key");
 */
function isNonEmptyLine(line: string): boolean {
    return line.trim() !== "";
}

/**
 * Checks whether a path is a Unix socket.
 *
 * @param path - Filesystem path.
 *
 * @returns True when the path is a socket.
 *
 * @example
 * const socket = await isSocket("/tmp/agent.sock");
 */
async function isSocket(path: string): Promise<boolean> {
    try {
        const stats = await stat(path);

        return stats.isSocket();
    } catch {
        return false;
    }
}

/**
 * Formats an SSH key count.
 *
 * @param count - Number of loaded keys.
 *
 * @returns Readable key count.
 *
 * @example
 * const value = keyCountValue(1);
 */
function keyCountValue(count: number): string {
    const none = count === 0;

    if (none) {
        return "No keys loaded";
    }

    const word = COUNT_WORDS[count] ?? String(count);
    const single = count === ONE_KEY_COUNT;
    const suffix = single ? " key loaded" : " keys loaded";

    return `${word}${suffix}`;
}

/**
 * Runs the authentication setup.
 *
 * @example
 * await main();
 */
async function main(): Promise<void> {
    const commandArguments = process.argv.slice(ARGUMENT_OFFSET);
    const helpRequested = commandArguments.some((argument) => isHelpFlag(argument));

    if (helpRequested) {
        writeUsage(USAGE);
        return;
    }

    const parsed = parseProfileArguments({ arguments: commandArguments });
    requireCommands();
    await ensureSignedIn({ profile: parsed.profile });

    const reference = resolveReference({
        argument: parsed.reference,
        environment: process.env,
    });

    const isDesktop = parsed.profile === DESKTOP_PROFILE;
    const deepSeekReference = isDesktop ? resolveDeepSeekReference(process.env) : "";

    const report = await buildAuthenticatedReport({
        deepSeekReference,
        profile: parsed.profile,
        reference,
    });

    writeReport(report);
}

/**
 * Parses the profile and reference arguments.
 *
 * @param options - Command-line arguments.
 *
 * @returns Parsed profile and reference.
 *
 * @example
 * const parsed = parseProfileArguments({ arguments: ["server"] });
 */
function parseProfileArguments(options: ArgumentsOptions): ParsedArguments {
    const [profile, referenceArgument, ...remaining] = options.arguments;
    const missingProfile = profile === undefined;

    if (missingProfile) {
        fail({
            detail: `Choose \`${DESKTOP_PROFILE}\` or \`${SERVER_PROFILE}\`.`,
            message: "Missing profile.",
            nextSteps: [HELP_STEP],
        });
    }

    const invalidProfile = !PROFILE_SET.has(profile);

    if (invalidProfile) {
        fail({
            detail: `Choose \`${DESKTOP_PROFILE}\` or \`${SERVER_PROFILE}\`.`,
            message: `Unknown profile: \`${profile}\``,
            nextSteps: [HELP_STEP],
        });
    }

    const extraArguments = remaining.length > 0;

    if (extraArguments) {
        const extra = remaining.join(" ");

        fail({
            detail: "Provide one profile and one optional reference.",
            message: `Unexpected arguments: \`${extra}\``,
            nextSteps: [HELP_STEP],
        });
    }

    return {
        profile,
        reference: referenceArgument ?? "",
    };
}

/**
 * Removes blank lines from output.
 *
 * @param text - Output text.
 *
 * @returns Output without blank lines.
 *
 * @example
 * const detail = removeBlankLines(output);
 */
function removeBlankLines(text: string): string {
    const lines = text.split("\n");
    const nonEmpty = lines.filter((line) => isNonEmptyLine(line));

    return nonEmpty.join("\n");
}

/**
 * Exits when required commands are unavailable.
 *
 * @example
 * requireCommands();
 */
function requireCommands(): void {
    const missing = REQUIRED_COMMANDS.filter((command) => isCommandMissing(command));
    const hasMissing = missing.length > 0;

    if (hasMissing) {
        const names = missing.map((command) => `\`${command}\``).join(", ");

        fail({
            detail: "Install the missing tools and ensure they are on your `PATH`.",
            message: `Missing required commands: ${names}`,
        });
    }
}

/**
 * Resolves the DeepSeek API key reference.
 *
 * @param environment - Environment variables.
 *
 * @returns 1Password reference.
 *
 * @example
 * const reference = resolveDeepSeekReference(process.env);
 */
function resolveDeepSeekReference(environment: Record<string, string | undefined>): string {
    const configured = environment[DEEPSEEK_REFERENCE_ENV] ?? "";
    const hasOverride = configured !== "";
    let reference = DEFAULT_DEEPSEEK_REFERENCE;

    if (hasOverride) {
        reference = configured;
    }

    const invalidReference = !reference.startsWith("op://");

    if (invalidReference) {
        fail({
            detail: "Check the reference and rerun.",
            message: "DeepSeek API key reference must start with `op://`.",
        });
    }

    return reference;
}

/**
 * Resolves the GitHub token reference.
 *
 * @param options - Argument and environment.
 *
 * @returns 1Password reference.
 *
 * @example
 * const reference = resolveReference({ argument: "", environment: process.env });
 */
function resolveReference(options: ReferenceOptions): string {
    const environmentReference = options.environment.GITHUB_TOKEN_REFERENCE ?? "";
    const argumentReference = options.argument;
    const hasEnvironmentReference = environmentReference !== "";
    const hasArgumentReference = argumentReference !== "";
    let reference = DEFAULT_REFERENCE;

    if (hasEnvironmentReference) {
        reference = environmentReference;
    }

    const useArgumentReference = !hasEnvironmentReference && hasArgumentReference;

    if (useArgumentReference) {
        reference = argumentReference;
    }

    const invalidReference = !reference.startsWith("op://");

    if (invalidReference) {
        fail({
            detail: "Check the reference and rerun.",
            message: "GitHub token reference must start with `op://`.",
        });
    }

    return reference;
}

/**
 * Resolves the 1Password vault.
 *
 * @returns Vault name.
 *
 * @example
 * const vault = resolveVault();
 */
function resolveVault(): string {
    const configured = process.env.SSH_KEY_VAULT ?? "";
    const hasOverride = configured !== "";

    if (hasOverride) {
        return configured;
    }

    return DEFAULT_VAULT;
}

/**
 * Runs a command and captures output.
 *
 * @param options - Command and environment.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runCommand({ commandArguments: ["git", "status"] });
 */
async function runCommand(options: CommandOptions): Promise<CommandResult> {
    const input = options.stdin;
    const hasInput = input !== undefined;
    const stdin = hasInput ? TEXT_ENCODER.encode(input) : "ignore";

    const childProcess = Bun.spawn(options.commandArguments, {
        env: options.environment ?? process.env,
        stderr: "pipe",
        stdin,
        stdout: "pipe",
    });

    const stdoutResponse = new Response(childProcess.stdout);
    const stderrResponse = new Response(childProcess.stderr);
    const stdoutPromise = stdoutResponse.text();
    const stderrPromise = stderrResponse.text();
    const [exitCode, stdout, stderr] = await Promise.all([childProcess.exited, stdoutPromise, stderrPromise]);

    return {
        exitCode,
        stderr,
        stdout,
    };
}

/**
 * Builds server sign-in steps.
 *
 * @param profile - Active profile.
 *
 * @returns Ordered next steps.
 *
 * @example
 * const steps = serverSignInSteps("server");
 */
function serverSignInSteps(profile: string): Array<ListItem> {
    return [
        {
            kind: "text",
            text: "Add a 1Password account and sign in:",
        },
        {
            kind: "code",
            lines: ["eval $(op account add --signin)", "op vault list"],
        },
        {
            command: `${SCRIPT_COMMAND} ${profile}`,
            kind: "command",
        },
    ];
}

/**
 * Signs in to GitHub using a 1Password token.
 *
 * @param reference - Token reference.
 *
 * @returns GitHub status rows.
 *
 * @example
 * const rows = await signIn("op://Personal/GitHub/token");
 */
async function signIn(reference: string): Promise<Array<Row>> {
    const readResult = await runCommand({
        commandArguments: ["op", "read", reference],
    });

    const readFailed = readResult.exitCode !== 0;

    if (readFailed) {
        fail({
            detail: `Reference: \`${reference}\``,
            message: "Could not read secret from 1Password.",
        });
    }

    const token = readResult.stdout.trim();
    const tokenEmpty = token === "";

    if (tokenEmpty) {
        fail({
            detail: `Reference: \`${reference}\``,
            message: "1Password returned an empty secret.",
        });
    }

    const loginResult = await runCommand({
        commandArguments: ["gh", "auth", "login", "--with-token"],
        stdin: `${token}\n`,
    });

    const loginFailed = loginResult.exitCode !== 0;

    if (loginFailed) {
        const output = `${loginResult.stdout}${loginResult.stderr}`;
        const redactedOutput = output.replaceAll(token, "[redacted]");
        const loginDetail = redactedOutput.trim();
        const hasLoginDetail = loginDetail !== "";

        fail({
            detail: hasLoginDetail ? loginDetail : "Run `gh auth login --with-token` to inspect.",
            message: "GitHub sign-in failed.",
        });
    }

    const statusResult = await runCommand({ commandArguments: ["gh", "auth", "status"] });
    const statusFailed = statusResult.exitCode !== 0;

    if (statusFailed) {
        const combined = `${statusResult.stdout}${statusResult.stderr}`;
        const output = combined.trim();
        const hasOutput = output !== "";

        fail({
            detail: hasOutput ? output : "Run `gh auth status` to inspect.",
            message: "GitHub authentication verification failed.",
        });
    }

    return [
        {
            label: "Account",
            status: "pass",
            value: "Signed in",
        },
    ];
}

/**
 * Lists warning rows across sections.
 *
 * @param sections - Report sections.
 *
 * @returns Warning rows.
 *
 * @example
 * const rows = warningRowsFrom(sections);
 */
function warningRowsFrom(sections: Array<Section>): Array<Row> {
    const rows = sections.flatMap((section) => section.rows ?? []);

    return rows.filter((row) => row.status === "warn");
}

/**
 * Creates a warning step from row details.
 *
 * @param row - Warning row.
 *
 * @returns List items.
 *
 * @example
 * const steps = warningStep(row);
 */
function warningStep(row: Row): Array<ListItem> {
    const details = row.details ?? [];
    const first = details[0];
    const missing = first === undefined;

    if (missing) {
        return [];
    }

    return [
        {
            kind: "text",
            text: first,
        },
    ];
}

interface ArgumentsOptions {
    /** Command-line arguments. */
    arguments: Array<string>;
}

interface AuthenticatedReportOptions {
    /** DeepSeek API key reference. */
    deepSeekReference: string;
    /** Active profile. */
    profile: string;
    /** GitHub token reference. */
    reference: string;
}

interface CommandOptions {
    /** Command and arguments. */
    commandArguments: Array<string>;
    /** Environment overrides. */
    environment?: Record<string, string | undefined>;
    /** Standard input text. */
    stdin?: string;
}

interface CommandResult {
    /** Exit code. */
    exitCode: number;
    /** Standard error text. */
    stderr: string;
    /** Standard output text. */
    stdout: string;
}

interface ParsedArguments {
    /** Active profile. */
    profile: string;
    /** 1Password token reference override. */
    reference: string;
}

interface ProfileOptions {
    /** Active profile. */
    profile: string;
}

interface ReferenceOptions {
    /** Reference argument. */
    argument: string;
    /** Environment variables. */
    environment: Record<string, string | undefined>;
}

interface WarningNextStepsOptions {
    /** Active profile. */
    profile: string;
    /** Warning rows. */
    rows: Array<Row>;
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
