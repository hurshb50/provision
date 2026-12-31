import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { constants } from "node:fs";
import { access, chmod, copyFile, mkdir, mkdtemp, open, readFile, rename, rm } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface, type Interface } from "node:readline";
import { fileURLToPath } from "node:url";

import { Argument, Command } from "commander";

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
    writeWarning,
} from "../../../system/source/modules/terminal.ts";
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
    installerChecklistFor,
    installerInstructionsFor,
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
import {
    buildDiskCreateArguments,
    buildNixBuildArguments,
    buildNixShellArguments,
    buildQemuArguments,
    type Iso,
    isProfile,
    OVMF_CODE_RELATIVE_PATH,
    OVMF_VARS_RELATIVE_PATH,
    type Profile,
    type QemuOptions,
    VM_OVMF_ATTRIBUTE,
    VM_QEMU_ATTRIBUTE,
    vmIso,
} from "../modules/installer.ts";

const EXIT_FAILURE = 1;
const EXIT_INTERRUPT = 130;
const EXIT_TERMINATE = 143;
const BOOT_TIMEOUT_MS = 240000;
const CONNECT_TIMEOUT_MS = 2000;
const POLL_INTERVAL_MS = 2000;
const PROCESS_POLL_INTERVAL_MS = 100;
const CHECKLIST_DEFAULT_INDEX = 0;
const DETAIL_LINE_LIMIT = 10;
const LOG_LINE_LIMIT = 20;
const LOCALHOST = "127.0.0.1";
const NIX_STORE_PREFIX = "/nix/store/";
const PORTABLE_STORE_RELATIVE = ".nix-portable/nix/store";
const REPOSITORY_URL = new URL("../../../", import.meta.url);
const REPOSITORY_ROOT = fileURLToPath(REPOSITORY_URL);
const RESOLVED_REPOSITORY_ROOT = resolve(REPOSITORY_ROOT);
const INSTALLER_FLAKE_PATH = `path:${RESOLVED_REPOSITORY_ROOT}/system`;

const REMOVE_OPTIONS = {
    force: true,
    recursive: true,
};

const QEMU_DESKTOP_OPTIONS = "";
const QEMU_SERVER_OPTIONS = "-display none";
const ARCHIVE_EXCLUDES = ["--exclude=.git", "--exclude=node_modules", "--exclude=.worktrees"];
const INSTALLER_CACHE_DIRECTORY_RELATIVE = ".cache/provision";
const INSTALLER_HOST_COMMANDS = ["curl", "git", "nix"];
const INSTALLER_KVM_ACCESS = constants.R_OK | constants.W_OK;
const INSTALLER_KVM_PATH = "/dev/kvm";
const INSTALLER_VARIABLES_MODE = 0o600;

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

let activeInstallerVm: ChildProcess | null = null;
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
 * Builds the installer VM startup report.
 *
 * @param options - Profile and ISO file name.
 *
 * @returns Startup report.
 *
 * @example
 * const report = buildInstallerReport({ isoFilename: "nixos.iso", profile: "desktop" });
 */
function buildInstallerReport(options: InstallerReportOptions): Report {
    return {
        nextSteps: [
            {
                kind: "text",
                text: "In the VM, connect to the network and run:",
            },
            {
                command: "sudo -i",
                kind: "command",
            },
            {
                command: "export NIX_CONFIG='experimental-features = nix-command flakes'",
                kind: "command",
            },
            {
                command: "flake='git+https://github.com/hurshb50/provision?dir=system'",
                kind: "command",
            },
            {
                command: `nix run "$flake#install" -- ${options.profile}`,
                kind: "command",
            },
            {
                kind: "text",
                text: "After the installer completes, run `sudo reboot` in the VM.",
            },
            {
                kind: "text",
                text: "After the installed system boots, answer the checklist on this terminal.",
            },
        ],
        sections: [
            {
                rows: [
                    {
                        label: "Profile",
                        value: `\`${options.profile}\``,
                    },
                    {
                        label: "ISO",
                        value: `\`${options.isoFilename}\``,
                    },
                    {
                        label: "Disk",
                        value: "60 GiB disposable qcow2",
                    },
                ],
                title: "Installer VM",
            },
        ],
        title: "Installer VM test",
    };
}

/**
 * Builds the profile argument for a subcommand.
 *
 * @returns Commander profile argument.
 *
 * @example
 * const argument = buildProfileArgument();
 */
function buildProfileArgument(): Argument {
    const argument = new Argument("<profile>", "Profile to test.");
    argument.choices(PROFILES);

    return argument;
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
        title: options.title ?? "End-to-end setup",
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

    const installerVm = activeInstallerVm;
    activeInstallerVm = null;
    const installerRunning = installerVm !== null && installerVm.exitCode === null && installerVm.signalCode === null;

    if (installerRunning) {
        killMachine(installerVm);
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
 * Checks for a graphical session for the installer VM.
 *
 * @throws When no graphical session exists.
 *
 * @example
 * ensureInstallerDisplay();
 */
function ensureInstallerDisplay(): void {
    const hasDisplay = (process.env.DISPLAY ?? "") !== "" || (process.env.WAYLAND_DISPLAY ?? "") !== "";
    const noDisplay = !hasDisplay;

    if (noDisplay) {
        throw new Error("The installer VM requires a graphical session.");
    }
}

/**
 * Downloads or reuses the cached installer ISO.
 *
 * @param iso - ISO file name and URL.
 *
 * @returns Cached ISO path.
 *
 * @throws When the download fails.
 *
 * @example
 * const isoPath = await ensureIso(iso);
 */
async function ensureIso(iso: Iso): Promise<string> {
    const homeDirectory = homedir();
    const cacheDirectory = join(homeDirectory, INSTALLER_CACHE_DIRECTORY_RELATIVE);
    await mkdir(cacheDirectory, { recursive: true });
    const isoPath = join(cacheDirectory, iso.filename);
    const cached = await pathExists(isoPath);

    if (cached) {
        writeInfo(`Using cached ISO: ${isoPath}`);

        return isoPath;
    }

    const temporaryPath = `${isoPath}.download`;
    writeProgress(`Downloading ${iso.filename}...`);

    const result = await runCommand({
        commandArguments: ["curl", "-fL", "--progress-bar", "--output", temporaryPath, iso.url],
        interactive: true,
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        await rm(temporaryPath, REMOVE_OPTIONS);

        throw new Error(`Could not download ${iso.url}.`);
    }

    await rename(temporaryPath, isoPath);

    return isoPath;
}

/**
 * Checks KVM access for the installer VM.
 *
 * @throws When `/dev/kvm` is unavailable.
 *
 * @example
 * await ensureKvm();
 */
async function ensureKvm(): Promise<void> {
    try {
        await access(INSTALLER_KVM_PATH, INSTALLER_KVM_ACCESS);
    } catch {
        throw new Error(`KVM is unavailable at ${INSTALLER_KVM_PATH}.`);
    }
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
 * Finds OVMF firmware through Nix.
 *
 * @returns Firmware code and host variables paths.
 *
 * @throws When the OVMF package cannot be built.
 *
 * @example
 * const firmware = await findFirmware();
 */
async function findFirmware(): Promise<FirmwarePaths> {
    const storePath = await resolveNixPackage(VM_OVMF_ATTRIBUTE);
    const codePath = join(storePath, OVMF_CODE_RELATIVE_PATH);
    const nixPortable = await usesNixPortable();
    const hostStorePath = nixPortable ? mapNixPortablePath(storePath) : storePath;
    const variablesPath = join(hostStorePath, OVMF_VARS_RELATIVE_PATH);

    return {
        codePath,
        variablesPath,
    };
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
        await runCli();
    } catch (error) {
        const report: ErrorReport = {
            detail: errorMessage(error),
            message: "VM check failed.",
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
 * Creates the temporary installer VM directory, firmware variables, and disk.
 *
 * @param firmware - Firmware paths.
 *
 * @returns VM disk and variables paths.
 *
 * @throws When disk creation fails.
 *
 * @example
 * const paths = await prepareVm(firmware);
 */
async function prepareVm(firmware: FirmwarePaths): Promise<VmPaths> {
    const homeDirectory = homedir();
    const cacheDirectory = join(homeDirectory, INSTALLER_CACHE_DIRECTORY_RELATIVE);
    await mkdir(cacheDirectory, { recursive: true });
    const directoryPrefix = join(cacheDirectory, "installer-vm-");
    const directory = await mkdtemp(directoryPrefix);
    temporaryDirectory = directory;
    const variablesPath = join(directory, "OVMF_VARS.fd");
    const diskPath = join(directory, "disk.qcow2");
    await copyFile(firmware.variablesPath, variablesPath);
    await chmod(variablesPath, INSTALLER_VARIABLES_MODE);
    const qemuImageArguments = buildDiskCreateArguments(diskPath);

    const commandArguments = buildNixShellArguments({
        commandArguments: qemuImageArguments,
        flakePath: INSTALLER_FLAKE_PATH,
        packageAttribute: VM_QEMU_ATTRIBUTE,
    });

    const result = await runCommand({ commandArguments });
    const failed = result.exitCode !== 0;

    if (failed) {
        const detail = result.stderr.trim();

        throw new Error(`Could not create the VM disk: ${detail}`);
    }

    return {
        diskPath,
        variablesPath,
    };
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
 * Builds a Nix package and returns its store path.
 *
 * @param packageAttribute - Flake package attribute.
 *
 * @returns Store path.
 *
 * @throws When the package cannot be built or resolved.
 *
 * @example
 * const storePath = await resolveNixPackage(VM_OVMF_ATTRIBUTE);
 */
async function resolveNixPackage(packageAttribute: string): Promise<string> {
    const commandArguments = buildNixBuildArguments({
        flakePath: INSTALLER_FLAKE_PATH,
        packageAttribute,
    });

    const result = await runCommand({ commandArguments });
    const failed = result.exitCode !== 0;

    if (failed) {
        throw failureError(`Could not build ${packageAttribute}.`, result);
    }

    const storePath = lastNonEmptyLine(result.stdout);
    const missing = storePath === null;

    if (missing) {
        throw new Error(`Could not resolve ${packageAttribute}.`);
    }

    return storePath;
}

/**
 * Validates a profile argument.
 *
 * @param profile - Profile name.
 *
 * @returns Profile name.
 *
 * @throws When the profile is unknown.
 *
 * @example
 * const profile = resolveProfile("desktop");
 */
function resolveProfile(profile: string): Profile {
    const valid = isProfile(profile);

    if (valid) {
        return profile;
    }

    const profileList = PROFILES.join(", ");

    throw new Error(`Unknown profile: \`${profile}\`. Choose one of: ${profileList}.`);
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
 * Runs the command-line interface.
 *
 * @throws When arguments are invalid or the selected check fails.
 *
 * @example
 * await runCli();
 */
async function runCli(): Promise<void> {
    const program = new Command();
    program.name("test-end-to-end.ts");
    program.description("Run a manual checklist or installer check in a disposable VM.");
    const checklist = program.command("checklist");
    checklist.description("Run the end-to-end checklist.");
    const checklistProfile = buildProfileArgument();
    checklist.addArgument(checklistProfile);

    checklist.action(async (profileArgument: string): Promise<void> => {
        const profile = resolveProfile(profileArgument);
        await runEndToEnd(profile);
    });

    const installer = program.command("installer");
    installer.description("Run the installer flow in a UEFI VM.");
    const installerProfile = buildProfileArgument();
    installer.addArgument(installerProfile);

    installer.action(async (profileArgument: string): Promise<void> => {
        const profile = resolveProfile(profileArgument);
        await runInstallerVm(profile);
    });

    await program.parseAsync();
}

/**
 * Runs the end-to-end workflow.
 *
 * @param profile - Active profile.
 *
 * @example
 * await runEndToEnd("desktop");
 */
async function runEndToEnd(profile: Profile): Promise<void> {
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
    const checklistItems = checklistFor(profile);

    await runManualChecklist({
        items: checklistItems,
        title: "End-to-end results",
    });

    writeSuccess("End-to-end check passed.");
}

/**
 * Runs the installer VM workflow.
 *
 * @param profile - Active profile.
 *
 * @throws When host checks fail or QEMU exits unexpectedly.
 *
 * @example
 * await runInstallerVm("desktop");
 */
async function runInstallerVm(profile: Profile): Promise<void> {
    ensureInstallerDisplay();
    requireCommands(INSTALLER_HOST_COMMANDS);
    await ensureKvm();
    await warnIfDirty();
    writeProgress("Preparing VM dependencies...");
    const firmware = await findFirmware();
    const iso = vmIso();
    const isoPath = await ensureIso(iso);
    const vm = await prepareVm(firmware);

    const report = buildInstallerReport({
        isoFilename: iso.filename,
        profile,
    });

    writeReport(report);

    const liveOptions: QemuOptions = {
        codePath: firmware.codePath,
        diskPath: vm.diskPath,
        isoPath,
        noReboot: true,
        profile,
        variablesPath: vm.variablesPath,
    };

    const liveVm = startInstallerVm(liveOptions);
    const liveExit = await waitForExit(liveVm);
    activeInstallerVm = null;
    const liveFailed = liveExit !== 0;

    if (liveFailed) {
        throw new Error(`Installer VM exited with code ${liveExit}.`);
    }

    writeProgress("Live session ended.");
    await waitForEnter();
    writeProgress("Booting the installed system...");

    const installedOptions: QemuOptions = {
        codePath: firmware.codePath,
        diskPath: vm.diskPath,
        isoPath: null,
        noReboot: false,
        profile,
        variablesPath: vm.variablesPath,
    };

    startInstallerVm(installedOptions);
    const instructions = installerInstructionsFor(profile);
    const checklistItems = installerChecklistFor(profile);

    const setupReport = buildSetupReport({
        instructions,
        rows: [
            {
                label: "Profile",
                value: `\`${profile}\``,
            },
            {
                label: "VM",
                status: "pass",
                value: "Installed disk started",
            },
            {
                label: "Repository",
                status: "pass",
                value: `Cloned to \`${VIRTUAL_MACHINE_REPOSITORY}\``,
            },
        ],
        title: "Installer setup",
    });

    writeReport(setupReport);

    await runManualChecklist({
        items: checklistItems,
        title: "Installer results",
    });

    writeProgress("Closing the installer VM...");
    writeSuccess("Installer VM test finished.");
}

/**
 * Runs a manual checklist interactively.
 *
 * @param options - Checklist items and results title.
 *
 * @throws When any checklist item fails.
 *
 * @example
 * await runManualChecklist({ items, title: "Results" });
 */
async function runManualChecklist(options: ManualChecklistOptions): Promise<void> {
    const reader = createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    const iterator = reader[Symbol.asyncIterator]();

    const results = await runChecklist({
        items: options.items,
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
        title: options.title,
    });

    if (failed) {
        throw new Error("Checklist reported failures.");
    }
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
 * Starts QEMU for the installer VM.
 *
 * @param options - VM paths and profile.
 *
 * @returns QEMU subprocess.
 *
 * @example
 * const machine = startInstallerVm(options);
 */
function startInstallerVm(options: QemuOptions): ChildProcess {
    const qemuArguments = buildQemuArguments(options);

    const commandArguments = buildNixShellArguments({
        commandArguments: qemuArguments,
        flakePath: INSTALLER_FLAKE_PATH,
        packageAttribute: VM_QEMU_ATTRIBUTE,
    });

    const [command, ...remaining] = commandArguments;

    const machine = spawn(command ?? "nix", remaining, {
        detached: true,
        stdio: ["ignore", "inherit", "inherit"],
    });

    activeInstallerVm = machine;

    return machine;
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
 * Waits for the user to confirm the next installer VM boot phase.
 *
 * @throws When standard input closes.
 *
 * @example
 * await waitForEnter();
 */
async function waitForEnter(): Promise<void> {
    const reader = createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    const iterator = reader[Symbol.asyncIterator]();
    reader.setPrompt("Press Enter to boot the installed disk, or Ctrl+C to stop: ");
    reader.prompt();
    const result = await iterator.next();
    closeReader(reader);
    const closed = result.done === true;

    if (closed) {
        throw new Error("Installer VM test cancelled.");
    }
}

/**
 * Waits for a child process to exit.
 *
 * @param machine - Child process.
 *
 * @returns Exit code.
 *
 * @example
 * const exitCode = await waitForExit(machine);
 */
async function waitForExit(machine: ChildProcess): Promise<number> {
    const exited = machine.exitCode !== null || machine.signalCode !== null;

    if (exited) {
        return machine.exitCode ?? EXIT_FAILURE;
    }

    await Bun.sleep(PROCESS_POLL_INTERVAL_MS);

    return waitForExit(machine);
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

/**
 * Warns when local changes are not pushed to GitHub.
 *
 * @example
 * await warnIfDirty();
 */
async function warnIfDirty(): Promise<void> {
    const result = await runCommand({
        commandArguments: ["git", "--no-optional-locks", "status", "--porcelain"],
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        return;
    }

    const dirty = result.stdout.trim() !== "";

    if (dirty) {
        writeWarning("Working tree has uncommitted changes.");
        writeWarning("The installer VM fetches from GitHub; commit and push the changes first.");
    }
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

interface FirmwarePaths {
    /** OVMF code firmware path. */
    codePath: string;
    /** OVMF variables firmware path. */
    variablesPath: string;
}

interface InstallerReportOptions {
    /** ISO file name. */
    isoFilename: string;
    /** Active profile. */
    profile: Profile;
}

interface ManualChecklistOptions {
    /** Checklist items. */
    items: Array<string>;
    /** Results report title. */
    title: string;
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
    /** Optional report title. */
    title?: string;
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

interface VmPaths {
    /** Disposable disk image path. */
    diskPath: string;
    /** Writable OVMF variables path. */
    variablesPath: string;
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
