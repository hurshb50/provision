#!/usr/bin/env bun

import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface, type Interface } from "node:readline";

import {
    type Disk,
    formatCommandArguments,
    isProfile,
    parseBlockDevices,
    parseDiskChoice,
    partitionCommandArguments,
    partitionPaths,
    type Profile,
} from "../modules/install-nixos.ts";
import {
    type ErrorReport,
    type ListItem,
    type Report,
    writeErrorReport,
    writeInfo,
    writeProgress,
    writeReport,
    writeUsage,
    writeWarning,
} from "../modules/terminal.ts";

const ARGUMENT_OFFSET = 2;
const BOOT_MOUNT_PATH = "/mnt/boot";
const DEFAULT_REPOSITORY_URL = "https://github.com/hurshb50/provision.git";
const EXIT_FAILURE = 1;
const HELP_FLAGS = new Set(["--help", "-h"]);

const HELP_STEP: ListItem = {
    command: "install-nixos --help",
    kind: "command",
};

const INSTALL_DIRECTORY = "/mnt/home/hursh/provision";
const INSTALLED_REPOSITORY = "/home/hursh/provision";
const MOUNT_POINT = "/mnt";
const PARTITION_WAIT_ATTEMPTS = 50;
const PARTITION_WAIT_INTERVAL_MS = 200;
const REPOSITORY_URL_ENV = "PROVISION_REPOSITORY_URL";

const REQUIRED_COMMANDS = [
    "git",
    "lsblk",
    "mkfs.ext4",
    "mkfs.fat",
    "mount",
    "mountpoint",
    "nixos-enter",
    "nixos-generate-config",
    "nixos-install",
    "partprobe",
    "sgdisk",
    "sync",
];

const USAGE = `Usage: install-nixos <desktop|server>

Install NixOS from the provision flake in a live NixOS environment.

Arguments:
  desktop|server  Profile to install.

Environment:
  PROVISION_REPOSITORY_URL  Override the repository URL.

Options:
  -h, --help  Show this help.`;

/**
 * Reads a line from an interactive prompt.
 *
 * @param session - Prompt session.
 * @param prompt - Prompt text.
 *
 * @returns Trimmed user input.
 *
 * @example
 * const answer = await ask(session, "Continue? ");
 */
async function ask(session: PromptSession, prompt: string): Promise<string> {
    session.reader.setPrompt(prompt);
    session.reader.prompt();
    const result = await session.iterator.next();
    const closed = result.done === true;

    if (closed) {
        throw new Error("Installer input closed.");
    }

    return result.value;
}

/**
 * Reads a valid disk selection interactively.
 *
 * @param session - Prompt session.
 * @param disks - Available disks.
 *
 * @returns Selected disk.
 *
 * @example
 * const disk = await askForDisk(session, disks);
 */
async function askForDisk(session: PromptSession, disks: Array<Disk>): Promise<Disk> {
    const answer = await ask(session, "Select a disk number: ");

    const selected = parseDiskChoice({
        disks,
        input: answer,
    });

    const valid = selected !== undefined;

    if (valid) {
        return selected;
    }

    writeWarning("Enter a valid disk number.");

    return askForDisk(session, disks);
}

/**
 * Builds the completion report.
 *
 * @param options - Installed profile and disk path.
 *
 * @returns Completion report.
 *
 * @example
 * const report = buildCompletionReport({ diskPath: "/dev/sda", profile: "desktop" });
 */
function buildCompletionReport(options: CompletionReportOptions): Report {
    return {
        nextSteps: [
            {
                command: "sudo reboot",
                kind: "command",
            },
            {
                kind: "text",
                text: "Sign in to 1Password manually.",
            },
            {
                command: `setup-authentication ${options.profile}`,
                kind: "command",
            },
        ],
        sections: [
            {
                rows: [
                    {
                        label: "Profile",
                        status: "pass",
                        value: options.profile,
                    },
                    {
                        label: "Disk",
                        status: "pass",
                        value: options.diskPath,
                    },
                    {
                        label: "Repository",
                        status: "pass",
                        value: INSTALLED_REPOSITORY,
                    },
                ],
                title: "Installed",
            },
        ],
        title: "NixOS installed",
    };
}

/**
 * Clones the repository into the target home directory.
 *
 * @param repositoryUrl - Repository URL to clone.
 *
 * @example
 * await cloneRepository(repositoryUrl);
 */
async function cloneRepository(repositoryUrl: string): Promise<void> {
    writeProgress("Cloning repository...");
    const homeDirectory = join(MOUNT_POINT, "home", "hursh");
    await mkdir(homeDirectory, { recursive: true });

    await runOrFail({
        commandArguments: ["git", "clone", repositoryUrl, INSTALL_DIRECTORY],
    });
}

/**
 * Builds failure details from a command result.
 *
 * @param result - Command result.
 *
 * @returns Output text or exit code description.
 *
 * @example
 * const detail = commandDetail(result);
 */
function commandDetail(result: CommandResult): string {
    const output = [result.stderr.trim(), result.stdout.trim()].filter((line) => line !== "");
    const text = output.join("\n");
    const empty = text === "";

    if (empty) {
        return `Exit code ${result.exitCode}.`;
    }

    return text;
}

/**
 * Builds a command result from an execution error.
 *
 * @param error - Thrown error.
 *
 * @returns Failure result.
 *
 * @example
 * const result = commandFailure(error);
 */
function commandFailure(error: unknown): CommandResult {
    const isError = error instanceof Error;
    const message = isError ? error.message : String(error);

    return {
        exitCode: EXIT_FAILURE,
        stderr: message,
        stdout: "",
    };
}

/**
 * Confirms the selected disk for erasure.
 *
 * @param session - Prompt session.
 * @param disk - Selected disk.
 *
 * @returns Confirmed disk.
 *
 * @example
 * const disk = await confirmDisk(session, selected);
 */
async function confirmDisk(session: PromptSession, disk: Disk): Promise<Disk> {
    writeWarning(`This will erase ${disk.path}.`);
    const confirmation = await ask(session, `Type ${disk.path} to confirm: `);
    const confirmed = confirmation.trim() === disk.path;
    const cancelled = !confirmed;

    if (cancelled) {
        fail({
            detail: "The disk confirmation did not match.",
            message: "Installation cancelled.",
        });
    }

    return disk;
}

/**
 * Ensures a disk is not mounted.
 *
 * @param diskPath - Disk device path.
 *
 * @example
 * await ensureDiskUnmounted("/dev/sda");
 */
async function ensureDiskUnmounted(diskPath: string): Promise<void> {
    const result = await runCommand({
        commandArguments: ["lsblk", "--noheadings", "--output", "MOUNTPOINTS", diskPath],
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        const detail = commandDetail(result);

        fail({
            detail,
            message: `Could not inspect \`${diskPath}\`.`,
        });
    }

    const mounted = result.stdout.trim() !== "";

    if (mounted) {
        fail({
            detail: "Deactivate swap, unmount its partitions, and rerun.",
            message: `Disk \`${diskPath}\` is in use.`,
        });
    }
}

/**
 * Checks the host environment.
 *
 * @example
 * await ensureEnvironment();
 */
async function ensureEnvironment(): Promise<void> {
    const supportedPlatform = process.platform === "linux";
    const supportedArchitecture = process.arch === "x64";
    const supported = supportedPlatform && supportedArchitecture;
    const unsupported = !supported;

    if (unsupported) {
        fail({
            detail: "Run the installer on x86_64-linux.",
            message: "Unsupported host.",
        });
    }

    const uid = process.getuid?.();
    const root = uid === 0;
    const nonRoot = !root;

    if (nonRoot) {
        fail({
            detail: "Run the installer with `sudo`.",
            message: "Root privileges are required.",
        });
    }

    const efiAvailable = await pathExists("/sys/firmware/efi");
    const efiMissing = !efiAvailable;

    if (efiMissing) {
        fail({
            detail: "This installer creates a UEFI systemd-boot installation.",
            message: "UEFI firmware is required.",
        });
    }

    requireCommands(REQUIRED_COMMANDS);
}

/**
 * Ensures `/mnt` is available as an install target.
 *
 * @example
 * await ensureMountPointAvailable();
 */
async function ensureMountPointAvailable(): Promise<void> {
    await mkdir(MOUNT_POINT, { recursive: true });

    const result = await runCommand({
        commandArguments: ["mountpoint", "-q", MOUNT_POINT],
    });

    const mounted = result.exitCode === 0;

    if (mounted) {
        fail({
            detail: "Unmount `/mnt` and rerun.",
            message: "`/mnt` is already a mount point.",
        });
    }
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
 * Finishes repository ownership and user password setup.
 *
 * @example
 * await finalizeInstallation();
 */
async function finalizeInstallation(): Promise<void> {
    writeProgress("Setting repository ownership...");

    await runOrFail({
        commandArguments: ["nixos-enter", "--root", MOUNT_POINT, "-c", `chown -R hursh:hursh ${INSTALLED_REPOSITORY}`],
    });

    writeProgress("Set the hursh password.");

    await runOrFail({
        commandArguments: ["nixos-enter", "--root", MOUNT_POINT, "-c", "passwd hursh"],
        interactive: true,
    });

    await runOrFail({
        commandArguments: ["sync"],
    });
}

/**
 * Formats a command for display.
 *
 * @param commandArguments - Command and arguments.
 *
 * @returns Command text.
 *
 * @example
 * const text = formatCommand(["nixos-install", "--flake", "value"]);
 */
function formatCommand(commandArguments: Array<string>): string {
    return commandArguments.join(" ");
}

/**
 * Formats a disk for display.
 *
 * @param disk - Disk to format.
 *
 * @returns Readable disk description.
 *
 * @example
 * const label = formatDisk(disk);
 */
function formatDisk(disk: Disk): string {
    const details = [disk.size, disk.model, disk.transport].filter((value) => value !== "");
    const suffix = details.join(", ");
    const hasDetails = suffix !== "";

    if (hasDetails) {
        return `${disk.path} (${suffix})`;
    }

    return disk.path;
}

/**
 * Installs the selected profile from the cloned flake.
 *
 * @param profile - Profile to install.
 *
 * @example
 * await installNixos("desktop");
 */
async function installNixos(profile: Profile): Promise<void> {
    writeProgress("Installing NixOS. This can take a while...");
    const flakeReference = `${INSTALL_DIRECTORY}/system#${profile}`;

    await runOrFail({
        commandArguments: ["nixos-install", "--flake", flakeReference, "--no-root-password"],
        interactive: true,
    });
}

/**
 * Checks whether a command is missing from `PATH`.
 *
 * @param command - Command name.
 *
 * @returns True when the command is missing.
 *
 * @example
 * const missing = isCommandMissing("git");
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
 * Lists available block disks.
 *
 * @returns Disk entries.
 *
 * @example
 * const disks = await listDisks();
 */
async function listDisks(): Promise<Array<Disk>> {
    const result = await runCommand({
        commandArguments: ["lsblk", "--json", "--nodeps", "--output", "NAME,SIZE,MODEL,TYPE,TRAN"],
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        const detail = commandDetail(result);

        fail({
            detail,
            message: "Could not list disks.",
        });
    }

    const disks = parseBlockDevices(result.stdout);
    const empty = disks.length === 0;

    if (empty) {
        fail({
            message: "No disks found.",
        });
    }

    return disks;
}

/**
 * Runs the installer command-line interface.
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

    const profile = parseProfileArguments(commandArguments);
    await ensureEnvironment();
    await ensureMountPointAvailable();
    const repositoryUrl = process.env[REPOSITORY_URL_ENV] ?? DEFAULT_REPOSITORY_URL;
    const disk = await selectDisk();
    await ensureDiskUnmounted(disk.path);
    await partitionDisk(disk.path);
    await prepareFilesystems(disk.path);
    await cloneRepository(repositoryUrl);
    await writeHardwareConfiguration(profile);
    await installNixos(profile);
    await finalizeInstallation();

    const report = buildCompletionReport({
        diskPath: disk.path,
        profile,
    });

    writeReport(report);
}

/**
 * Parses and validates the profile argument.
 *
 * @param commandArguments - Command-line arguments.
 *
 * @returns Selected profile.
 *
 * @example
 * const profile = parseProfileArguments(["desktop"]);
 */
function parseProfileArguments(commandArguments: Array<string>): Profile {
    const [profile, ...remaining] = commandArguments;
    const missingProfile = profile === undefined;

    if (missingProfile) {
        fail({
            detail: "Choose `desktop` or `server`.",
            message: "Missing profile.",
            nextSteps: [HELP_STEP],
        });
    }

    const extraArguments = remaining.length > 0;

    if (extraArguments) {
        const extra = remaining.join(" ");

        fail({
            detail: "Provide one profile.",
            message: `Unexpected arguments: \`${extra}\``,
            nextSteps: [HELP_STEP],
        });
    }

    const validProfile = isProfile(profile);

    if (validProfile) {
        return profile;
    }

    return fail({
        detail: "Choose `desktop` or `server`.",
        message: `Unknown profile: \`${profile}\``,
        nextSteps: [HELP_STEP],
    });
}

/**
 * Partitions the selected disk.
 *
 * @param diskPath - Disk device path.
 *
 * @example
 * await partitionDisk("/dev/sda");
 */
async function partitionDisk(diskPath: string): Promise<void> {
    writeProgress(`Partitioning ${diskPath}...`);
    const commands = partitionCommandArguments(diskPath);
    await runSequence(commands);

    await runOrFail({
        commandArguments: ["partprobe", diskPath],
    });

    await waitForPartitions(diskPath);
}

/**
 * Checks whether a path exists.
 *
 * @param path - Filesystem path.
 *
 * @returns True when the path exists.
 *
 * @example
 * const exists = await pathExists("/mnt");
 */
async function pathExists(path: string): Promise<boolean> {
    try {
        await access(path);

        return true;
    } catch {
        return false;
    }
}

/**
 * Formats and mounts the target filesystems.
 *
 * @param diskPath - Disk device path.
 *
 * @example
 * await prepareFilesystems("/dev/sda");
 */
async function prepareFilesystems(diskPath: string): Promise<void> {
    writeProgress("Formatting partitions...");
    const commands = formatCommandArguments(diskPath);
    await runSequence(commands);
    writeProgress("Mounting target...");
    const paths = partitionPaths(diskPath);

    await runOrFail({
        commandArguments: ["mount", "-t", "ext4", paths.root, MOUNT_POINT],
    });

    await mkdir(BOOT_MOUNT_PATH, { recursive: true });

    await runOrFail({
        commandArguments: ["mount", "-t", "vfat", paths.esp, BOOT_MOUNT_PATH],
    });
}

/**
 * Exits when a required command is unavailable.
 *
 * @param commands - Commands that must exist on `PATH`.
 *
 * @example
 * requireCommands(["git"]);
 */
function requireCommands(commands: Array<string>): void {
    const missing = commands.filter((command) => isCommandMissing(command));
    const hasMissing = missing.length > 0;

    if (hasMissing) {
        const names = missing.map((command) => `\`${command}\``).join(", ");

        fail({
            detail: "Install the missing tools and rerun.",
            message: `Missing required commands: ${names}`,
        });
    }
}

/**
 * Runs a command and captures its streams.
 *
 * @param commandArguments - Command and arguments.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runCapturedCommand(["true"]);
 */
async function runCapturedCommand(commandArguments: Array<string>): Promise<CommandResult> {
    try {
        const childProcess = Bun.spawn(commandArguments, {
            stderr: "pipe",
            stdin: "ignore",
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
    } catch (error) {
        return commandFailure(error);
    }
}

/**
 * Runs a command and captures or inherits its streams.
 *
 * @param options - Command options.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runCommand({ commandArguments: ["true"] });
 */
async function runCommand(options: CommandOptions): Promise<CommandResult> {
    const interactive = options.interactive === true;

    if (interactive) {
        return runInteractiveCommand(options.commandArguments);
    }

    return runCapturedCommand(options.commandArguments);
}

/**
 * Runs a command with inherited terminal streams.
 *
 * @param commandArguments - Command and arguments.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runInteractiveCommand(["true"]);
 */
async function runInteractiveCommand(commandArguments: Array<string>): Promise<CommandResult> {
    try {
        const childProcess = Bun.spawn(commandArguments, {
            stderr: "inherit",
            stdin: "inherit",
            stdout: "inherit",
        });

        const exitCode = await childProcess.exited;

        return {
            exitCode,
            stderr: "",
            stdout: "",
        };
    } catch (error) {
        return commandFailure(error);
    }
}

/**
 * Runs a command and exits when it fails.
 *
 * @param options - Command options.
 *
 * @example
 * await runOrFail({ commandArguments: ["true"] });
 */
async function runOrFail(options: CommandOptions): Promise<void> {
    const result = await runCommand(options);
    const succeeded = result.exitCode === 0;

    if (succeeded) {
        return;
    }

    const detail = commandDetail(result);
    const command = formatCommand(options.commandArguments);
    const message = `Command failed: \`${command}\``;

    fail({
        detail,
        message,
    });
}

/**
 * Runs commands in order and exits when one fails.
 *
 * @param commands - Commands to execute.
 *
 * @example
 * await runSequence([["true"]]);
 */
async function runSequence(commands: Array<Array<string>>): Promise<void> {
    const [commandArguments, ...remaining] = commands;
    const done = commandArguments === undefined;

    if (done) {
        return;
    }

    await runOrFail({
        commandArguments,
    });

    await runSequence(remaining);
}

/**
 * Selects and confirms the target disk.
 *
 * @returns Confirmed disk.
 *
 * @example
 * const disk = await selectDisk();
 */
async function selectDisk(): Promise<Disk> {
    const disks = await listDisks();
    writeInfo("");
    writeWarning("Do not select the USB device you booted from.");
    writeInfo("Available disks:");
    const lines = disks.map((disk, index) => `  ${index + 1}. ${formatDisk(disk)}`);
    const list = lines.join("\n");
    writeInfo(list);

    const reader = createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    const iterator = reader[Symbol.asyncIterator]();

    const session = {
        iterator,
        reader,
    };

    const selected = await askForDisk(session, disks);
    const confirmed = await confirmDisk(session, selected);
    reader.close();

    return confirmed;
}

/**
 * Waits for one partition check attempt.
 *
 * @param options - Disk path and remaining attempts.
 *
 * @example
 * await waitForPartitionAttempt({ attemptsRemaining: 1, diskPath: "/dev/sda" });
 */
async function waitForPartitionAttempt(options: WaitForPartitionOptions): Promise<void> {
    const paths = partitionPaths(options.diskPath);
    const espAvailable = await pathExists(paths.esp);
    const rootAvailable = await pathExists(paths.root);
    const ready = espAvailable && rootAvailable;

    if (ready) {
        return;
    }

    const attemptsRemaining = options.attemptsRemaining - 1;
    const exhausted = attemptsRemaining === 0;

    if (exhausted) {
        fail({
            detail: `Expected \`${paths.esp}\` and \`${paths.root}\`.`,
            message: "Partitions did not appear.",
        });
    }

    await Bun.sleep(PARTITION_WAIT_INTERVAL_MS);

    await waitForPartitionAttempt({
        attemptsRemaining,
        diskPath: options.diskPath,
    });
}

/**
 * Waits for the new partition device nodes.
 *
 * @param diskPath - Disk device path.
 *
 * @example
 * await waitForPartitions("/dev/sda");
 */
async function waitForPartitions(diskPath: string): Promise<void> {
    await waitForPartitionAttempt({
        attemptsRemaining: PARTITION_WAIT_ATTEMPTS,
        diskPath,
    });
}

/**
 * Writes the generated hardware configuration into the repository.
 *
 * @param profile - Active profile.
 *
 * @example
 * await writeHardwareConfiguration("desktop");
 */
async function writeHardwareConfiguration(profile: Profile): Promise<void> {
    writeProgress("Generating hardware configuration...");

    const result = await runCommand({
        commandArguments: ["nixos-generate-config", "--root", MOUNT_POINT, "--show-hardware-config"],
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        const detail = commandDetail(result);

        fail({
            detail,
            message: "Could not generate the hardware configuration.",
        });
    }

    const contents = result.stdout.trim();
    const empty = contents === "";

    if (empty) {
        fail({
            message: "The hardware configuration is empty.",
        });
    }

    const hardwarePath = join(INSTALL_DIRECTORY, "system/source/hosts", `${profile}-hardware.nix`);
    await writeFile(hardwarePath, `${contents}\n`, "utf8");
}

interface CommandOptions {
    /** Command and arguments to execute. */
    commandArguments: Array<string>;
    /** Whether to inherit terminal streams. */
    interactive?: boolean;
}

interface CommandResult {
    /** Process exit code. */
    exitCode: number;
    /** Standard error output. */
    stderr: string;
    /** Standard output. */
    stdout: string;
}

interface CompletionReportOptions {
    /** Installed disk device path. */
    diskPath: string;
    /** Installed profile. */
    profile: Profile;
}

interface PromptSession {
    /** Async line iterator. */
    iterator: AsyncIterableIterator<string>;
    /** Input reader. */
    reader: Interface;
}

interface WaitForPartitionOptions {
    /** Remaining check attempts. */
    attemptsRemaining: number;
    /** Disk device path. */
    diskPath: string;
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
