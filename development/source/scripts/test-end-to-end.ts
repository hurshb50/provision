import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, open, readFile, rm } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface, type Interface } from "node:readline";
import { fileURLToPath } from "node:url";

import {
    type Capabilities,
    detectCapabilities,
    type ErrorReport,
    formatLegend,
    formatPrompt,
    type LegendEntry,
    type ListItem,
    type Report,
    type Row,
    type Status,
    writeErrorReport,
    writeInfo,
    writeProgress,
    writeReport,
    writeSectionHeading,
    writeSuccess,
    writeUsage,
    writeWarning,
} from "../../../system/source/modules/terminal.ts";
import { readCommandArguments, wantsHelp } from "../modules/arguments.ts";
import { requireCommands, runCommand } from "../modules/command.ts";
import {
    buildEndToEndVirtualMachineExpression,
    buildRunnerEnvironment,
    buildSshArguments,
    type ChecklistAnswer,
    checklistFor,
    type ChecklistResult,
    DEFAULT_USERNAME,
    formatSshCommand,
    instructionsFor,
    isDesktopProfile,
    parseChecklistAnswer,
    type Precheck,
    prechecksFor,
    PROFILES,
    SSH_PORT,
    VIRTUAL_MACHINE_REPOSITORY,
} from "../modules/end-to-end.ts";
import { pathExists } from "../modules/files.ts";

const EXIT_FAILURE = 1;
const EXIT_INTERRUPT = 130;
const EXIT_TERMINATE = 143;
const BOOT_TIMEOUT_MS = 240000;
const CONNECT_TIMEOUT_MS = 2000;
const POLL_INTERVAL_MS = 2000;
const CHECKLIST_DEFAULT_INDEX = 0;
const DETAIL_LINE_LIMIT = 10;
const LOG_LINE_LIMIT = 20;
const LOCALHOST = "127.0.0.1";
const NIX_STORE_PREFIX = "/nix/store/";
const PORTABLE_STORE_RELATIVE = ".nix-portable/nix/store";
const REPOSITORY_URL = new URL("../../../", import.meta.url);
const REPOSITORY_ROOT = fileURLToPath(REPOSITORY_URL);

const REMOVE_OPTIONS = {
    force: true,
    recursive: true,
};

const QEMU_DESKTOP_OPTIONS = "";
const QEMU_SERVER_OPTIONS = "-display none";
const ARCHIVE_EXCLUDES = ["--exclude=.git", "--exclude=node_modules", "--exclude=.worktrees"];

const USAGE = `Usage: bun source/scripts/test-end-to-end.ts <profile>

Run a manual end-to-end check in a disposable NixOS VM.

Arguments:
  profile  One of: ${PROFILES.join(", ")}

Options:
  -h, --help  Show this help.`;

const CHECKLIST_LEGEND: Array<LegendEntry> = [
    {
        key: "y",
        label: "pass",
        status: "pass",
    },
    {
        key: "n",
        label: "fail",
        status: "fail",
    },
    {
        key: "s",
        label: "skip",
    },
];

let activeVirtualMachine: ChildProcess | null = null;
let temporaryDirectory: null | string = null;
let cleaned = false;

/**
 * Recursively asks checklist items.
 *
 * @param options - Checklist state.
 *
 * @returns Completed results.
 *
 * @example
 * const results = await askChecklistItem(state);
 */
async function askChecklistItem(options: ChecklistState): Promise<Array<ChecklistResult>> {
    const item = options.items[options.index];
    const done = item === undefined;

    if (done) {
        return options.results;
    }

    const prompt = formatPrompt(options.index, item, options.capabilities);

    const answer = await askQuestion({
        iterator: options.iterator,
        prompt,
        reader: options.reader,
    });

    const parsed = parseChecklistAnswer(answer);
    const invalid = parsed === null;

    if (invalid) {
        writeWarning("Answer `y`, `n`, or `s`.");

        return askChecklistItem(options);
    }

    return askChecklistItem({
        ...options,
        index: options.index + 1,
        results: [
            ...options.results,
            {
                answer: parsed,
                item,
            },
        ],
    });
}

/**
 * Writes one line from the checklist input.
 *
 * @param options - Reader and prompt text.
 *
 * @returns Answer text.
 *
 * @example
 * const answer = await askQuestion({ reader, prompt: "Continue? " });
 */
async function askQuestion(options: AskQuestionOptions): Promise<string> {
    options.reader.setPrompt(options.prompt);
    options.reader.prompt();
    const result = await options.iterator.next();
    const closed = result.done === true;

    if (closed) {
        throw new Error("Checklist input closed.");
    }

    return result.value;
}

/**
 * Builds a checklist results report.
 *
 * @param results - Checklist answers.
 *
 * @returns Report rows.
 *
 * @example
 * const rows = buildChecklistRows(results);
 */
function buildChecklistRows(results: Array<ChecklistResult>): Array<Row> {
    const entries = results.map((result, index) => ({
        answer: result.answer,
        index,
        item: result.item,
    }));

    return entries.map((entry) => ({
        details: [entry.item],
        label: `Check ${entry.index + 1}`,
        status: statusForAnswer(entry.answer),
        value: valueForAnswer(entry.answer),
    }));
}

/**
 * Builds a setup report.
 *
 * @param options - Report rows and instructions.
 *
 * @returns Report content.
 *
 * @example
 * const report = buildSetupReport({ instructions, rows });
 */
function buildSetupReport(options: SetupReportOptions): Report {
    const items: Array<ListItem> = options.instructions.map((text) => ({
        kind: "text",
        text,
    }));

    return {
        sections: [
            {
                rows: options.rows,
                title: "Checks",
            },
            {
                lists: [
                    {
                        items,
                        ordered: true,
                    },
                ],
                title: "Instructions",
            },
        ],
        title: "End-to-end setup",
    };
}

/**
 * Builds the disposable VM.
 *
 * @param options - Profile and public key.
 *
 * @returns VM store path.
 *
 * @example
 * const outPath = await buildVirtualMachine(options);
 */
async function buildVirtualMachine(options: BuildVmOptions): Promise<string> {
    writeProgress(`Building \`${options.profile}\` VM...`);

    const expression = buildEndToEndVirtualMachineExpression({
        profile: options.profile,
        publicKey: options.publicKey,
        repositoryRoot: REPOSITORY_ROOT,
    });

    const result = await runRepositoryCommand({
        commandArguments: [
            "nix",
            "--extra-experimental-features",
            "nix-command flakes",
            "build",
            "--impure",
            "--no-link",
            "--print-out-paths",
            "--expr",
            expression,
        ],
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        throw failureError("VM build failed.", result);
    }

    const outPath = lastNonEmptyLine(result.stdout);
    const missing = outPath === null;

    if (missing) {
        throw new Error("VM build produced no output path.");
    }

    return outPath;
}

/**
 * Removes temporary resources.
 *
 * @example
 * await cleanup();
 */
async function cleanup(): Promise<void> {
    const alreadyCleaned = cleaned;

    if (alreadyCleaned) {
        return;
    }

    cleaned = true;
    const machine = activeVirtualMachine;
    activeVirtualMachine = null;
    const machineRunning = machine !== null && machine.exitCode === null && machine.signalCode === null;

    if (machineRunning) {
        killMachine(machine);
    }

    const directory = temporaryDirectory;
    temporaryDirectory = null;
    const hasDirectory = directory !== null;

    if (hasDirectory) {
        await rm(directory, REMOVE_OPTIONS);
    }
}

/**
 * Closes the checklist reader.
 *
 * @param reader - Input reader.
 *
 * @example
 * closeReader(reader);
 */
function closeReader(reader: Interface): void {
    reader.close();
}

/**
 * Copies the repository into the VM.
 *
 * @param options - Connection details.
 *
 * @example
 * await copyRepository(options);
 */
async function copyRepository(options: SshOptions): Promise<void> {
    const archivePath = join(temporaryDirectory ?? "", "provision.tar.gz");

    const archiveResult = await runCommand({
        commandArguments: ["tar", "-C", REPOSITORY_ROOT, "-czf", archivePath, ...ARCHIVE_EXCLUDES, "."],
    });

    const archiveFailed = archiveResult.exitCode !== 0;

    if (archiveFailed) {
        throw failureError("Could not archive the repository.", archiveResult);
    }

    const remoteArchive = `/home/${options.username}/provision.tar.gz`;
    const port = String(options.port);

    const scpResult = await runCommand({
        commandArguments: [
            "scp",
            "-o",
            "StrictHostKeyChecking=no",
            "-o",
            "UserKnownHostsFile=/dev/null",
            "-o",
            "LogLevel=ERROR",
            "-i",
            options.identityPath,
            "-P",
            port,
            archivePath,
            `${options.username}@${LOCALHOST}:${remoteArchive}`,
        ],
    });

    const scpFailed = scpResult.exitCode !== 0;

    if (scpFailed) {
        throw failureError("Could not copy the repository into the VM.", scpResult);
    }

    const extractResult = await runSshCommand({
        command: `rm -rf ~/workspaces && mkdir -p ${VIRTUAL_MACHINE_REPOSITORY} && tar -xzf ${remoteArchive} -C ${VIRTUAL_MACHINE_REPOSITORY} && rm ${remoteArchive}`,
        identityPath: options.identityPath,
        port: options.port,
        username: options.username,
    });

    const extractFailed = extractResult.exitCode !== 0;

    if (extractFailed) {
        throw failureError("Could not extract the repository in the VM.", extractResult);
    }
}

/**
 * Checks that git reports a clean working tree.
 *
 * @example
 * await ensureCleanRepository();
 */
async function ensureCleanRepository(): Promise<void> {
    const allowDirty = process.env.PROVISION_ALLOW_DIRTY === "1";

    if (allowDirty) {
        return;
    }

    const environment = {
        ...process.env,
        GIT_OPTIONAL_LOCKS: "0",
    };

    const result = await runRepositoryCommand({
        commandArguments: ["git", "status", "--porcelain"],
        environment,
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        throw failureError("Could not inspect the git working tree.", result);
    }

    const dirty = result.stdout.trim() !== "";

    if (dirty) {
        throw new Error("The git working tree is dirty. Commit or stash changes before running.");
    }
}

/**
 * Checks for a graphical session on desktop runs.
 *
 * @param profile - Active profile.
 *
 * @throws When a desktop run has no graphical session.
 *
 * @example
 * ensureDisplay("desktop");
 */
function ensureDisplay(profile: string): void {
    const desktop = isDesktopProfile(profile);
    const server = !desktop;

    if (server) {
        return;
    }

    const hasDisplay = (process.env.DISPLAY ?? "") !== "" || (process.env.WAYLAND_DISPLAY ?? "") !== "";
    const noDisplay = !hasDisplay;

    if (noDisplay) {
        throw new Error("The desktop end-to-end check requires a graphical session.");
    }
}

/**
 * Checks required host tools.
 *
 * @example
 * ensureHostCommands();
 */
function ensureHostCommands(): void {
    requireCommands(["git", "nix", "scp", "ssh", "ssh-keygen", "tar"]);
}

/**
 * Converts an error value to text.
 *
 * @param error - Thrown value.
 *
 * @returns Error message.
 *
 * @example
 * const text = errorMessage(new Error("failed"));
 */
function errorMessage(error: unknown): string {
    const isError = error instanceof Error;

    if (isError) {
        return error.message;
    }

    return String(error);
}

/**
 * Builds failure detail text.
 *
 * @param result - Command result.
 *
 * @returns Joined failure output.
 *
 * @example
 * const text = failureDetail(result);
 */
function failureDetail(result: CommandResult): string {
    const lines = summarizeOutput(result);

    return lines.join("\n");
}

/**
 * Builds an error with command failure detail.
 *
 * @param message - Error summary.
 * @param result - Failed command result.
 *
 * @returns Error with failure output.
 *
 * @example
 * const error = failureError("Command failed.", result);
 */
function failureError(message: string, result: CommandResult): Error {
    const detail = failureDetail(result);

    return new Error(`${message}\n${detail}`);
}

/**
 * Finds an available local TCP port.
 *
 * @returns Available port number.
 *
 * @example
 * const port = await findAvailablePort();
 */
async function findAvailablePort(): Promise<number> {
    const server = createServer();
    server.listen(0, LOCALHOST);
    await once(server, "listening");
    const address = server.address();
    const usable = address !== null && typeof address !== "string";
    const unusable = !usable;

    if (unusable) {
        server.close();
        throw new Error("Could not determine an available port.");
    }

    const port = address.port;
    server.close();
    await once(server, "close");

    return port;
}

/**
 * Generates a temporary SSH key pair.
 *
 * @param options - Temporary directory.
 *
 * @returns Key paths and public key text.
 *
 * @example
 * const key = await generateTestKey({ directory });
 */
async function generateTestKey(options: DirectoryOptions): Promise<TestKey> {
    const privateKeyPath = join(options.directory, "test-key");
    const publicKeyPath = `${privateKeyPath}.pub`;

    const result = await runCommand({
        commandArguments: ["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", privateKeyPath],
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        throw failureError("Could not generate the test SSH key.", result);
    }

    const publicKeyText = await readFile(publicKeyPath, "utf8");
    const publicKey = publicKeyText.trim();

    return {
        privateKeyPath,
        publicKey,
    };
}

/**
 * Handles process termination signals.
 *
 * @param exitCode - Process exit code.
 *
 * @example
 * await handleSignal(130);
 */
async function handleSignal(exitCode: number): Promise<never> {
    await cleanup();
    process.exit(exitCode);
}

/**
 * Checks whether a local TCP port accepts connections.
 *
 * @param options - Host and port.
 *
 * @returns True when the port is open.
 *
 * @example
 * const open = await isPortOpen({ host: "127.0.0.1", port: 2222 });
 */
async function isPortOpen(options: PortOptions): Promise<boolean> {
    const socket = createConnection(options);
    const signal = AbortSignal.timeout(CONNECT_TIMEOUT_MS);

    try {
        await once(socket, "connect", { signal });

        return true;
    } catch {
        return false;
    } finally {
        socket.destroy();
    }
}

/**
 * Kills a VM process group.
 *
 * @param machine - VM child process.
 *
 * @example
 * killMachine(machine);
 */
function killMachine(machine: ChildProcess): void {
    const pid = machine.pid;
    const missingPid = pid === undefined;

    if (missingPid) {
        machine.kill("SIGKILL");
        return;
    }

    try {
        process.kill(-pid, "SIGKILL");
    } catch {
        machine.kill("SIGKILL");
    }
}

/**
 * Returns the last non-empty line of text.
 *
 * @param text - Multiline text.
 *
 * @returns Last non-empty line, or null.
 *
 * @example
 * const path = lastNonEmptyLine(output);
 */
function lastNonEmptyLine(text: string): null | string {
    const lines = text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");

    const index = lines.length - 1;
    const last = lines[index] ?? null;

    return last;
}

/**
 * Runs the command-line interface.
 *
 * @example
 * await main();
 */
async function main(): Promise<void> {
    registerSignalHandlers();

    try {
        await runEndToEnd();
    } catch (error) {
        const report: ErrorReport = {
            detail: errorMessage(error),
            message: "End-to-end check failed.",
        };

        writeErrorReport(report);
        process.exitCode = EXIT_FAILURE;
    } finally {
        await cleanup();
    }
}

/**
 * Maps a Nix store path into the nix-portable store.
 *
 * @param storePath - Virtual Nix store path.
 *
 * @returns Host path in the nix-portable store.
 *
 * @example
 * const hostPath = mapNixPortablePath("/nix/store/example");
 */
function mapNixPortablePath(storePath: string): string {
    const homeDirectory = homedir();
    const portableStorePath = join(homeDirectory, PORTABLE_STORE_RELATIVE);
    const relativePath = storePath.slice(NIX_STORE_PREFIX.length);

    return join(portableStorePath, relativePath);
}

/**
 * Reads the tail of the VM log.
 *
 * @param logPath - VM log path.
 *
 * @returns Log tail text.
 *
 * @example
 * const tail = await readLogTail(logPath);
 */
async function readLogTail(logPath: string): Promise<string> {
    const exists = await pathExists(logPath);
    const missing = !exists;

    if (missing) {
        return "";
    }

    const text = await readFile(logPath, "utf8");

    return text.split("\n").slice(-LOG_LINE_LIMIT).join("\n");
}

/**
 * Registers termination handlers.
 *
 * @example
 * registerSignalHandlers();
 */
function registerSignalHandlers(): void {
    process.once("SIGINT", () => {
        void handleSignal(EXIT_INTERRUPT);
    });

    process.once("SIGTERM", () => {
        void handleSignal(EXIT_TERMINATE);
    });
}

/**
 * Reads the selected profile argument.
 *
 * @param commandArguments - Command-line arguments.
 *
 * @returns Profile name.
 *
 * @throws When the profile is missing, unknown, or extra arguments exist.
 *
 * @example
 * const profile = resolveProfile(["desktop"]);
 */
function resolveProfile(commandArguments: Array<string>): string {
    const [argument, ...remaining] = commandArguments;
    const extra = remaining.length > 0;
    const profileList = PROFILES.join(", ");

    if (extra) {
        const unexpected = remaining.join(" ");

        throw new Error(`Unexpected arguments: ${unexpected}`);
    }

    const missing = argument === undefined;

    if (missing) {
        throw new Error(`Missing profile. Choose one of: ${profileList}.`);
    }

    const valid = PROFILES.includes(argument);
    const invalid = !valid;

    if (invalid) {
        throw new Error(`Unknown profile: \`${argument}\`. Choose one of: ${profileList}.`);
    }

    return argument;
}

/**
 * Runs the interactive checklist.
 *
 * @param options - Items and reader.
 *
 * @returns Checklist results.
 *
 * @example
 * const results = await runChecklist({ items, reader });
 */
async function runChecklist(options: ChecklistOptions): Promise<Array<ChecklistResult>> {
    const capabilities = detectCapabilities(process.stdout, process.env);
    const legend = formatLegend(CHECKLIST_LEGEND, capabilities);
    writeSectionHeading("Manual checklist");
    writeInfo(legend);
    writeInfo("");

    const results = await askChecklistItem({
        capabilities,
        index: CHECKLIST_DEFAULT_INDEX,
        items: options.items,
        iterator: options.iterator,
        reader: options.reader,
        results: [],
    });

    closeReader(options.reader);

    return results;
}

/**
 * Runs the end-to-end workflow.
 *
 * @example
 * await runEndToEnd();
 */
async function runEndToEnd(): Promise<void> {
    const commandArguments = readCommandArguments();
    const help = wantsHelp(commandArguments);

    if (help) {
        writeUsage(USAGE);
        return;
    }

    const profile = resolveProfile(commandArguments);
    ensureDisplay(profile);
    ensureHostCommands();
    await ensureCleanRepository();
    const nixPortable = await usesNixPortable();
    const baseDirectory = tmpdir();
    const directoryPrefix = join(baseDirectory, "provision-end-to-end-");
    const directory = await mkdtemp(directoryPrefix);
    temporaryDirectory = directory;
    const key = await generateTestKey({ directory });
    const port = await findAvailablePort();

    const outPath = await buildVirtualMachine({
        profile,
        publicKey: key.publicKey,
    });

    const runnerName = `run-${profile}-vm`;
    const runnerPath = join(outPath, "bin", runnerName);
    const visibleRunnerPath = nixPortable ? mapNixPortablePath(runnerPath) : runnerPath;
    const hasRunner = await pathExists(visibleRunnerPath);
    const missing = !hasRunner;

    if (missing) {
        throw new Error(`VM runner is missing: ${runnerPath}`);
    }

    const diskImage = join(directory, `${profile}.qcow2`);
    const sharedDirectory = join(directory, "shared");
    await mkdir(sharedDirectory, { recursive: true });
    const runnerCommand = nixPortable ? "nix" : runnerPath;
    const runnerArguments = nixPortable ? ["shell", outPath, "-c", runnerName] : [];

    const machine = await startVirtualMachine({
        directory,
        diskImage,
        port,
        profile,
        runnerArguments,
        runnerCommand,
        sharedDirectory,
    });

    await waitForVm({
        identityPath: key.privateKeyPath,
        logPath: machine.logPath,
        port,
        process: machine.process,
        username: DEFAULT_USERNAME,
    });

    const checks = prechecksFor(profile);

    const precheckRows = await runPrechecks({
        checks,
        identityPath: key.privateKeyPath,
        port,
        username: DEFAULT_USERNAME,
    });

    const failedPrecheck = precheckRows.some((row) => row.status === "fail");

    if (failedPrecheck) {
        writeReport({
            sections: [
                {
                    rows: precheckRows,
                    title: "Prechecks",
                },
            ],
            title: "End-to-end setup",
        });

        throw new Error("Automated VM prechecks failed.");
    }

    await copyRepository({
        identityPath: key.privateKeyPath,
        port,
        username: DEFAULT_USERNAME,
    });

    const sshCommand = formatSshCommand({
        identityPath: key.privateKeyPath,
        port,
        username: DEFAULT_USERNAME,
    });

    const instructions = instructionsFor({
        profile,
        sshCommand,
    });

    const setupRows: Array<Row> = [
        {
            label: "Host tools",
            status: "pass",
            value: "Ready",
        },
        {
            label: "SSH",
            status: "pass",
            value: "Connected",
        },
        {
            label: "Profile",
            value: `\`${profile}\``,
        },
        {
            label: "Repository",
            status: "pass",
            value: `Copied to \`${VIRTUAL_MACHINE_REPOSITORY}\``,
        },
        ...precheckRows,
    ];

    const setupReport = buildSetupReport({
        instructions,
        rows: setupRows,
    });

    writeReport(setupReport);

    const reader = createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    const iterator = reader[Symbol.asyncIterator]();
    const items = checklistFor(profile);

    const results = await runChecklist({
        items,
        iterator,
        reader,
    });

    const rows = buildChecklistRows(results);
    const failed = results.some((result) => result.answer === "fail");

    writeReport({
        sections: [
            {
                rows,
                title: "Checklist",
            },
        ],
        title: "End-to-end results",
    });

    if (failed) {
        throw new Error("Checklist reported failures.");
    }

    writeSuccess("End-to-end check passed.");
}

/**
 * Runs a single precheck.
 *
 * @param options - Check and connection details.
 *
 * @returns Result row.
 *
 * @example
 * const row = await runPrecheckCheck(options);
 */
async function runPrecheckCheck(options: PrecheckCheckOptions): Promise<Row> {
    const result = await runSshCommand({
        command: options.check.command,
        identityPath: options.identityPath,
        port: options.port,
        username: options.username,
    });

    const expected = options.check.expected;
    const wrongOutput = expected !== undefined && result.stdout.trim() !== expected;
    const failed = result.exitCode !== 0 || wrongOutput;

    const row: Row = {
        label: options.check.label,
        status: failed ? "fail" : "pass",
        value: failed ? "Failed" : "Passed",
    };

    const passed = !failed;

    if (passed) {
        return row;
    }

    return {
        ...row,
        details: summarizeOutput(result),
    };
}

/**
 * Recursively runs one precheck.
 *
 * @param options - Precheck state.
 *
 * @returns Result rows.
 *
 * @example
 * const rows = await runPrecheckItem(state);
 */
async function runPrecheckItem(options: PrecheckState): Promise<Array<Row>> {
    const check = options.checks[options.index];
    const done = check === undefined;

    if (done) {
        return options.rows;
    }

    const row = await runPrecheckCheck({
        check,
        identityPath: options.identityPath,
        port: options.port,
        username: options.username,
    });

    return runPrecheckItem({
        ...options,
        index: options.index + 1,
        rows: [...options.rows, row],
    });
}

/**
 * Runs automated SSH prechecks.
 *
 * @param options - Checks and connection details.
 *
 * @returns Result rows.
 *
 * @example
 * const rows = await runPrechecks(options);
 */
async function runPrechecks(options: PrecheckOptions): Promise<Array<Row>> {
    return runPrecheckItem({
        ...options,
        index: 0,
        rows: [],
    });
}

/**
 * Runs a command from the repository root.
 *
 * @param options - Command and environment.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runRepositoryCommand(options);
 */
async function runRepositoryCommand(options: RepositoryCommandOptions): Promise<CommandResult> {
    const shellScript = 'cd "$1" && shift && exec "$@"';
    const commandArguments = ["sh", "-c", shellScript, "sh", REPOSITORY_ROOT, ...options.commandArguments];

    return runCommand({
        commandArguments,
        environment: options.environment ?? process.env,
    });
}

/**
 * Runs an SSH command against the disposable VM.
 *
 * @param options - SSH command options.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runSshCommand(options);
 */
async function runSshCommand(options: SshRunOptions): Promise<CommandResult> {
    const commandArguments = buildSshArguments({
        command: options.command,
        identityPath: options.identityPath,
        port: options.port,
        username: options.username,
    });

    return runCommand({ commandArguments });
}

/**
 * Starts the VM runner process.
 *
 * @param options - Runner and environment details.
 *
 * @returns Child process and log path.
 *
 * @example
 * const machine = await startVirtualMachine(options);
 */
async function startVirtualMachine(options: StartVmOptions): Promise<RunningVm> {
    const logPath = join(options.directory, "vm.log");
    const logHandle = await open(logPath, "w");
    const desktop = isDesktopProfile(options.profile);
    const qemuOptions = desktop ? QEMU_DESKTOP_OPTIONS : QEMU_SERVER_OPTIONS;

    const environment = {
        ...process.env,
        ...buildRunnerEnvironment({
            diskImage: options.diskImage,
            networkOptions: `hostfwd=tcp:${LOCALHOST}:${options.port}-:${SSH_PORT}`,
            qemuOptions,
            sharedDirectory: options.sharedDirectory,
            temporaryDirectory: options.directory,
        }),
    };

    const child = spawn(options.runnerCommand, options.runnerArguments, {
        detached: true,
        env: environment,
        stdio: ["ignore", logHandle.fd, logHandle.fd],
    });

    await logHandle.close();
    activeVirtualMachine = child;

    return {
        logPath,
        process: child,
    };
}

/**
 * Maps a checklist answer to a status.
 *
 * @param answer - Checklist answer.
 *
 * @returns Row status.
 *
 * @example
 * const status = statusForAnswer("pass");
 */
function statusForAnswer(answer: ChecklistAnswer): Status {
    const failed = answer === "fail";

    if (failed) {
        return "fail";
    }

    const skipped = answer === "skip";

    if (skipped) {
        return "warn";
    }

    return "pass";
}

/**
 * Captures command failure output.
 *
 * @param result - Command result.
 *
 * @returns Failure detail lines.
 *
 * @example
 * const lines = summarizeOutput(result);
 */
function summarizeOutput(result: CommandResult): Array<string> {
    const combined = `${result.stdout}\n${result.stderr}`;
    const output = combined.trim();
    const empty = output === "";

    if (empty) {
        return [`Exit code ${result.exitCode}.`];
    }

    return output.split("\n").slice(-DETAIL_LINE_LIMIT);
}

/**
 * Checks whether nix-portable is being used.
 *
 * @returns True when Nix runs through nix-portable.
 *
 * @example
 * const portable = await usesNixPortable();
 */
async function usesNixPortable(): Promise<boolean> {
    const nixStore = await pathExists(NIX_STORE_PREFIX);
    const homeDirectory = homedir();
    const portableStorePath = join(homeDirectory, PORTABLE_STORE_RELATIVE);
    const portableStore = await pathExists(portableStorePath);
    const missingNixStore = !nixStore;

    return missingNixStore && portableStore;
}

/**
 * Maps a checklist answer to display text.
 *
 * @param answer - Checklist answer.
 *
 * @returns Display text.
 *
 * @example
 * const value = valueForAnswer("pass");
 */
function valueForAnswer(answer: ChecklistAnswer): string {
    const failed = answer === "fail";

    if (failed) {
        return "Failed";
    }

    const skipped = answer === "skip";

    if (skipped) {
        return "Skipped";
    }

    return "Passed";
}

/**
 * Recursively waits for SSH and Home Manager activation.
 *
 * @param options - Wait state.
 *
 * @example
 * await waitForSsh(options);
 */
async function waitForSsh(options: SshWaitOptions): Promise<void> {
    const expired = Date.now() > options.deadline;
    const exited = options.process.exitCode !== null || options.process.signalCode !== null;

    if (exited) {
        const logTail = await readLogTail(options.logPath);

        throw new Error(`VM exited before SSH was ready.\n${logTail}`);
    }

    if (expired) {
        const logTail = await readLogTail(options.logPath);

        throw new Error(`Timed out waiting for SSH.\n${logTail}`);
    }

    const service = `home-manager-${options.username}.service`;

    const result = await runSshCommand({
        command: `systemctl is-active --quiet ${service}`,
        identityPath: options.identityPath,
        port: options.port,
        username: options.username,
    });

    const ready = result.exitCode === 0;
    const waiting = !ready;

    if (waiting) {
        await Bun.sleep(POLL_INTERVAL_MS);
        await waitForSsh(options);
    }
}

/**
 * Recursively waits for the VM port.
 *
 * @param options - Wait state.
 *
 * @example
 * await waitForTcp(options);
 */
async function waitForTcp(options: TcpWaitOptions): Promise<void> {
    const expired = Date.now() > options.deadline;
    const exited = options.process.exitCode !== null || options.process.signalCode !== null;

    if (exited) {
        const logTail = await readLogTail(options.logPath);

        throw new Error(`VM exited before SSH was ready.\n${logTail}`);
    }

    if (expired) {
        const logTail = await readLogTail(options.logPath);

        throw new Error(`Timed out waiting for the VM port.\n${logTail}`);
    }

    const portOpen = await isPortOpen({
        host: options.host,
        port: options.port,
    });

    const waiting = !portOpen;

    if (waiting) {
        await Bun.sleep(POLL_INTERVAL_MS);
        await waitForTcp(options);
    }
}

/**
 * Waits for the VM SSH service and Home Manager activation.
 *
 * @param options - Connection and timeout details.
 *
 * @example
 * await waitForVm(options);
 */
async function waitForVm(options: WaitVmOptions): Promise<void> {
    const deadline = Date.now() + BOOT_TIMEOUT_MS;

    await waitForTcp({
        deadline,
        host: LOCALHOST,
        logPath: options.logPath,
        port: options.port,
        process: options.process,
    });

    await waitForSsh({
        deadline,
        identityPath: options.identityPath,
        logPath: options.logPath,
        port: options.port,
        process: options.process,
        username: options.username,
    });
}

interface AskQuestionOptions {
    /** Async line iterator. */
    iterator: AsyncIterableIterator<string>;
    /** Prompt text. */
    prompt: string;
    /** Input reader. */
    reader: Interface;
}

interface BuildVmOptions {
    /** Active profile. */
    profile: string;
    /** SSH public key. */
    publicKey: string;
}

interface ChecklistOptions {
    /** Checklist items. */
    items: Array<string>;
    /** Async line iterator. */
    iterator: AsyncIterableIterator<string>;
    /** Input reader. */
    reader: Interface;
}

interface ChecklistState {
    /** Terminal capabilities. */
    capabilities: Capabilities;
    /** Current item index. */
    index: number;
    /** Checklist items. */
    items: Array<string>;
    /** Async line iterator. */
    iterator: AsyncIterableIterator<string>;
    /** Input reader. */
    reader: Interface;
    /** Collected results. */
    results: Array<ChecklistResult>;
}

interface CommandResult {
    /** Process exit code. */
    exitCode: number;
    /** Standard error output. */
    stderr: string;
    /** Standard output. */
    stdout: string;
}

interface DirectoryOptions {
    /** Temporary directory. */
    directory: string;
}

interface PortOptions {
    /** Host address. */
    host: string;
    /** Port number. */
    port: number;
}

interface PrecheckCheckOptions {
    /** Check definition. */
    check: Precheck;
    /** SSH identity path. */
    identityPath: string;
    /** Forwarded SSH port. */
    port: number;
    /** Remote username. */
    username: string;
}

interface PrecheckOptions {
    /** Checks to run. */
    checks: Array<Precheck>;
    /** SSH identity path. */
    identityPath: string;
    /** Forwarded SSH port. */
    port: number;
    /** Remote username. */
    username: string;
}

interface PrecheckState extends PrecheckOptions {
    /** Current check index. */
    index: number;
    /** Collected rows. */
    rows: Array<Row>;
}

interface RepositoryCommandOptions {
    /** Command and arguments. */
    commandArguments: Array<string>;
    /** Optional environment. */
    environment?: Record<string, string | undefined>;
}

interface RunningVm {
    /** VM log path. */
    logPath: string;
    /** QEMU child process. */
    process: ChildProcess;
}

interface SetupReportOptions {
    /** Ordered instructions. */
    instructions: Array<string>;
    /** Setup rows. */
    rows: Array<Row>;
}

interface SshOptions {
    /** SSH identity path. */
    identityPath: string;
    /** Forwarded SSH port. */
    port: number;
    /** Remote username. */
    username: string;
}

interface SshRunOptions extends SshOptions {
    /** Remote command. */
    command: string;
}

interface SshWaitOptions extends SshOptions {
    /** Wait deadline. */
    deadline: number;
    /** VM log path. */
    logPath: string;
    /** QEMU child process. */
    process: ChildProcess;
}

interface StartVmOptions {
    /** Temporary directory. */
    directory: string;
    /** Disk image path. */
    diskImage: string;
    /** Forwarded SSH port. */
    port: number;
    /** Active profile. */
    profile: string;
    /** VM runner arguments. */
    runnerArguments: Array<string>;
    /** VM runner command. */
    runnerCommand: string;
    /** Shared directory path. */
    sharedDirectory: string;
}

interface TcpWaitOptions {
    /** Wait deadline. */
    deadline: number;
    /** Host address. */
    host: string;
    /** VM log path. */
    logPath: string;
    /** Port number. */
    port: number;
    /** QEMU child process. */
    process: ChildProcess;
}

interface TestKey {
    /** Private key path. */
    privateKeyPath: string;
    /** Public key text. */
    publicKey: string;
}

interface WaitVmOptions {
    /** SSH identity path. */
    identityPath: string;
    /** VM log path. */
    logPath: string;
    /** Forwarded SSH port. */
    port: number;
    /** QEMU child process. */
    process: ChildProcess;
    /** Remote username. */
    username: string;
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
