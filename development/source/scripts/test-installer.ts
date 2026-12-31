#!/usr/bin/env bun

import { constants } from "node:fs";
import { access, chmod, copyFile, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

import {
    type ErrorReport,
    type Report,
    writeErrorReport,
    writeInfo,
    writeProgress,
    writeReport,
    writeSuccess,
    writeUsage,
    writeWarning,
} from "../../../system/source/modules/terminal.ts";
import { readCommandArguments, wantsHelp } from "../modules/arguments.ts";
import { requireCommands, runCommand } from "../modules/command.ts";
import { pathExists } from "../modules/files.ts";
import {
    buildDiskCreateArguments,
    buildQemuArguments,
    type Iso,
    isoForProfile,
    isProfile,
    type Profile,
    PROFILES,
    type QemuOptions,
} from "../modules/installer.ts";

const CACHE_DIRECTORY_RELATIVE = ".cache/provision";
const EXIT_FAILURE = 1;
const EXIT_INTERRUPT = 130;
const EXIT_TERMINATE = 143;
const HOST_COMMANDS = ["curl", "git", "qemu-img", "qemu-system-x86_64"];
const KVM_ACCESS = constants.R_OK | constants.W_OK;
const KVM_PATH = "/dev/kvm";

const REMOVE_OPTIONS = {
    force: true,
    recursive: true,
};

const TEMPORARY_DIRECTORY = tmpdir();
const TEMPORARY_PREFIX = join(TEMPORARY_DIRECTORY, "provision-installer-");
const VARIABLES_MODE = 0o600;

const USAGE = `Usage: bun source/scripts/test-installer.ts <profile>

Run the manual installer flow in a disposable UEFI VM.

Arguments:
  profile  One of: ${PROFILES.join(", ")}

Options:
  -h, --help  Show this help.`;

const FIRMWARE_CANDIDATES: Array<FirmwarePaths> = [
    {
        codePath: "/usr/share/OVMF/OVMF_CODE_4M.fd",
        variablesPath: "/usr/share/OVMF/OVMF_VARS_4M.fd",
    },
    {
        codePath: "/usr/share/OVMF/OVMF_CODE.fd",
        variablesPath: "/usr/share/OVMF/OVMF_VARS.fd",
    },
    {
        codePath: "/usr/share/edk2/x64/OVMF_CODE.4m.fd",
        variablesPath: "/usr/share/edk2/x64/OVMF_VARS.4m.fd",
    },
    {
        codePath: "/usr/share/edk2-ovmf/x64/OVMF_CODE.fd",
        variablesPath: "/usr/share/edk2-ovmf/x64/OVMF_VARS.fd",
    },
];

let activeVirtualMachine: null | VirtualMachine = null;
let cleaned = false;
let temporaryDirectory: null | string = null;

/**
 * Builds the VM startup report.
 *
 * @param options - Profile and ISO file name.
 *
 * @returns Startup report.
 *
 * @example
 * const report = buildVmReport({ isoFilename: "nixos.iso", profile: "desktop" });
 */
function buildVmReport(options: VmReportOptions): Report {
    const installCommand = `sudo nix run github:hurshb50/provision#install -- ${options.profile}`;

    return {
        nextSteps: [
            {
                kind: "text",
                text: "In the VM, connect to the network and run:",
            },
            {
                command: installCommand,
                kind: "command",
            },
            {
                kind: "text",
                text: "After the installer completes, run `sudo reboot` in the VM.",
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
                        value: "30 GiB disposable qcow2",
                    },
                ],
                title: "Installer VM",
            },
        ],
        title: "Installer VM test",
    };
}

/**
 * Stops the VM and removes temporary files.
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
    const machineRunning = machine !== null && machine.exitCode === null;

    if (machineRunning) {
        machine.kill("SIGKILL");
    }

    const directory = temporaryDirectory;
    temporaryDirectory = null;
    const hasDirectory = directory !== null;

    if (hasDirectory) {
        await rm(directory, REMOVE_OPTIONS);
    }
}

/**
 * Checks for a graphical session.
 *
 * @throws When no graphical session exists.
 *
 * @example
 * ensureDisplay();
 */
function ensureDisplay(): void {
    const hasDisplay = (process.env.DISPLAY ?? "") !== "" || (process.env.WAYLAND_DISPLAY ?? "") !== "";
    const noDisplay = !hasDisplay;

    if (noDisplay) {
        throw new Error("The installer VM requires a graphical session.");
    }
}

/**
 * Downloads or reuses the cached ISO.
 *
 * @param iso - ISO file name and URL.
 *
 * @returns Cached ISO path.
 *
 * @throws When the download fails.
 *
 * @example
 * const path = await ensureIso(iso);
 */
async function ensureIso(iso: Iso): Promise<string> {
    const homeDirectory = homedir();
    const cacheDirectory = join(homeDirectory, CACHE_DIRECTORY_RELATIVE);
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
 * Checks KVM access.
 *
 * @throws When `/dev/kvm` is unavailable.
 *
 * @example
 * await ensureKvm();
 */
async function ensureKvm(): Promise<void> {
    try {
        await access(KVM_PATH, KVM_ACCESS);
    } catch {
        throw new Error(`KVM is unavailable at ${KVM_PATH}.`);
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
 * Finds an OVMF firmware pair.
 *
 * @returns Firmware code and variables paths.
 *
 * @throws When no firmware pair is installed.
 *
 * @example
 * const firmware = await findFirmware();
 */
async function findFirmware(): Promise<FirmwarePaths> {
    const firmware = await firstAvailableFirmware(FIRMWARE_CANDIDATES);
    const missing = firmware === undefined;

    if (missing) {
        throw new Error("OVMF firmware was not found. Install it with `sudo apt install ovmf` and rerun.");
    }

    return firmware;
}

/**
 * Checks whether all files in a firmware pair exist.
 *
 * @param firmware - Firmware paths.
 *
 * @returns True when both files exist.
 *
 * @example
 * const exists = await firmwareExists(firmware);
 */
async function firmwareExists(firmware: FirmwarePaths): Promise<boolean> {
    const codeExists = await pathExists(firmware.codePath);
    const variablesExist = await pathExists(firmware.variablesPath);

    return codeExists && variablesExist;
}

/**
 * Returns the first installed firmware pair.
 *
 * @param candidates - Firmware candidates.
 *
 * @returns Firmware paths, or undefined.
 *
 * @example
 * const firmware = await firstAvailableFirmware(candidates);
 */
async function firstAvailableFirmware(candidates: Array<FirmwarePaths>): Promise<FirmwarePaths | undefined> {
    const [firmware, ...remaining] = candidates;
    const done = firmware === undefined;

    if (done) {
        return undefined;
    }

    const exists = await firmwareExists(firmware);

    if (exists) {
        return firmware;
    }

    return firstAvailableFirmware(remaining);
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
 * Runs the installer VM command-line interface.
 *
 * @example
 * await main();
 */
async function main(): Promise<void> {
    registerSignalHandlers();

    try {
        await run();
    } catch (error) {
        const report: ErrorReport = {
            detail: errorMessage(error),
            message: "Installer VM test failed.",
        };

        writeErrorReport(report);
        process.exitCode = EXIT_FAILURE;
    } finally {
        await cleanup();
    }
}

/**
 * Creates the temporary VM directory, firmware variables, and disk.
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
    const directory = await mkdtemp(TEMPORARY_PREFIX);
    temporaryDirectory = directory;
    const variablesPath = join(directory, "OVMF_VARS.fd");
    const diskPath = join(directory, "disk.qcow2");
    await copyFile(firmware.variablesPath, variablesPath);
    await chmod(variablesPath, VARIABLES_MODE);
    const commandArguments = buildDiskCreateArguments(diskPath);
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
function resolveProfile(commandArguments: Array<string>): Profile {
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

    const valid = isProfile(argument);

    if (valid) {
        return argument;
    }

    throw new Error(`Unknown profile: \`${argument}\`. Choose one of: ${profileList}.`);
}

/**
 * Runs the installer VM workflow.
 *
 * @throws When host checks fail or QEMU exits unexpectedly.
 *
 * @example
 * await run();
 */
async function run(): Promise<void> {
    const commandArguments = readCommandArguments();
    const help = wantsHelp(commandArguments);

    if (help) {
        writeUsage(USAGE);

        return;
    }

    const profile = resolveProfile(commandArguments);
    ensureDisplay();
    requireCommands(HOST_COMMANDS);
    await ensureKvm();
    await warnIfDirty();
    const firmware = await findFirmware();
    const iso = isoForProfile(profile);
    const isoPath = await ensureIso(iso);
    const vm = await prepareVm(firmware);

    const report = buildVmReport({
        isoFilename: iso.filename,
        profile,
    });

    writeReport(report);

    const liveOptions: QemuOptions = {
        codePath: firmware.codePath,
        diskPath: vm.diskPath,
        isoPath,
        profile,
        variablesPath: vm.variablesPath,
    };

    const liveExit = await runVirtualMachine(liveOptions);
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
        profile,
        variablesPath: vm.variablesPath,
    };

    const installedExit = await runVirtualMachine(installedOptions);
    const installedFailed = installedExit !== 0;

    if (installedFailed) {
        throw new Error(`Installed VM exited with code ${installedExit}.`);
    }

    writeSuccess("Installer VM test finished.");
}

/**
 * Runs QEMU with inherited terminal streams.
 *
 * @param options - VM paths and profile.
 *
 * @returns QEMU exit code.
 *
 * @example
 * const exitCode = await runVirtualMachine(options);
 */
async function runVirtualMachine(options: QemuOptions): Promise<number> {
    const commandArguments = buildQemuArguments(options);

    const machine = Bun.spawn(commandArguments, {
        stderr: "inherit",
        stdin: "ignore",
        stdout: "inherit",
    });

    activeVirtualMachine = machine;
    const exitCode = await machine.exited;
    activeVirtualMachine = null;

    return exitCode;
}

/**
 * Waits for the user to confirm the next boot phase.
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
    reader.close();
    const closed = result.done === true;

    if (closed) {
        throw new Error("Installer VM test cancelled.");
    }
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

interface FirmwarePaths {
    /** OVMF code firmware path. */
    codePath: string;
    /** OVMF variables firmware path. */
    variablesPath: string;
}

interface VmPaths {
    /** Disposable disk image path. */
    diskPath: string;
    /** Writable OVMF variables path. */
    variablesPath: string;
}

interface VmReportOptions {
    /** ISO file name. */
    isoFilename: string;
    /** Active profile. */
    profile: Profile;
}

type VirtualMachine = ReturnType<typeof Bun.spawn>;

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
