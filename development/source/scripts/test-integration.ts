#!/usr/bin/env bun

import { mkdtemp, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { readCommandArguments, wantsHelp } from "../../../provisioning/source/modules/arguments.ts";
import { runCommand, runOrExit } from "../../../provisioning/source/modules/command.ts";
import {
    type ErrorReport,
    type ListItem,
    type Report,
    type Row,
    writeErrorReport,
    writeInfo,
    writeProgress,
    writeReport,
    writeUsage,
} from "../../../provisioning/source/modules/terminal.ts";

const EXIT_FAILURE = 1;
const EXIT_INTERRUPT = 130;
const EXIT_TERMINATE = 143;

const HELP_STEP: ListItem = {
    command: "test-integration --help",
    kind: "command",
};

const INTEGRATION_TEST_URL = new URL("../tests/integration/", import.meta.url);
const INTEGRATION_TEST_DIRECTORY = fileURLToPath(INTEGRATION_TEST_URL);
const REPOSITORY_URL = new URL("../../../", import.meta.url);
const REPOSITORY_ROOT = fileURLToPath(REPOSITORY_URL);
const MULTIPASS_IMAGE = "26.04";
const VIRTUAL_MACHINE_PREFIX = "provision-integration-";
const PROFILES = ["desktop", "server"];

const IDEMPOTENCE_MARKERS = [
    "already installed",
    "already converged",
    "all files are applied",
    "all tools are installed",
];

const REMOVE_OPTIONS = {
    force: true,
    recursive: true,
};

const USAGE = `Usage: test-integration <command> [profile]

Run integration checks using the local working tree.

Commands:
  container                 Run the Docker check for the server profile.
  virtual-machine <profile>  Run a fresh Multipass check for a profile.

Arguments:
  profile  One of: ${PROFILES.join(", ")}

Options:
  -h, --help  Show this help.`;

let activeVirtualMachineName: null | string = null;
let temporaryDirectory: null | string = null;

/**
 * Runs bootstrap inside the virtual machine.
 *
 * @param name - Virtual machine name.
 * @param profile - Active profile.
 *
 * @returns Combined command output.
 *
 * @throws {Error} When bootstrap fails.
 *
 * @example
 * const output = await bootstrapVirtualMachine("provision-integration-server", "server");
 */
async function bootstrapVirtualMachine(name: string, profile: string): Promise<string> {
    const command = `export PATH="$HOME/.local/bin:$PATH" && MISE_GITHUB_ATTESTATIONS=false MISE_SLSA=false mise -E "${profile}" bootstrap --from "$HOME/provision" --from-dir "$HOME/.dotfiles" --force-dotfiles --save-env --yes`;
    const result = await executeVirtualMachine(name, command);
    ensureSuccess(result, "bootstrap");

    return `${result.stdout}\n${result.stderr}`;
}

/**
 * Checks that the bootstrap rerun reports converged state.
 *
 * @param output - Rerun output.
 *
 * @throws {Error} When the rerun is not idempotent.
 *
 * @example
 * checkIdempotence(output);
 */
function checkIdempotence(output: string): void {
    const missing = IDEMPOTENCE_MARKERS.filter((marker) => !output.includes(marker));
    const hasMissing = missing.length > 0;

    if (hasMissing) {
        const names = missing.join(", ");
        throw new Error(`Bootstrap rerun was not idempotent: missing ${names}`);
    }
}

/**
 * Copies the local working tree into the virtual machine.
 *
 * Multipass snap cannot access /tmp or hidden home directories.
 *
 * @param name - Virtual machine name.
 *
 * @throws {Error} When archiving, transferring, or extracting fails.
 *
 * @example
 * await copyWorkingTree("provision-integration-server");
 */
async function copyWorkingTree(name: string): Promise<void> {
    writeProgress("Copying the working tree...");
    const temporaryParent = homedir();
    const temporaryPrefix = join(temporaryParent, "provision-integration-");
    const directory = await mkdtemp(temporaryPrefix);
    temporaryDirectory = directory;
    const archivePath = join(directory, "provision.tar.gz");

    try {
        const archive = await runCommand({
            commandArguments: [
                "tar",
                "-czf",
                archivePath,
                "--exclude=./.git",
                "--exclude=./node_modules",
                "-C",
                REPOSITORY_ROOT,
                ".",
            ],
        });

        ensureSuccess(archive, "archive");
        const transfer = await runMultipass(["transfer", archivePath, `${name}:/tmp/provision.tar.gz`]);
        ensureSuccess(transfer, "transfer");

        const extract = await executeVirtualMachine(
            name,
            'mkdir -p "$HOME/provision" && tar -xzf /tmp/provision.tar.gz -C "$HOME/provision" && rm -f /tmp/provision.tar.gz && git -C "$HOME/provision" init -q && git -C "$HOME/provision" add -A && git -C "$HOME/provision" -c user.name=tester -c user.email=tester@example.com commit -qm "Local source"',
        );

        ensureSuccess(extract, "extract");
    } finally {
        await removeTemporaryArtifacts();
    }
}

/**
 * Deletes a Multipass virtual machine.
 *
 * @param name - Virtual machine name.
 *
 * @example
 * await deleteVirtualMachine("provision-integration-server");
 */
async function deleteVirtualMachine(name: string): Promise<void> {
    const exists = await virtualMachineExists(name);
    const missing = !exists;

    if (missing) {
        return;
    }

    writeProgress(`Removing \`${name}\`...`);
    await runMultipass(["delete", "--purge", name]);
}

/**
 * Exits when Multipass is unavailable.
 *
 * @example
 * ensureMultipass();
 */
function ensureMultipass(): void {
    const hasMultipass = Bun.which("multipass") !== null;
    const missingMultipass = !hasMultipass;

    if (missingMultipass) {
        exitWithError({
            detail: "Install Multipass, then rerun.",
            message: "Multipass is required.",
            nextSteps: [
                {
                    command: "sudo snap install multipass",
                    kind: "command",
                },
            ],
        });
    }
}

/**
 * Exits when extra arguments are present.
 *
 * @param remaining - Extra command-line arguments.
 *
 * @example
 * ensureNoRemainingArguments([]);
 */
function ensureNoRemainingArguments(remaining: Array<string>): void {
    const hasRemaining = remaining.length > 0;

    if (hasRemaining) {
        const unexpected = remaining.join(" ");

        exitWithError({
            detail: "Provide no arguments for the container check.",
            message: `Unexpected arguments: \`${unexpected}\``,
            nextSteps: [HELP_STEP],
        });
    }
}

/**
 * Throws when a command fails.
 *
 * @param result - Command result.
 * @param label - Step name.
 *
 * @throws {Error} When the command failed.
 *
 * @example
 * ensureSuccess(result, "bootstrap");
 */
function ensureSuccess(result: CommandResult, label: string): void {
    const failed = result.exitCode !== 0;

    if (failed) {
        const message = failedMessage(result, label);
        throw new Error(message);
    }
}

/**
 * Checks that the virtual machine name is unused.
 *
 * @param name - Virtual machine name.
 *
 * @example
 * await ensureVirtualMachineAbsent("provision-integration-server");
 */
async function ensureVirtualMachineAbsent(name: string): Promise<void> {
    const exists = await virtualMachineExists(name);

    if (exists) {
        exitWithError({
            detail: `A virtual machine named \`${name}\` already exists.`,
            message: "Multipass virtual machine already exists.",
            nextSteps: [
                {
                    command: `multipass delete --purge ${name}`,
                    kind: "command",
                },
            ],
        });
    }
}

/**
 * Runs a command inside the virtual machine.
 *
 * @param name - Virtual machine name.
 * @param command - Shell command to run.
 *
 * @returns Command result.
 *
 * @example
 * const result = await executeVirtualMachine("provision-integration-server", "mise --version");
 */
async function executeVirtualMachine(name: string, command: string): Promise<CommandResult> {
    return runMultipass(["exec", name, "--", "bash", "-lc", command]);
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
 * Builds the failure message for a command result.
 *
 * @param result - Command result.
 * @param label - Step name.
 *
 * @returns Failure message.
 *
 * @example
 * const message = failedMessage(result, "bootstrap");
 */
function failedMessage(result: CommandResult, label: string): string {
    const stderr = result.stderr.trim();
    const hasStderr = stderr !== "";
    const output = hasStderr ? stderr : result.stdout.trim();

    return `${label} failed: ${output}`;
}

/**
 * Handles interrupt signals.
 *
 * @example
 * handleInterrupt();
 */
function handleInterrupt(): void {
    void stopVirtualMachine("SIGINT");
}

/**
 * Handles termination signals.
 *
 * @example
 * handleTerminate();
 */
function handleTerminate(): void {
    void stopVirtualMachine("SIGTERM");
}

/**
 * Launches the integration virtual machine.
 *
 * @param name - Virtual machine name.
 *
 * @throws {Error} When launch fails.
 *
 * @example
 * await launchVirtualMachine("provision-integration-server");
 */
async function launchVirtualMachine(name: string): Promise<void> {
    writeProgress(`Launching \`${name}\`...`);

    const commandArguments = [
        "launch",
        MULTIPASS_IMAGE,
        "--name",
        name,
        "--cpus",
        "2",
        "--memory",
        "4G",
        "--disk",
        "20G",
    ];

    const result = await runMultipass(commandArguments);
    ensureSuccess(result, "launch");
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

    const [command, ...remaining] = commandArguments;
    const missingCommand = command === undefined;

    if (missingCommand) {
        exitWithError({
            detail: "Choose `container` or `virtual-machine`.",
            message: "Missing command.",
            nextSteps: [HELP_STEP],
        });
    }

    const containerCommand = command === "container";

    if (containerCommand) {
        ensureNoRemainingArguments(remaining);
        await runContainerCheck();
        return;
    }

    const virtualMachineCommand = command === "virtual-machine";

    if (virtualMachineCommand) {
        const profile = readProfile(remaining);
        ensureMultipass();
        await runVirtualMachineCommand(profile);
        return;
    }

    exitWithError({
        detail: "Choose `container` or `virtual-machine`.",
        message: `Unknown command: \`${command}\``,
        nextSteps: [HELP_STEP],
    });
}

/**
 * Installs prerequisites and mise inside the virtual machine.
 *
 * @param name - Virtual machine name.
 *
 * @throws {Error} When provisioning fails.
 *
 * @example
 * await provisionVirtualMachine("provision-integration-server");
 */
async function provisionVirtualMachine(name: string): Promise<void> {
    writeProgress("Installing prerequisites and mise...");

    const command =
        "sudo apt-get update && sudo apt-get install -y --no-install-recommends ca-certificates curl git tar && curl -fsSL https://mise.run | sh";

    const result = await executeVirtualMachine(name, command);
    ensureSuccess(result, "provision");
}

/**
 * Reads and validates the profile argument.
 *
 * @param commandArguments - Remaining command-line arguments.
 *
 * @returns Valid profile name.
 *
 * @example
 * const profile = readProfile(["server"]);
 */
function readProfile(commandArguments: Array<string>): string {
    const [profile = "", ...remaining] = commandArguments;
    const hasRemaining = remaining.length > 0;
    const expected = PROFILES.map((name) => `\`${name}\``).join(", ");

    if (hasRemaining) {
        const unexpected = remaining.join(" ");

        exitWithError({
            detail: "Provide exactly one profile.",
            message: `Unexpected arguments: \`${unexpected}\``,
            nextSteps: [HELP_STEP],
        });
    }

    const missingProfile = profile === "";

    if (missingProfile) {
        exitWithError({
            detail: `Expected one of: ${expected}.`,
            message: "Missing profile.",
            nextSteps: [HELP_STEP],
        });
    }

    const valid = PROFILES.includes(profile);
    const invalid = !valid;

    if (invalid) {
        exitWithError({
            detail: `Expected one of: ${expected}.`,
            message: `Unknown profile: \`${profile}\``,
            nextSteps: [HELP_STEP],
        });
    }

    return profile;
}

/**
 * Removes local temporary artifacts.
 *
 * @example
 * await removeTemporaryArtifacts();
 */
async function removeTemporaryArtifacts(): Promise<void> {
    const directory = temporaryDirectory;
    temporaryDirectory = null;
    const missing = directory === null;

    if (missing) {
        return;
    }

    await rm(directory, REMOVE_OPTIONS);
}

/**
 * Runs the container integration check.
 *
 * @example
 * await runContainerCheck();
 */
async function runContainerCheck(): Promise<void> {
    writeReport({ title: "Container integration check" });
    writeInfo("");

    await runOrExit({
        commandArguments: [process.execPath, "test", INTEGRATION_TEST_DIRECTORY],
        interactive: true,
    });
}

/**
 * Runs doctor inside the virtual machine.
 *
 * @param name - Virtual machine name.
 *
 * @throws {Error} When doctor fails.
 *
 * @example
 * await runDoctor("provision-integration-server");
 */
async function runDoctor(name: string): Promise<void> {
    writeProgress("Running doctor...");
    const command = `export PATH="$HOME/.local/bin:$PATH" && cd "$HOME/.dotfiles" && mise run doctor`;
    const result = await executeVirtualMachine(name, command);
    ensureSuccess(result, "doctor");
}

/**
 * Runs the Multipass command-line interface.
 *
 * @param commandArguments - Arguments for multipass.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runMultipass(["list"]);
 */
async function runMultipass(commandArguments: Array<string>): Promise<CommandResult> {
    return runCommand({
        commandArguments: ["multipass", ...commandArguments],
    });
}

/**
 * Runs a virtual machine integration check and cleans up.
 *
 * @param profile - Active profile.
 *
 * @example
 * await runVirtualMachineCommand("server");
 */
async function runVirtualMachineCommand(profile: string): Promise<void> {
    const desktop = profile === "desktop";
    const label = desktop ? "Desktop" : "Server";
    const name = `${VIRTUAL_MACHINE_PREFIX}${profile}`;
    writeReport({ title: `${label} virtual machine integration check` });
    writeInfo("");
    await ensureVirtualMachineAbsent(name);
    activeVirtualMachineName = name;
    process.once("SIGINT", handleInterrupt);
    process.once("SIGTERM", handleTerminate);
    let failure: null | string = null;

    try {
        await launchVirtualMachine(name);
        await provisionVirtualMachine(name);
        await copyWorkingTree(name);
        writeProgress("Running bootstrap...");
        await bootstrapVirtualMachine(name, profile);
        await runDoctor(name);
        writeProgress("Rerunning bootstrap...");
        const output = await bootstrapVirtualMachine(name, profile);
        checkIdempotence(output);
        await runDoctor(name);
    } catch (error) {
        const isError = error instanceof Error;
        failure = isError ? error.message : String(error);
    } finally {
        process.off("SIGINT", handleInterrupt);
        process.off("SIGTERM", handleTerminate);
        writeInfo("");
        await removeTemporaryArtifacts();
        await deleteVirtualMachine(name);
        activeVirtualMachineName = null;
    }

    const failed = failure !== null;
    const failureMessage = failure ?? "Check failed.";

    if (failed) {
        writeInfo("");
        exitWithError({ message: failureMessage });
    }

    const rows: Array<Row> = [
        {
            label: "Launch",
            status: "pass",
            value: "Ready",
        },
        {
            label: "Provision",
            status: "pass",
            value: "Complete",
        },
        {
            label: "Working tree",
            status: "pass",
            value: "Copied",
        },
        {
            label: "Bootstrap",
            status: "pass",
            value: "Passed",
        },
        {
            label: "Doctor",
            status: "pass",
            value: "Passed",
        },
        {
            label: "Rerun",
            status: "pass",
            value: "Idempotent",
        },
        {
            label: "Final doctor",
            status: "pass",
            value: "Passed",
        },
    ];

    const report: Report = {
        sections: [
            {
                rows,
                title: "Checks",
            },
        ],
    };

    writeReport(report);
}

/**
 * Deletes artifacts and exits after a signal.
 *
 * @param signal - Received signal.
 *
 * @example
 * await stopVirtualMachine("SIGINT");
 */
async function stopVirtualMachine(signal: NodeJS.Signals): Promise<void> {
    await removeTemporaryArtifacts();
    const name = activeVirtualMachineName;
    const hasName = name !== null;

    if (hasName) {
        await deleteVirtualMachine(name);
    }

    const isInterrupt = signal === "SIGINT";
    const exitCode = isInterrupt ? EXIT_INTERRUPT : EXIT_TERMINATE;
    process.exit(exitCode);
}

/**
 * Checks whether a Multipass virtual machine exists.
 *
 * @param name - Virtual machine name.
 *
 * @returns Whether the virtual machine exists.
 *
 * @example
 * const exists = await virtualMachineExists("provision-integration-server");
 */
async function virtualMachineExists(name: string): Promise<boolean> {
    const result = await runMultipass(["info", name]);
    const exists = result.exitCode === 0;

    return exists;
}

interface CommandResult {
    /** Process exit code. */
    exitCode: number;
    /** Standard error output. */
    stderr: string;
    /** Standard output. */
    stdout: string;
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
