#!/usr/bin/env bun

import { stat } from "node:fs/promises";
import { join } from "node:path";

const ARGUMENT_OFFSET = 2;
const DEFAULT_REFERENCE = "op://Personal/GitHub/token";
const DEFAULT_VAULT = "Personal";
const DESKTOP_PROFILE = "desktop";
const EXIT_FAILURE = 1;
const HELP_FLAGS = new Set(["--help", "-h"]);
const KEY_TITLE = "provision-personal";
const ONE_KEY_COUNT = 1;
const SERVER_PROFILE = "server";
const PROFILE_NAMES = [DESKTOP_PROFILE, SERVER_PROFILE];
const PROFILE_SET = new Set(PROFILE_NAMES);
const PROFILE_LIST = PROFILE_NAMES.join(", ");
const REQUIRED_COMMANDS = ["op", "gh", "ssh-add"];
const SCRIPT_COMMAND = "bun provisioning/source/scripts/setup-authentication.ts";
const SOCKET_RELATIVE_PATH = ".1password/agent.sock";
const SSH_ADD_NO_IDENTITIES_STATUS = 1;
const SSH_ADD_OK_STATUS = 0;
const TEXT_ENCODER = new TextEncoder();
const TRAILING_NEWLINES_PATTERN = /\n+$/u;

const USAGE = `Usage: ${SCRIPT_COMMAND} <desktop|server> [op-reference]

Set up GitHub and the shared SSH key using 1Password.

Arguments:
  desktop|server  Active machine profile.
  op-reference    1Password token reference; GITHUB_TOKEN_REFERENCE overrides it.

Environment:
  GITHUB_TOKEN_REFERENCE  Override the GitHub token reference.
  SSH_KEY_VAULT           Vault for the SSH key item (default: Personal).

Options:
  -h, --help  Show this help.`;

/**
 * Checks the 1Password SSH agent.
 *
 * @param options - Vault settings.
 *
 * @example
 * await checkAgent({ vault: DEFAULT_VAULT });
 */
async function checkAgent(options: VaultOptions): Promise<void> {
    const homeDirectory = process.env.HOME ?? "";
    const socketPath = join(homeDirectory, SOCKET_RELATIVE_PATH);
    const socketAvailable = await isSocket(socketPath);
    const socketMissing = !socketAvailable;

    if (socketMissing) {
        writeError(`Warning: 1Password SSH agent socket not available: ${socketPath}`);
        writeError("Enable the SSH agent in 1Password settings.");
        return;
    }

    writeOutput("SSH agent: running");

    const environment = {
        ...process.env,
        SSH_AUTH_SOCK: socketPath,
    };

    const result = await runCommand({
        commandArguments: ["ssh-add", "-l"],
        environment,
    });

    const success = result.exitCode === SSH_ADD_OK_STATUS;

    if (success) {
        const output = `${result.stdout}${result.stderr}`;

        handleAgentSuccess({
            output,
            vault: options.vault,
        });

        return;
    }

    const noIdentities = result.exitCode === SSH_ADD_NO_IDENTITIES_STATUS;

    if (noIdentities) {
        warnNoKeys(options.vault);
        return;
    }

    const output = `${result.stdout}${result.stderr}`;
    handleAgentFailure({ output });
}

/**
 * Configures Git to use GitHub credentials.
 *
 * @example
 * await configureGitSigning();
 */
async function configureGitSigning(): Promise<void> {
    const result = await runCommand({ commandArguments: ["gh", "auth", "setup-git"] });
    const failed = result.exitCode !== 0;

    if (failed) {
        fail("GitHub git configuration failed.");
    }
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
        printSignedOut({ profile: options.profile });
        process.exit(EXIT_FAILURE);
    }

    writeOutput("1Password: signed in");
}

/**
 * Ensures a 1Password SSH key exists.
 *
 * @param options - Vault settings.
 *
 * @example
 * await ensureSshKey({ vault: DEFAULT_VAULT });
 */
async function ensureSshKey(options: VaultOptions): Promise<void> {
    const getResult = await runCommand({
        commandArguments: ["op", "item", "get", KEY_TITLE, "--vault", options.vault],
    });

    const exists = getResult.exitCode === 0;

    if (exists) {
        writeOutput(`SSH key: using ${KEY_TITLE} in ${options.vault}`);
        return;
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
            options.vault,
            "--ssh-generate-key",
            "ed25519",
        ],
    });

    const createFailed = createResult.exitCode !== 0;

    if (createFailed) {
        fail("Could not create SSH key item in 1Password.");
    }

    writeOutput(`SSH key: created ${KEY_TITLE} in ${options.vault}`);
    writeOutput("Add the public key to target hosts.");
}

/**
 * Exits with an error message.
 *
 * @param message - Error message.
 *
 * @example
 * fail("Unknown profile.");
 */
function fail(message: string): never {
    writeError(`Error: ${message}`);
    process.exit(EXIT_FAILURE);
}

/**
 * Exits with an error message and usage text.
 *
 * @param message - Error message.
 *
 * @example
 * failWithUsage("Missing profile.");
 */
function failWithUsage(message: string): never {
    writeError(`Error: ${message}`);
    writeError(USAGE);
    process.exit(EXIT_FAILURE);
}

/**
 * Reports a failed SSH agent check.
 *
 * @param options - Agent output.
 *
 * @example
 * handleAgentFailure({ output: "error" });
 */
function handleAgentFailure(options: AgentFailureOptions): void {
    const detail = removeBlankLines(options.output);
    const hasDetail = detail !== "";

    if (hasDetail) {
        writeError(`Warning: SSH key check failed: ${detail}`);
        return;
    }

    writeError("Warning: SSH key check failed; run ssh-add -l to inspect.");
}

/**
 * Reports a successful SSH agent key count.
 *
 * @param options - Agent output and vault.
 *
 * @example
 * handleAgentSuccess({ output: ONE_KEY_OUTPUT, vault: DEFAULT_VAULT });
 */
function handleAgentSuccess(options: AgentSuccessOptions): void {
    const count = countNonEmptyLines(options.output);
    const noKeys = count === 0;

    if (noKeys) {
        warnNoKeys(options.vault);
        return;
    }

    const singleKey = count === ONE_KEY_COUNT;
    const label = singleKey ? "1 loaded" : `${count} loaded`;
    writeOutput(`SSH keys: ${label}`);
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
 * Runs the authentication setup.
 *
 * @example
 * await main();
 */
async function main(): Promise<void> {
    const commandArguments = process.argv.slice(ARGUMENT_OFFSET);
    const helpRequested = commandArguments.some((argument) => isHelpFlag(argument));

    if (helpRequested) {
        writeOutput(USAGE);
        return;
    }

    const parsed = parseProfileArguments({ arguments: commandArguments });
    const desktop = parsed.profile === DESKTOP_PROFILE;
    const vault = process.env.SSH_KEY_VAULT ?? DEFAULT_VAULT;
    requireCommands();
    await ensureSignedIn({ profile: parsed.profile });

    const reference = resolveReference({
        argument: parsed.reference,
        environment: process.env,
    });

    await signInGithub({ reference });

    if (desktop) {
        await ensureSshKey({ vault });
        await checkAgent({ vault });
    }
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
        failWithUsage(`Missing profile.\nExpected one of: ${PROFILE_LIST}.`);
    }

    const invalidProfile = !PROFILE_SET.has(profile);

    if (invalidProfile) {
        failWithUsage(`Unknown profile: ${profile}\nExpected one of: ${PROFILE_LIST}.`);
    }

    const extraArguments = remaining.length > 0;

    if (extraArguments) {
        const extra = remaining.join(" ");
        failWithUsage(`Unexpected arguments: ${extra}`);
    }

    return {
        profile,
        reference: referenceArgument ?? "",
    };
}

/**
 * Prints sign-in instructions.
 *
 * @param options - Active profile.
 *
 * @example
 * printSignedOut({ profile: DESKTOP_PROFILE });
 */
function printSignedOut(options: ProfileOptions): void {
    const desktop = options.profile === DESKTOP_PROFILE;
    writeOutput("1Password: not signed in");

    if (desktop) {
        writeOutput("Open 1Password and sign in.");
        writeOutput("Enable system authentication in Settings -> Security.");
        writeOutput("In Settings -> Developer, enable CLI integration and SSH agent.");
        writeOutput("Confirm `op vault list` shows your vaults.");
        writeOutput(`Then rerun: ${SCRIPT_COMMAND} desktop`);
        return;
    }

    writeOutput("Add a 1Password account and sign in:");
    writeOutput("  eval $(op account add --signin)");
    writeOutput("  op vault list");
    writeOutput(`Then rerun: ${SCRIPT_COMMAND} server`);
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
        const names = missing.join(" ");
        writeError(`Error: Missing required commands: ${names}`);
        writeError("Install the missing tools and ensure they are on your PATH.");
        process.exit(EXIT_FAILURE);
    }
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
        fail("GitHub token reference must start with op://.");
    }

    return reference;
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
 * Signs in to GitHub using a 1Password token.
 *
 * @param options - Token reference.
 *
 * @example
 * await signInGithub({ reference: DEFAULT_REFERENCE });
 */
async function signInGithub(options: SignInOptions): Promise<void> {
    const readResult = await runCommand({
        commandArguments: ["op", "read", options.reference],
    });

    const readFailed = readResult.exitCode !== 0;

    if (readFailed) {
        fail(`Could not read secret from 1Password.\nReference: ${options.reference}`);
    }

    const token = readResult.stdout.replace(TRAILING_NEWLINES_PATTERN, "");
    const tokenEmpty = token === "";

    if (tokenEmpty) {
        fail(`1Password returned an empty secret.\nReference: ${options.reference}`);
    }

    const loginResult = await runCommand({
        commandArguments: ["gh", "auth", "login", "--with-token"],
        stdin: `${token}\n`,
    });

    const loginFailed = loginResult.exitCode !== 0;

    if (loginFailed) {
        fail("GitHub sign-in failed.");
    }

    await configureGitSigning();
    await verifyGithubStatus();
    writeOutput("GitHub: signed in");
    writeOutput("Git signing: configured");
}

/**
 * Verifies GitHub authentication.
 *
 * @example
 * await verifyGithubStatus();
 */
async function verifyGithubStatus(): Promise<void> {
    const result = await runCommand({ commandArguments: ["gh", "auth", "status"] });
    const failed = result.exitCode !== 0;
    const combined = `${result.stdout}${result.stderr}`;
    const output = combined.trim();
    const hasOutput = output !== "";

    if (failed) {
        const detail = hasOutput ? output : "Run gh auth status to inspect.";
        fail(`GitHub authentication verification failed.\n${detail}`);
    }
}

/**
 * Warns when no SSH keys are loaded.
 *
 * @param vault - Vault name.
 *
 * @example
 * warnNoKeys(DEFAULT_VAULT);
 */
function warnNoKeys(vault: string): void {
    writeError(`Warning: No keys loaded; ensure ${KEY_TITLE} is in the ${vault} vault.`);
}

/**
 * Writes a line to standard error.
 *
 * @param message - Text to write.
 *
 * @example
 * writeError("failed");
 */
function writeError(message: string): void {
    process.stderr.write(`${message}\n`);
}

/**
 * Writes a line to standard output.
 *
 * @param message - Text to write.
 *
 * @example
 * writeOutput("done");
 */
function writeOutput(message: string): void {
    process.stdout.write(`${message}\n`);
}

interface AgentFailureOptions {
    /** Agent output text. */
    output: string;
}

interface AgentSuccessOptions {
    /** Agent output text. */
    output: string;
    /** SSH key vault. */
    vault: string;
}

interface ArgumentsOptions {
    /** Command-line arguments. */
    arguments: Array<string>;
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

interface SignInOptions {
    /** Resolved reference. */
    reference: string;
}

interface VaultOptions {
    /** SSH key vault. */
    vault: string;
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
