#!/usr/bin/env bun

import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { readCommandArguments, wantsHelp } from "../../../provisioning/source/modules/arguments.ts";
import { runCommand } from "../../../provisioning/source/modules/command.ts";
import { pathExists } from "../../../provisioning/source/modules/files.ts";
import {
    type Capabilities,
    detectCapabilities,
    type ErrorReport,
    formatLegend,
    formatPrompt,
    formatPromptMarker,
    type LegendEntry,
    type ListItem,
    type Report,
    type Row,
    writeErrorReport,
    writeInfo,
    writeProgress,
    writeReport,
    writeSectionHeading,
    writeSuccess,
    writeUsage,
    writeWarning,
} from "../../../provisioning/source/modules/terminal.ts";
import {
    buildDesktopDomainConfiguration,
    checklistFor,
    instructionsFor,
    isDesktopProfile,
    parseVirtualMachineAddress,
    PROFILES,
} from "../modules/end-to-end.ts";

const EXIT_FAILURE = 1;
const TEMPORARY_DIRECTORY_PERMISSIONS = 0o755;
const EXIT_INTERRUPT = 130;
const EXIT_TERMINATE = 143;
const REPOSITORY_URL = "https://github.com/hurshb50/provision.git";
const BOOTSTRAP_SCRIPT_URL = new URL("../../../bootstrap.sh", import.meta.url);
const BOOTSTRAP_SCRIPT_PATH = fileURLToPath(BOOTSTRAP_SCRIPT_URL);
const MULTIPASS_IMAGE = "26.04";
const VIRTUAL_MACHINE_PREFIX = "provision-end-to-end-";
const LIBVIRT_CONNECTION = "qemu:///system";
const DESKTOP_SSH_USER = "tester";
const HOME_DIRECTORY = homedir();
const BASE_IMAGE_PATH = "/var/lib/libvirt/images/provision/ubuntu-26.04-desktop.qcow2";
const SSH_KEY_PATH = join(HOME_DIRECTORY, ".config/provision/virtual-machines/test-key");
const BRANCH_PATTERN = /^[A-Za-z0-9._/-]+$/u;
const WHITESPACE_PATTERN = /\s+/u;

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

const STARTUP_ATTEMPTS = 90;
const VIRTUAL_MACHINE_DELAY_MS = 2000;

const SSH_OPTIONS = [
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=5",
    "-o",
    "StrictHostKeyChecking=no",
    "-o",
    "UserKnownHostsFile=/dev/null",
];

const REMOVE_OPTIONS = {
    force: true,
    recursive: true,
};

const USAGE = `Usage: test-end-to-end <profile>

Run a manual end-to-end check using a pushed branch.

Arguments:
  profile  One of: ${PROFILES.join(", ")}

Options:
  -h, --help  Show this help.`;

let activeDesktopDomainName: null | string = null;
let activeVirtualMachineName: null | string = null;
let temporaryDirectory: null | string = null;

/**
 * Reads one line from the checklist input.
 *
 * @param reader - Checklist input reader.
 * @param prompt - Prompt text.
 *
 * @returns Answer text.
 *
 * @example
 * const answer = await askQuestion(reader, "Continue? ");
 */
async function askQuestion(reader: ChecklistReader, prompt: string): Promise<string> {
    // eslint-disable-next-line promise/avoid-new
    return new Promise((resolve) => {
        reader.question(prompt, resolve);
    });
}

/**
 * Builds the repository source for a pushed branch.
 *
 * @param branch - Pushed branch name.
 *
 * @returns Repository source.
 *
 * @example
 * const source = buildBootstrapSource("main");
 */
function buildBootstrapSource(branch: string): string {
    return `${REPOSITORY_URL}?ref=${branch}`;
}

/**
 * Builds the manual bootstrap command.
 *
 * @param profile - Active profile.
 *
 * @returns Shell command.
 *
 * @example
 * const command = buildManualBootstrapCommand("desktop");
 */
function buildManualBootstrapCommand(profile: string): string {
    return `bash /tmp/provision-bootstrap.sh ${profile}`;
}

/**
 * Builds the wrapped bootstrap script for manual runs.
 *
 * @param branch - Pushed branch name.
 *
 * @returns Bootstrap script content.
 *
 * @example
 * const script = await buildManualBootstrapScript("main");
 */
async function buildManualBootstrapScript(branch: string): Promise<string> {
    const script = await Bun.file(BOOTSTRAP_SCRIPT_PATH).text();
    const source = buildBootstrapSource(branch);

    const configuration = [
        "#!/usr/bin/env bash",
        "",
        `export PROVISION_REPOSITORY_URL="${source}"`,
        "export MISE_GITHUB_ATTESTATIONS=false",
        "export MISE_SLSA=false",
        "",
    ].join("\n");

    return `${configuration}${script}`;
}

/**
 * Builds setup status rows for a check.
 *
 * @param branch - Pushed branch name.
 * @param name - Virtual machine name.
 * @param staleRemoved - Whether a stale domain was removed.
 *
 * @returns Setup rows.
 *
 * @example
 * const rows = buildSetupRows("main", "provision-end-to-end-server", false);
 */
function buildSetupRows(branch: string, name: string, staleRemoved: boolean): Array<Row> {
    const rows: Array<Row> = [
        {
            label: "Host tools",
            status: "pass",
            value: "Ready",
        },
        {
            label: "Repository",
            status: "pass",
            value: `\`${branch}\``,
        },
    ];

    if (staleRemoved) {
        rows.push({
            label: "Stale domain",
            status: "warn",
            value: "Removed",
        });
    }

    rows.push(
        {
            label: "Virtual machine",
            status: "pass",
            value: `\`${name}\``,
        },
        {
            label: "Bootstrap script",
            status: "pass",
            value: "Copied",
        },
    );

    return rows;
}

/**
 * Removes a desktop libvirt domain.
 *
 * @param name - Domain name.
 *
 * @example
 * await cleanupDesktopDomain("provision-end-to-end-desktop");
 */
async function cleanupDesktopDomain(name: string): Promise<void> {
    const exists = await desktopDomainExists(name);
    const missing = !exists;

    if (missing) {
        return;
    }

    writeProgress(`Removing \`${name}\`...`);
    await runVirsh(["destroy", name]);
    await runVirsh(["undefine", name]);
}

/**
 * Deletes a Multipass virtual machine.
 *
 * @param name - Virtual machine name.
 *
 * @example
 * await cleanupMultipassVirtualMachine("provision-end-to-end-server");
 */
async function cleanupMultipassVirtualMachine(name: string): Promise<void> {
    const exists = await virtualMachineExists(name);
    const missing = !exists;

    if (missing) {
        return;
    }

    writeProgress(`Removing \`${name}\`...`);
    await runMultipass(["delete", "--purge", name]);
}

/**
 * Cleans up active virtual machines, domains, and temporary files.
 *
 * @example
 * await cleanupResources();
 */
async function cleanupResources(): Promise<void> {
    const domainName = activeDesktopDomainName;
    activeDesktopDomainName = null;
    const hasDomain = domainName !== null;

    if (hasDomain) {
        await cleanupDesktopDomain(domainName);
    }

    const virtualMachineName = activeVirtualMachineName;
    activeVirtualMachineName = null;
    const hasVirtualMachine = virtualMachineName !== null;

    if (hasVirtualMachine) {
        await cleanupMultipassVirtualMachine(virtualMachineName);
    }

    await removeTemporaryArtifacts();
}

/**
 * Builds connection rows for the virtual machine.
 *
 * @param profile - Active profile.
 * @param target - SSH address or virtual machine name.
 *
 * @returns Connection rows.
 *
 * @example
 * const rows = connectionRows("server", "provision-end-to-end-server");
 */
function connectionRows(profile: string, target: string): Array<Row> {
    const desktop = isDesktopProfile(profile);

    if (desktop) {
        return [
            {
                details: [`\`ssh -i ${SSH_KEY_PATH} ${DESKTOP_SSH_USER}@${target}\``],
                label: "SSH",
                status: "pass",
                value: "Ready",
            },
        ];
    }

    return [
        {
            details: [`\`multipass shell ${target}\``],
            label: "Shell",
            status: "pass",
            value: "Ready",
        },
    ];
}

/**
 * Copies the bootstrap script into the desktop virtual machine.
 *
 * @param address - Virtual machine SSH address.
 * @param scriptContent - Script content to copy.
 *
 * @throws {Error} When the copy fails.
 *
 * @example
 * await copyDesktopBootstrapScript("192.168.122.10", "#!/usr/bin/env bash");
 */
async function copyDesktopBootstrapScript(address: string, scriptContent: string): Promise<void> {
    writeProgress("Copying bootstrap script...");

    const result = await runCommand({
        commandArguments: [
            "ssh",
            "-i",
            SSH_KEY_PATH,
            ...SSH_OPTIONS,
            `${DESKTOP_SSH_USER}@${address}`,
            "cat > /tmp/provision-bootstrap.sh",
        ],
        stdin: scriptContent,
    });

    ensureSuccess(result, "copy bootstrap script");
}

/**
 * Copies the bootstrap script into the server virtual machine.
 *
 * @param name - Virtual machine name.
 * @param scriptContent - Script content to copy.
 *
 * @throws {Error} When the copy fails.
 *
 * @example
 * await copyServerBootstrapScript("provision-end-to-end-server", "#!/usr/bin/env bash");
 */
async function copyServerBootstrapScript(name: string, scriptContent: string): Promise<void> {
    writeProgress("Copying bootstrap script...");
    const temporaryParent = homedir();
    const temporaryPrefix = join(temporaryParent, "provision-end-to-end-");
    const directory = await mkdtemp(temporaryPrefix);

    try {
        const scriptPath = join(directory, "bootstrap.sh");
        await writeFile(scriptPath, scriptContent);
        const result = await runMultipass(["transfer", scriptPath, `${name}:/tmp/provision-bootstrap.sh`]);
        ensureSuccess(result, "copy bootstrap script");
    } finally {
        await rm(directory, {
            force: true,
            recursive: true,
        });
    }
}

/**
 * Creates a copy-on-write overlay from the base desktop image.
 *
 * @param overlayPath - Overlay disk path.
 *
 * @throws {Error} When creating the overlay fails.
 *
 * @example
 * await createDesktopOverlay("/tmp/overlay.qcow2");
 */
async function createDesktopOverlay(overlayPath: string): Promise<void> {
    const result = await runCommand({
        commandArguments: ["qemu-img", "create", "-f", "qcow2", "-F", "qcow2", "-b", BASE_IMAGE_PATH, overlayPath],
    });

    ensureSuccess(result, "overlay");
}

/**
 * Checks whether a libvirt domain exists.
 *
 * @param name - Domain name.
 *
 * @returns Whether the domain exists.
 *
 * @example
 * const exists = await desktopDomainExists("provision-end-to-end-desktop");
 */
async function desktopDomainExists(name: string): Promise<boolean> {
    const result = await runVirsh(["dominfo", name]);
    const exists = result.exitCode === 0;

    return exists;
}

/**
 * Removes a stale desktop domain before starting a check.
 *
 * @param name - Domain name.
 *
 * @returns Whether a stale domain was removed.
 *
 * @example
 * const removed = await ensureDesktopDomainAbsent("provision-end-to-end-desktop");
 */
async function ensureDesktopDomainAbsent(name: string): Promise<boolean> {
    const exists = await desktopDomainExists(name);

    if (exists) {
        await cleanupDesktopDomain(name);
    }

    return exists;
}

/**
 * Checks the desktop base image and SSH key.
 *
 * @example
 * await ensureDesktopHostArtifacts();
 */
async function ensureDesktopHostArtifacts(): Promise<void> {
    const baseExists = await pathExists(BASE_IMAGE_PATH);
    const baseMissing = !baseExists;

    if (baseMissing) {
        exitWithError({
            detail: `Expected \`${BASE_IMAGE_PATH}\`.`,
            message: "Desktop base image is missing.",
            nextSteps: [
                {
                    kind: "text",
                    text: "Follow the base virtual machine setup in `documentation/development.md`.",
                },
            ],
        });
    }

    const keyExists = await pathExists(SSH_KEY_PATH);
    const keyMissing = !keyExists;

    if (keyMissing) {
        exitWithError({
            detail: `Expected \`${SSH_KEY_PATH}\`.`,
            message: "Desktop SSH key is missing.",
            nextSteps: [
                {
                    kind: "text",
                    text: "Follow the base virtual machine setup in `documentation/development.md`.",
                },
            ],
        });
    }
}

/**
 * Checks host tools and desktop base artifacts.
 *
 * @param profile - Active profile.
 *
 * @example
 * await ensureHostTools("desktop");
 */
async function ensureHostTools(profile: string): Promise<void> {
    const desktop = isDesktopProfile(profile);
    const required = desktop ? ["git", "qemu-img", "ssh", "virsh"] : ["git", "multipass"];
    const missing = required.filter((command) => Bun.which(command) === null);
    const hasMissing = missing.length > 0;

    if (hasMissing) {
        const names = missing.map((command) => `\`${command}\``).join(", ");

        const nextSteps: Array<ListItem> =
            desktop ?
                [
                    {
                        command:
                            "sudo apt install git libvirt-daemon-system qemu-system-x86 qemu-utils openssh-client virt-viewer",
                        kind: "command",
                    },
                ]
            :   [
                    {
                        command: "sudo apt install git",
                        kind: "command",
                    },
                    {
                        command: "sudo snap install multipass",
                        kind: "command",
                    },
                ];

        exitWithError({
            message: `Missing required commands: ${names}`,
            nextSteps,
        });
    }

    if (desktop) {
        await ensureDesktopHostArtifacts();
    }
}

/**
 * Checks that the Multipass virtual machine name is unused.
 *
 * @param name - Virtual machine name.
 *
 * @example
 * await ensureMultipassVirtualMachineAbsent("provision-end-to-end-server");
 */
async function ensureMultipassVirtualMachineAbsent(name: string): Promise<void> {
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
 * Runs a command inside the desktop virtual machine over SSH.
 *
 * @param address - Virtual machine SSH address.
 * @param command - Shell command to run.
 *
 * @returns Command result.
 *
 * @example
 * const result = await executeDesktopSsh("192.168.122.10", "mise --version");
 */
async function executeDesktopSsh(address: string, command: string): Promise<CommandResult> {
    return runCommand({
        commandArguments: ["ssh", "-i", SSH_KEY_PATH, ...SSH_OPTIONS, `${DESKTOP_SSH_USER}@${address}`, command],
    });
}

/**
 * Writes an error report and exits.
 *
 * @param report - Error report content.
 *
 * @example
 * exitWithError({ message: "Setup failed." });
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
    void stopAfterSignal("SIGINT");
}

/**
 * Handles termination signals.
 *
 * @example
 * handleTerminate();
 */
function handleTerminate(): void {
    void stopAfterSignal("SIGTERM");
}

/**
 * Converts manual setup instructions into list items.
 *
 * @param profile - Active profile.
 * @param bootstrapCommand - Bootstrap command shown for manual setup.
 *
 * @returns Ordered list items.
 *
 * @example
 * const items = instructionItems("server", "bash /tmp/provision-bootstrap.sh server");
 */
function instructionItems(profile: string, bootstrapCommand: string): Array<ListItem> {
    const instructions = instructionsFor(profile, bootstrapCommand);
    const items: Array<ListItem> = [];

    for (const text of instructions) {
        items.push({
            kind: "text",
            text,
        });
    }

    return items;
}

/**
 * Launches the server virtual machine.
 *
 * @param name - Virtual machine name.
 *
 * @throws {Error} When launch fails.
 *
 * @example
 * await launchMultipassVirtualMachine("provision-end-to-end-server");
 */
async function launchMultipassVirtualMachine(name: string): Promise<void> {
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
 * Opens the graphical viewer or reports a manual connection.
 *
 * @param name - Domain name.
 *
 * @returns Viewer status row.
 *
 * @example
 * const row = launchViewer("provision-end-to-end-desktop");
 */
function launchViewer(name: string): Row {
    const command = `virt-viewer --connect ${LIBVIRT_CONNECTION} ${name}`;
    const detail = `\`${command}\``;
    const hasViewer = Bun.which("virt-viewer") !== null;
    const missing = !hasViewer;

    if (missing) {
        return {
            details: [detail],
            label: "Viewer",
            status: "warn",
            value: "Connect manually",
        };
    }

    const viewer = Bun.spawn(["virt-viewer", "--connect", LIBVIRT_CONNECTION, name], {
        stderr: "ignore",
        stdin: "ignore",
        stdout: "ignore",
    });

    viewer.unref();

    return {
        details: [detail],
        label: "Viewer",
        status: "pass",
        value: "Open",
    };
}

/**
 * Runs the end-to-end command-line interface.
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

    const profile = readProfile(commandArguments);
    const desktop = isDesktopProfile(profile);
    const label = desktop ? "Desktop" : "Server";
    writeReport({ title: `${label} end-to-end check` });
    writeInfo("");

    try {
        await ensureHostTools(profile);
        const branch = await verifyRepositoryState();
        const passed = desktop ? await runDesktopCheck(profile, branch) : await runServerCheck(profile, branch);
        const exitCode = passed ? 0 : EXIT_FAILURE;
        process.exit(exitCode);
    } catch (error) {
        const isError = error instanceof Error;
        const message = isError ? error.message : String(error);
        exitWithError({ message });
    }
}

/**
 * Creates and starts the disposable desktop virtual machine.
 *
 * @param name - Domain name.
 *
 * @returns Virtual machine SSH address.
 *
 * @throws {Error} When preparation fails.
 *
 * @example
 * const address = await prepareDesktopVirtualMachine("provision-end-to-end-desktop");
 */
async function prepareDesktopVirtualMachine(name: string): Promise<string> {
    writeProgress("Preparing desktop virtual machine...");
    const temporaryParent = tmpdir();
    const temporaryPrefix = join(temporaryParent, "provision-end-to-end-");
    const directory = await mkdtemp(temporaryPrefix);
    temporaryDirectory = directory;
    await chmod(directory, TEMPORARY_DIRECTORY_PERMISSIONS);
    const overlayPath = join(directory, "overlay.qcow2");
    const domainPath = join(directory, "domain.xml");
    await createDesktopOverlay(overlayPath);
    const accessArguments = ["setfacl", "-m", "u:libvirt-qemu:rw-", overlayPath];
    const accessResult = await runCommand({ commandArguments: accessArguments });
    ensureSuccess(accessResult, "overlay permissions");

    const domainOptions = {
        name,
        overlayPath,
    };

    const configuration = buildDesktopDomainConfiguration(domainOptions);
    await writeFile(domainPath, configuration);
    const defineResult = await runVirsh(["define", domainPath]);
    ensureSuccess(defineResult, "define");
    const startResult = await runVirsh(["start", name]);
    ensureSuccess(startResult, "start");

    return waitForDesktopSsh(name);
}

/**
 * Presents the manual checklist.
 *
 * @param profile - Active profile.
 *
 * @returns Whether every answered item passed.
 *
 * @example
 * const passed = await presentChecklist("server");
 */
async function presentChecklist(profile: string): Promise<boolean> {
    const items = checklistFor(profile);

    const reader = createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    const capabilities = detectCapabilities(process.stdout, process.env);
    writeInfo("");
    writeSectionHeading("Manual checklist");
    const legend = formatLegend(CHECKLIST_LEGEND, capabilities);
    writeInfo(legend);
    writeInfo("");
    const results = await readChecklistAnswers(reader, items, capabilities);
    reader.close();
    const failedCount = results.filter((answer) => answer === "fail").length;
    const failed = failedCount > 0;
    writeInfo("");

    if (failed) {
        writeErrorReport({
            detail: "Review the failed items and rerun.",
            message: "Manual checklist failed.",
        });

        return false;
    }

    writeSuccess("Manual checklist passed.");

    return true;
}

/**
 * Reads one checklist answer.
 *
 * @param reader - Checklist input reader.
 * @param prompt - Prompt text.
 * @param capabilities - Output capabilities.
 *
 * @returns Checklist answer.
 *
 * @example
 * const answer = await readChecklistAnswer(reader, "  1. Continue?  > ", capabilities);
 */
async function readChecklistAnswer(
    reader: ChecklistReader,
    prompt: string,
    capabilities: Capabilities,
): Promise<ChecklistAnswer> {
    const answerText = await askQuestion(reader, prompt);
    const trimmed = answerText.trim();
    const normalized = trimmed.toLowerCase();
    const isPass = normalized === "y";

    if (isPass) {
        return "pass";
    }

    const isFail = normalized === "n";

    if (isFail) {
        return "fail";
    }

    const isSkip = normalized === "s";

    if (isSkip) {
        return "skip";
    }

    writeWarning("Answer y, n, or s.");
    const continuation = `     ${formatPromptMarker(capabilities)}`;

    return readChecklistAnswer(reader, continuation, capabilities);
}

/**
 * Reads all checklist answers.
 *
 * @param reader - Checklist input reader.
 * @param items - Remaining checklist items.
 * @param capabilities - Output capabilities.
 * @param index - Current prompt index.
 *
 * @returns Checklist answers.
 *
 * @example
 * const answers = await readChecklistAnswers(reader, items, capabilities);
 */
async function readChecklistAnswers(
    reader: ChecklistReader,
    items: Array<string>,
    capabilities: Capabilities,
    index = 0,
): Promise<Array<ChecklistAnswer>> {
    const [item, ...remaining] = items;
    const missing = item === undefined;

    if (missing) {
        return [];
    }

    const prompt = formatPrompt(index, item, capabilities);
    const answer = await readChecklistAnswer(reader, prompt, capabilities);
    const rest = await readChecklistAnswers(reader, remaining, capabilities, index + 1);

    return [answer, ...rest];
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
    const [profile = "", ...remaining] = commandArguments;
    const hasRemaining = remaining.length > 0;
    const expected = PROFILES.map((name) => `\`${name}\``).join(", ");

    const helpSteps: Array<ListItem> = [
        {
            command: "test-end-to-end --help",
            kind: "command",
        },
    ];

    if (hasRemaining) {
        const unexpected = remaining.join(" ");

        exitWithError({
            detail: "Provide exactly one profile.",
            message: `Unexpected arguments: \`${unexpected}\``,
            nextSteps: helpSteps,
        });
    }

    const missingProfile = profile === "";

    if (missingProfile) {
        exitWithError({
            detail: `Expected one of: ${expected}.`,
            message: "Missing profile.",
            nextSteps: helpSteps,
        });
    }

    const valid = PROFILES.includes(profile);
    const invalid = !valid;

    if (invalid) {
        exitWithError({
            detail: `Expected one of: ${expected}.`,
            message: `Unknown profile: \`${profile}\``,
            nextSteps: helpSteps,
        });
    }

    return profile;
}

/**
 * Checks whether the desktop virtual machine is ready over SSH.
 *
 * @param address - Virtual machine SSH address, or null.
 *
 * @returns Ready SSH address, or null.
 *
 * @example
 * const readyAddress = await readyDesktopAddress("192.168.122.10");
 */
async function readyDesktopAddress(address: null | string): Promise<null | string> {
    const missing = address === null;

    if (missing) {
        return null;
    }

    const result = await executeDesktopSsh(address, "true");
    const ready = result.exitCode === 0;
    const readyAddress = ready ? address : null;

    return readyAddress;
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
 * Runs the desktop end-to-end check.
 *
 * @param profile - Active profile.
 * @param branch - Pushed branch name.
 *
 * @returns Whether the checklist passed.
 *
 * @example
 * const passed = await runDesktopCheck("desktop", "main");
 */
async function runDesktopCheck(profile: string, branch: string): Promise<boolean> {
    const name = `${VIRTUAL_MACHINE_PREFIX}${profile}`;
    const removedStale = await ensureDesktopDomainAbsent(name);
    activeDesktopDomainName = name;
    process.once("SIGINT", handleInterrupt);
    process.once("SIGTERM", handleTerminate);

    try {
        const address = await prepareDesktopVirtualMachine(name);
        const script = await buildManualBootstrapScript(branch);
        await copyDesktopBootstrapScript(address, script);
        const bootstrapCommand = buildManualBootstrapCommand(profile);
        const viewer = launchViewer(name);
        const connections = [viewer, ...connectionRows(profile, address)];
        const setup = buildSetupRows(branch, name, removedStale);

        const report: Report = {
            sections: [
                {
                    rows: setup,
                    title: "Setup",
                },
                {
                    rows: connections,
                    title: "Connection",
                },
                {
                    lists: [
                        {
                            items: instructionItems(profile, bootstrapCommand),
                            ordered: true,
                        },
                    ],
                    title: "Manual setup",
                },
            ],
        };

        writeReport(report);
        return await presentChecklist(profile);
    } finally {
        process.off("SIGINT", handleInterrupt);
        process.off("SIGTERM", handleTerminate);
        writeInfo("");
        await cleanupResources();
    }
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
 * Runs the server end-to-end check.
 *
 * @param profile - Active profile.
 * @param branch - Pushed branch name.
 *
 * @returns Whether the checklist passed.
 *
 * @example
 * const passed = await runServerCheck("server", "main");
 */
async function runServerCheck(profile: string, branch: string): Promise<boolean> {
    const name = `${VIRTUAL_MACHINE_PREFIX}${profile}`;
    await ensureMultipassVirtualMachineAbsent(name);
    activeVirtualMachineName = name;
    process.once("SIGINT", handleInterrupt);
    process.once("SIGTERM", handleTerminate);

    try {
        await launchMultipassVirtualMachine(name);
        const script = await buildManualBootstrapScript(branch);
        await copyServerBootstrapScript(name, script);
        const bootstrapCommand = buildManualBootstrapCommand(profile);
        const connections = connectionRows(profile, name);
        const setup = buildSetupRows(branch, name, false);

        const report: Report = {
            sections: [
                {
                    rows: setup,
                    title: "Setup",
                },
                {
                    rows: connections,
                    title: "Connection",
                },
                {
                    lists: [
                        {
                            items: instructionItems(profile, bootstrapCommand),
                            ordered: true,
                        },
                    ],
                    title: "Manual setup",
                },
            ],
        };

        writeReport(report);
        return await presentChecklist(profile);
    } finally {
        process.off("SIGINT", handleInterrupt);
        process.off("SIGTERM", handleTerminate);
        writeInfo("");
        await cleanupResources();
    }
}

/**
 * Runs the libvirt command-line interface.
 *
 * @param commandArguments - Arguments for virsh.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runVirsh(["list"]);
 */
async function runVirsh(commandArguments: Array<string>): Promise<CommandResult> {
    return runCommand({
        commandArguments: ["virsh", "--connect", LIBVIRT_CONNECTION, ...commandArguments],
    });
}

/**
 * Cleans up artifacts and exits after a signal.
 *
 * @param signal - Received signal.
 *
 * @example
 * await stopAfterSignal("SIGINT");
 */
async function stopAfterSignal(signal: NodeJS.Signals): Promise<void> {
    await cleanupResources();
    const isInterrupt = signal === "SIGINT";
    const exitCode = isInterrupt ? EXIT_INTERRUPT : EXIT_TERMINATE;
    process.exit(exitCode);
}

/**
 * Verifies the working tree and pushed branch state.
 *
 * @returns Current branch name.
 *
 * @example
 * const branch = await verifyRepositoryState();
 */
async function verifyRepositoryState(): Promise<string> {
    const statusResult = await runCommand({
        commandArguments: ["git", "status", "--porcelain"],
    });

    const statusFailed = statusResult.exitCode !== 0;

    if (statusFailed) {
        const detail = failedMessage(statusResult, "git status");

        exitWithError({
            detail,
            message: "Working tree status check failed.",
        });
    }

    const dirty = statusResult.stdout.trim() !== "";

    if (dirty) {
        exitWithError({
            detail: "Commit or stash changes, then rerun.",
            message: "Working tree is not clean.",
        });
    }

    const branchResult = await runCommand({
        commandArguments: ["git", "symbolic-ref", "--short", "HEAD"],
    });

    const branchFailed = branchResult.exitCode !== 0;

    if (branchFailed) {
        exitWithError({
            detail: "Check out a branch and push it.",
            message: "HEAD is detached.",
        });
    }

    const branch = branchResult.stdout.trim();
    const validBranch = BRANCH_PATTERN.test(branch);
    const invalidBranch = !validBranch;

    if (invalidBranch) {
        exitWithError({
            detail: "Use letters, numbers, dots, slashes, underscores, or hyphens.",
            message: `Branch name is not supported: \`${branch}\``,
        });
    }

    const remoteResult = await runCommand({
        commandArguments: ["git", "ls-remote", "--heads", "origin", branch],
    });

    const remoteFailed = remoteResult.exitCode !== 0;

    if (remoteFailed) {
        const detail = failedMessage(remoteResult, "git ls-remote");

        exitWithError({
            detail,
            message: "Remote branch check failed.",
        });
    }

    const remoteLine = remoteResult.stdout.trim();
    const remoteMissing = remoteLine === "";

    if (remoteMissing) {
        exitWithError({
            message: `Branch \`${branch}\` is not on origin.`,
            nextSteps: [
                {
                    command: `git push -u origin ${branch}`,
                    kind: "command",
                },
            ],
        });
    }

    const remoteCommit = remoteLine.split(WHITESPACE_PATTERN)[0] ?? "";

    const headResult = await runCommand({
        commandArguments: ["git", "rev-parse", "HEAD"],
    });

    const headFailed = headResult.exitCode !== 0;

    if (headFailed) {
        const detail = failedMessage(headResult, "git rev-parse");

        exitWithError({
            detail,
            message: "Local commit check failed.",
        });
    }

    const localCommit = headResult.stdout.trim();
    const mismatch = localCommit !== remoteCommit;

    if (mismatch) {
        exitWithError({
            detail: "Push or pull first.",
            message: `Local commit does not match \`origin/${branch}\`.`,
        });
    }

    return branch;
}

/**
 * Finds the desktop virtual machine IPv4 address.
 *
 * @param name - Domain name.
 *
 * @returns IPv4 address, or null when not available.
 *
 * @example
 * const address = await virtualMachineAddress("provision-end-to-end-desktop");
 */
async function virtualMachineAddress(name: string): Promise<null | string> {
    const result = await runVirsh(["domifaddr", name, "--source", "lease"]);
    const failed = result.exitCode !== 0;

    if (failed) {
        return null;
    }

    return parseVirtualMachineAddress(result.stdout);
}

/**
 * Checks whether a Multipass virtual machine exists.
 *
 * @param name - Virtual machine name.
 *
 * @returns Whether the virtual machine exists.
 *
 * @example
 * const exists = await virtualMachineExists("provision-end-to-end-server");
 */
async function virtualMachineExists(name: string): Promise<boolean> {
    const result = await runMultipass(["info", name]);
    const exists = result.exitCode === 0;

    return exists;
}

/**
 * Waits for SSH access to the desktop virtual machine.
 *
 * @param name - Domain name.
 * @param attempt - Current attempt number.
 *
 * @returns Virtual machine SSH address.
 *
 * @throws {Error} When SSH access times out.
 *
 * @example
 * const address = await waitForDesktopSsh("provision-end-to-end-desktop");
 */
async function waitForDesktopSsh(name: string, attempt = 0): Promise<string> {
    const address = await virtualMachineAddress(name);
    const readyAddress = await readyDesktopAddress(address);
    const ready = readyAddress !== null;

    if (ready) {
        return readyAddress;
    }

    const exhausted = attempt + 1 >= STARTUP_ATTEMPTS;

    if (exhausted) {
        throw new Error("Timed out waiting for the desktop virtual machine SSH server.");
    }

    await Bun.sleep(VIRTUAL_MACHINE_DELAY_MS);
    return waitForDesktopSsh(name, attempt + 1);
}

interface ChecklistReader {
    /** Prompts for input and calls the callback with the answer. */
    question: (prompt: string, callback: (answer: string) => void) => void;
}

interface CommandResult {
    /** Process exit code. */
    exitCode: number;
    /** Standard error output. */
    stderr: string;
    /** Standard output. */
    stdout: string;
}

type ChecklistAnswer = "fail" | "pass" | "skip";

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
