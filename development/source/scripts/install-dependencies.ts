#!/usr/bin/env bun

import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { readCommandArguments, wantsHelp } from "../../../provisioning/source/modules/arguments.ts";
import { runCommand, runOrExit } from "../../../provisioning/source/modules/command.ts";
import { pathExists } from "../../../provisioning/source/modules/files.ts";
import {
    type ErrorReport,
    writeErrorReport,
    writeInfo,
    writeProgress,
    writeReport,
    writeSectionHeading,
    writeSuccess,
    writeUsage,
    writeWarning,
} from "../../../provisioning/source/modules/terminal.ts";
import { parseVirtualMachineAddress } from "../modules/end-to-end.ts";
import {
    BASE_BUILDER_NAME,
    buildAutoinstallConfiguration,
    buildBaseVirtualMachineArguments,
    DESKTOP_IMAGE_URL,
    DEVELOPMENT_HOST_PACKAGES,
} from "../modules/install-dependencies.ts";

const EXIT_FAILURE = 1;
const DIRECTORY_PERMISSIONS = 0o755;
const SEED_PERMISSIONS = 0o644;
const DEVELOPMENT_URL = new URL("../../", import.meta.url);
const DEVELOPMENT_DIRECTORY = fileURLToPath(DEVELOPMENT_URL);
const HOME_DIRECTORY = homedir();
const VIRTUAL_MACHINE_DIRECTORY = "/var/lib/libvirt/images/provision";
const BASE_IMAGE_PATH = join(VIRTUAL_MACHINE_DIRECTORY, "ubuntu-26.04-desktop.qcow2");
const LEGACY_VIRTUAL_MACHINE_DIRECTORY = join(HOME_DIRECTORY, ".local/share/provision/virtual-machines");
const LEGACY_BASE_IMAGE_PATH = join(LEGACY_VIRTUAL_MACHINE_DIRECTORY, "ubuntu-26.04-desktop.qcow2");
const SSH_KEY_DIRECTORY = join(HOME_DIRECTORY, ".config/provision/virtual-machines");
const SSH_KEY_PATH = join(SSH_KEY_DIRECTORY, "test-key");
const SSH_PUBLIC_KEY_PATH = `${SSH_KEY_PATH}.pub`;
const IMAGE_CACHE_DIRECTORY = join(HOME_DIRECTORY, ".cache/provision/virtual-machines");
const DESKTOP_IMAGE_PATH = join(IMAGE_CACHE_DIRECTORY, "ubuntu-26.04-desktop-amd64.iso");
const LIBVIRT_NETWORK_NAME = "default";
const LIBVIRT_NETWORK_DEFINITION_PATH = "/usr/share/libvirt/networks/default.xml";
const LIBVIRT_GROUP = "libvirt";
const HYPERVISOR_USER = "libvirt-qemu";
const TEST_USER_NAME = "tester";
const ACTIVE_NETWORK_PATTERN = /^Active:\s+yes$/mu;
const WHITESPACE_PATTERN = /\s+/u;
const STARTUP_ATTEMPTS = 90;
const SHUTDOWN_ATTEMPTS = 90;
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

const KEYRING_CONFIGURATION_SCRIPT = `import dbus
import os
import sys

runtime = "/run/user/{}".format(os.getuid())
os.environ.setdefault("XDG_RUNTIME_DIR", runtime)
os.environ.setdefault("DBUS_SESSION_BUS_ADDRESS", "unix:path={}/bus".format(runtime))
bus = dbus.SessionBus()
service = bus.get_object("org.freedesktop.secrets", "/org/freedesktop/secrets")
secret_service = dbus.Interface(service, "org.freedesktop.Secret.Service")
alias = secret_service.ReadAlias("default")

if str(alias) != "/":
    sys.exit(0)

_, session = secret_service.OpenSession("plain", dbus.String(""))
guilt = dbus.Interface(service, "org.gnome.keyring.InternalUnsupportedGuiltRiddenInterface")
secret = dbus.Struct(
    (dbus.ObjectPath(session), dbus.ByteArray(b""), dbus.ByteArray(b""), "text/plain"),
    signature="oayays",
)
properties = dbus.Dictionary(
    {"org.freedesktop.Secret.Collection.Label": dbus.String("Default")},
    signature="sv",
)
collection = guilt.CreateWithMasterPassword(properties, secret)
secret_service.SetAlias("default", collection)
`;

const USAGE = `Usage: install-dependencies [--force]

Install development dependencies and host tools.
Configure libvirt, create the test SSH key, and create the desktop base virtual machine.

Options:
  --force     Rebuild the desktop base virtual machine.
  -h, --help  Show this help.`;

/**
 * Checks whether the base image has the expected ownership and ACL.
 *
 * @returns Whether base image access is valid.
 *
 * @example
 * const valid = await baseImageAccessValid();
 */
async function baseImageAccessValid(): Promise<boolean> {
    const exists = await pathExists(BASE_IMAGE_PATH);
    const missing = !exists;

    if (missing) {
        return false;
    }

    const user = userInfo();
    const username = user.username;
    const aclArguments = ["getfacl", "-c", BASE_IMAGE_PATH];
    const result = await runCommand({ commandArguments: aclArguments });
    const succeeded = result.exitCode === 0;
    const hasUserAccess = result.stdout.includes(`user:${username}:rw-`);
    const hasHypervisorAccess = result.stdout.includes(`user:${HYPERVISOR_USER}:rw-`);
    const hasMask = result.stdout.includes("mask::rw");
    const valid = succeeded && hasUserAccess && hasHypervisorAccess && hasMask;

    return valid;
}

/**
 * Builds the desktop base virtual machine with autoinstall.
 *
 * @param temporaryDirectory - Directory for cloud-init seed files.
 * @param publicKey - Authorized SSH public key.
 *
 * @throws {Error} When the installation fails or is incomplete.
 *
 * @example
 * await buildBaseVirtualMachine("/tmp/provision-base", "ssh-ed25519 AAAA");
 */
async function buildBaseVirtualMachine(temporaryDirectory: string, publicKey: string): Promise<void> {
    const userDataPath = join(temporaryDirectory, "user-data");
    const metadataPath = join(temporaryDirectory, "metadata");
    const seedPath = join(temporaryDirectory, "seed.iso");
    const configuration = buildAutoinstallConfiguration({ authorizedKey: publicKey });
    await writeFile(userDataPath, configuration);
    await writeFile(metadataPath, "instance-id: provision-base\n");
    const seedArguments = ["cloud-localds", seedPath, userDataPath, metadataPath];
    const seedResult = await runCommand({ commandArguments: seedArguments });
    ensureCommandSuccess(seedResult, "cloud-localds");
    await chmod(seedPath, SEED_PERMISSIONS);

    const installationArguments = buildBaseVirtualMachineArguments({
        baseImagePath: BASE_IMAGE_PATH,
        imagePath: DESKTOP_IMAGE_PATH,
        seedPath,
    });

    const privilegedInstallation = privilegedArguments(installationArguments);

    const result = await runCommand({
        commandArguments: privilegedInstallation,
        interactive: true,
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        throw new Error("Desktop base virtual machine installation failed.");
    }

    await ensureBaseVirtualMachineStopped();
    await ensureBaseImageAccess();
    const undefineArguments = ["undefine", BASE_BUILDER_NAME];
    const undefineResult = await runVirsh(undefineArguments);
    ensureCommandSuccess(undefineResult, "virsh undefine");
    const imageExists = await pathExists(BASE_IMAGE_PATH);
    const imageMissing = !imageExists;

    if (imageMissing) {
        throw new Error(`Desktop base image is missing: ${BASE_IMAGE_PATH}`);
    }
}

/**
 * Removes a stale base builder domain.
 *
 * @example
 * await cleanupBuilderDomain();
 */
async function cleanupBuilderDomain(): Promise<void> {
    const domainArguments = ["dominfo", BASE_BUILDER_NAME];
    const info = await runVirsh(domainArguments);
    const exists = info.exitCode === 0;
    const missing = !exists;

    if (missing) {
        return;
    }

    const destroyArguments = ["destroy", BASE_BUILDER_NAME];
    await runVirsh(destroyArguments);
    const undefineArguments = ["undefine", BASE_BUILDER_NAME];
    await runVirsh(undefineArguments);
}

/**
 * Configures the base virtual machine desktop session.
 *
 * @param address - Virtual machine SSH address.
 *
 * @example
 * await configureBaseVirtualMachine("192.168.122.10");
 */
async function configureBaseVirtualMachine(address: string): Promise<void> {
    const destination = `${TEST_USER_NAME}@${address}`;
    const command = "python3 -";
    const sshArguments = ["ssh", "-i", SSH_KEY_PATH, ...SSH_OPTIONS, destination, command];

    const result = await runCommand({
        commandArguments: sshArguments,
        stdin: KEYRING_CONFIGURATION_SCRIPT,
    });

    ensureCommandSuccess(result, "keyring configuration");
}

/**
 * Ensures the base image is owned by the current user and readable by the hypervisor.
 *
 * @example
 * await ensureBaseImageAccess();
 */
async function ensureBaseImageAccess(): Promise<void> {
    const valid = await baseImageAccessValid();

    if (valid) {
        return;
    }

    writeProgress("Updating base image permissions...");
    await validatePrivileges();
    const user = userInfo();
    const username = user.username;
    const ownership = `${username}:${username}`;
    const chownArguments = ["chown", ownership, BASE_IMAGE_PATH];
    await runPrivilegedOrExit(chownArguments);
    await grantHypervisorAccess(BASE_IMAGE_PATH, "rw-", null);
    const userSpecification = `u:${username}:rw-`;
    const userAclArguments = ["setfacl", "-m", userSpecification, BASE_IMAGE_PATH];
    await runPrivilegedOrExit(userAclArguments);
}

/**
 * Ensures the desktop base virtual machine exists.
 *
 * @param publicKey - Authorized SSH public key.
 * @param force - Whether to rebuild an existing base image.
 *
 * @example
 * await ensureBaseVirtualMachine("ssh-ed25519 AAAA", false);
 */
async function ensureBaseVirtualMachine(publicKey: string, force: boolean): Promise<void> {
    await migrateLegacyBaseImage();
    const baseExists = await pathExists(BASE_IMAGE_PATH);
    const keepExisting = baseExists && !force;

    if (keepExisting) {
        await ensureBaseImageAccess();
        writeProgress(`Using existing desktop base image: \`${BASE_IMAGE_PATH}\`.`);

        return;
    }

    await cleanupBuilderDomain();
    await validatePrivileges();
    await prepareHypervisorAccess();
    await ensureDesktopImage();
    const shouldRemove = force && baseExists;

    if (shouldRemove) {
        await rm(BASE_IMAGE_PATH, { force: true });
    }

    await mkdir(VIRTUAL_MACHINE_DIRECTORY, { recursive: true });
    const temporaryParent = tmpdir();
    const temporaryPrefix = join(temporaryParent, "provision-base-");
    const temporaryDirectory = await mkdtemp(temporaryPrefix);
    await chmod(temporaryDirectory, DIRECTORY_PERMISSIONS);

    try {
        await buildBaseVirtualMachine(temporaryDirectory, publicKey);
        writeSuccess(`Desktop base virtual machine created: \`${BASE_IMAGE_PATH}\`.`);
    } catch (error) {
        await cleanupBuilderDomain();
        await rm(BASE_IMAGE_PATH, { force: true });
        throw error;
    } finally {
        await rm(temporaryDirectory, {
            force: true,
            recursive: true,
        });
    }
}

/**
 * Stops the installed base virtual machine if the installer rebooted into it.
 *
 * @example
 * await ensureBaseVirtualMachineStopped();
 */
async function ensureBaseVirtualMachineStopped(): Promise<void> {
    const state = await readBaseDomainState();
    const stopped = state === "shut off";

    if (stopped) {
        return;
    }

    const running = state === "running";
    const unexpected = !running;

    if (unexpected) {
        throw new Error(`Unexpected desktop base virtual machine state: ${state}`);
    }

    writeProgress("Waiting for the installed desktop system...");
    const address = await waitForBaseSsh();
    writeProgress("Configuring the desktop session...");
    await configureBaseVirtualMachine(address);
    writeProgress("Shutting down the installed desktop system...");
    const destination = `${TEST_USER_NAME}@${address}`;
    const shutdownArguments = ["ssh", "-i", SSH_KEY_PATH, ...SSH_OPTIONS, destination, "sudo", "poweroff"];
    await runCommand({ commandArguments: shutdownArguments });
    await waitForBaseShutdown();
}

/**
 * Exits when a command failed.
 *
 * @param result - Command result.
 * @param description - Command description.
 *
 * @throws {Error} When the command failed.
 *
 * @example
 * ensureCommandSuccess(result, "virsh net-info");
 */
function ensureCommandSuccess(result: CommandResult, description: string): void {
    const succeeded = result.exitCode === 0;

    if (succeeded) {
        return;
    }

    const stderr = result.stderr.trim();
    const hasStderr = stderr !== "";
    const stdout = result.stdout.trim();
    const hasStdout = stdout !== "";
    const output = hasStderr ? stderr : stdout;
    const hasOutput = hasStderr || hasStdout;
    const message = hasOutput ? output : `${description} failed.`;

    throw new Error(message);
}

/**
 * Downloads the Ubuntu Desktop installation image when missing.
 *
 * @example
 * await ensureDesktopImage();
 */
async function ensureDesktopImage(): Promise<void> {
    const imageExists = await pathExists(DESKTOP_IMAGE_PATH);

    if (imageExists) {
        writeProgress(`Using cached desktop image: \`${DESKTOP_IMAGE_PATH}\`.`);

        return;
    }

    await mkdir(IMAGE_CACHE_DIRECTORY, { recursive: true });
    writeProgress("Downloading Ubuntu Desktop image...");
    const downloadArguments = ["curl", "-fL", "--output", DESKTOP_IMAGE_PATH, DESKTOP_IMAGE_URL];

    const result = await runCommand({
        commandArguments: downloadArguments,
        interactive: true,
    });

    const failed = result.exitCode !== 0;

    if (failed) {
        await rm(DESKTOP_IMAGE_PATH, { force: true });
        throw new Error("Ubuntu Desktop image download failed.");
    }

    writeSuccess("Ubuntu Desktop image downloaded.");
}

/**
 * Adds the current user to the libvirt group.
 *
 * @example
 * await ensureLibvirtGroup();
 */
async function ensureLibvirtGroup(): Promise<void> {
    const isRoot = process.getuid?.() === 0;

    if (isRoot) {
        return;
    }

    const user = userInfo();
    const username = user.username;
    const idArguments = ["id", "-nG", username];
    const result = await runCommand({ commandArguments: idArguments });
    ensureCommandSuccess(result, "id -nG");
    const groups = result.stdout.trim().split(WHITESPACE_PATTERN);
    const inGroup = groups.includes(LIBVIRT_GROUP);

    if (inGroup) {
        writeProgress("User is already in the libvirt group.");

        return;
    }

    const usermodArguments = ["usermod", "--append", "--groups", LIBVIRT_GROUP, username];
    await runPrivilegedOrExit(usermodArguments, true);
    writeWarning("Log out and back in to use libvirt without sudo.");
}

/**
 * Ensures the default libvirt network is defined and active.
 *
 * @example
 * await ensureLibvirtNetwork();
 */
async function ensureLibvirtNetwork(): Promise<void> {
    const networkArguments = ["net-info", LIBVIRT_NETWORK_NAME];
    const info = await runVirsh(networkArguments);
    const defined = info.exitCode === 0;
    const missing = !defined;
    const definitionExists = await pathExists(LIBVIRT_NETWORK_DEFINITION_PATH);
    const definitionMissing = missing && !definitionExists;

    if (definitionMissing) {
        throw new Error(`Missing libvirt network definition: ${LIBVIRT_NETWORK_DEFINITION_PATH}`);
    }

    const shouldDefine = missing && definitionExists;

    if (shouldDefine) {
        const defineArguments = ["net-define", LIBVIRT_NETWORK_DEFINITION_PATH];
        await runVirsh(defineArguments);
    }

    const autostartArguments = ["net-autostart", LIBVIRT_NETWORK_NAME];
    await runVirsh(autostartArguments);
    const currentInfo = await runVirsh(networkArguments);
    ensureCommandSuccess(currentInfo, "virsh net-info");
    const active = ACTIVE_NETWORK_PATTERN.test(currentInfo.stdout);
    const inactive = !active;

    if (inactive) {
        const startArguments = ["net-start", LIBVIRT_NETWORK_NAME];
        await runVirsh(startArguments);
    }
}

/**
 * Installs Multipass from the snap store when missing.
 *
 * @example
 * await ensureMultipass();
 */
async function ensureMultipass(): Promise<void> {
    const multipassInstalled = Bun.which("multipass") !== null;

    if (multipassInstalled) {
        writeProgress("Multipass is already installed.");

        return;
    }

    const snapInstalled = Bun.which("snap") !== null;
    const snapMissing = !snapInstalled;

    if (snapMissing) {
        throw new Error("snap is required to install Multipass.");
    }

    const installArguments = ["snap", "install", "multipass"];
    await runPrivilegedOrExit(installArguments, true);
}

/**
 * Ensures the test SSH key exists and returns its public key.
 *
 * @returns SSH public key text.
 *
 * @example
 * const publicKey = await ensureSshKey();
 */
async function ensureSshKey(): Promise<string> {
    await mkdir(SSH_KEY_DIRECTORY, {
        mode: 0o700,
        recursive: true,
    });

    const keyExists = await pathExists(SSH_KEY_PATH);
    const keyMissing = !keyExists;

    if (keyMissing) {
        const keyArguments = ["ssh-keygen", "-t", "ed25519", "-N", "", "-f", SSH_KEY_PATH];
        await runOrExit({ commandArguments: keyArguments });
        writeProgress(`Created SSH key: \`${SSH_KEY_PATH}\`.`);
    }

    const publicKeyExists = await pathExists(SSH_PUBLIC_KEY_PATH);
    const publicKeyMissing = !publicKeyExists;

    if (publicKeyMissing) {
        const publicKeyArguments = ["ssh-keygen", "-y", "-f", SSH_KEY_PATH];
        const result = await runCommand({ commandArguments: publicKeyArguments });
        ensureCommandSuccess(result, "ssh-keygen");
        await writeFile(SSH_PUBLIC_KEY_PATH, result.stdout, { mode: 0o644 });
    }

    const publicKey = await readFile(SSH_PUBLIC_KEY_PATH, "utf8");

    return publicKey.trim();
}

/**
 * Ensures the libvirt image directory exists and is owned by the current user.
 *
 * @example
 * await ensureVirtualMachineDirectory();
 */
async function ensureVirtualMachineDirectory(): Promise<void> {
    const ready = await virtualMachineDirectoryReady();

    if (ready) {
        return;
    }

    writeProgress("Preparing libvirt image directory...");
    await validatePrivileges();
    const user = userInfo();
    const username = user.username;
    const ownership = `${username}:${username}`;
    const mkdirArguments = ["mkdir", "-p", VIRTUAL_MACHINE_DIRECTORY];
    await runPrivilegedOrExit(mkdirArguments);
    const chownArguments = ["chown", ownership, VIRTUAL_MACHINE_DIRECTORY];
    await runPrivilegedOrExit(chownArguments);
}

/**
 * Converts an unknown thrown value to text.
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
 * Lists packages that are not installed.
 *
 * @param packages - Package names to inspect.
 *
 * @returns Missing package names.
 *
 * @example
 * const missing = await findMissingPackages(["git"]);
 */
async function findMissingPackages(packages: Array<string>): Promise<Array<string>> {
    const checks = packages.map(async (name) => {
        const commandArguments = ["dpkg", "-s", name];
        const result = await runCommand({ commandArguments });
        const succeeded = result.exitCode === 0;
        const installed = succeeded && result.stdout.includes("Status: install ok installed");

        return installed ? null : name;
    });

    const results = await Promise.all(checks);
    const missing = results.filter((name) => name !== null);

    return missing;
}

/**
 * Grants the hypervisor user access to a path.
 *
 * @param path - Path to update.
 * @param permissions - Access permissions.
 * @param defaultPermissions - Default directory permissions, or null.
 *
 * @example
 * await grantHypervisorAccess("/home/user", "--x", null);
 */
async function grantHypervisorAccess(
    path: string,
    permissions: string,
    defaultPermissions: null | string,
): Promise<void> {
    const specification = `u:${HYPERVISOR_USER}:${permissions}`;
    const argumentsList = ["setfacl", "-m", specification, path];
    await runPrivilegedOrExit(argumentsList);
    const hasDefaultPermissions = defaultPermissions !== null;

    if (hasDefaultPermissions) {
        const defaultSpecification = `u:${HYPERVISOR_USER}:${defaultPermissions}`;
        const defaultArguments = ["setfacl", "-d", "-m", defaultSpecification, path];
        await runPrivilegedOrExit(defaultArguments);
    }
}

/**
 * Installs mise tools and Bun dependencies.
 *
 * @example
 * await installDevelopmentDependencies();
 */
async function installDevelopmentDependencies(): Promise<void> {
    await runOrExit({ commandArguments: ["mise", "install"] });
    await runOrExit({ commandArguments: ["bun", "install"] });
}

/**
 * Installs host packages for desktop and server checks.
 *
 * @example
 * await installHostPackages();
 */
async function installHostPackages(): Promise<void> {
    const missing = await findMissingPackages(DEVELOPMENT_HOST_PACKAGES);
    const hasMissing = missing.length > 0;
    const hasInstalled = !hasMissing;

    if (hasInstalled) {
        writeProgress("Host packages are already installed.");

        return;
    }

    const names = missing.map((name) => `\`${name}\``).join(", ");
    writeProgress(`Installing host packages: ${names}.`);
    await runPrivilegedOrExit(["apt-get", "update"], true);
    const installArguments = ["apt-get", "install", "-y", "--no-install-recommends", ...missing];
    await runPrivilegedOrExit(installArguments, true);
    writeSuccess("Host packages installed.");
}

/**
 * Checks whether the base virtual machine SSH server is ready.
 *
 * @param address - Virtual machine IPv4 address, or null.
 *
 * @returns Whether SSH is ready.
 *
 * @example
 * const ready = await isBaseSshReady("192.168.122.10");
 */
async function isBaseSshReady(address: null | string): Promise<boolean> {
    const missing = address === null;

    if (missing) {
        return false;
    }

    const destination = `${TEST_USER_NAME}@${address}`;
    const sshArguments = ["ssh", "-i", SSH_KEY_PATH, ...SSH_OPTIONS, destination, "true"];
    const result = await runCommand({ commandArguments: sshArguments });
    const ready = result.exitCode === 0;

    return ready;
}

/**
 * Runs the developer setup command-line interface.
 *
 * @example
 * await main();
 */
async function main(): Promise<void> {
    try {
        await runSetup();
    } catch (error) {
        const message = errorMessage(error);
        exitWithError({ message });
    }
}

/**
 * Moves a base image from the legacy home directory.
 *
 * @example
 * await migrateLegacyBaseImage();
 */
async function migrateLegacyBaseImage(): Promise<void> {
    const legacyExists = await pathExists(LEGACY_BASE_IMAGE_PATH);
    const legacyMissing = !legacyExists;

    if (legacyMissing) {
        return;
    }

    const baseExists = await pathExists(BASE_IMAGE_PATH);

    if (baseExists) {
        return;
    }

    writeProgress("Moving existing desktop base image...");
    await ensureVirtualMachineDirectory();
    await validatePrivileges();
    const moveArguments = ["mv", LEGACY_BASE_IMAGE_PATH, BASE_IMAGE_PATH];
    await runPrivilegedOrExit(moveArguments);
}

/**
 * Allows the hypervisor user to read images and access the base image directory.
 *
 * @example
 * await prepareHypervisorAccess();
 */
async function prepareHypervisorAccess(): Promise<void> {
    await ensureVirtualMachineDirectory();
    await mkdir(IMAGE_CACHE_DIRECTORY, { recursive: true });

    const traversalDirectories = [
        HOME_DIRECTORY,
        join(HOME_DIRECTORY, ".cache"),
        join(HOME_DIRECTORY, ".cache/provision"),
    ];

    const checks = traversalDirectories.map(async (directory) => {
        const exists = await pathExists(directory);

        if (exists) {
            await grantHypervisorAccess(directory, "--x", null);
        }
    });

    await Promise.all(checks);
    await grantHypervisorAccess(IMAGE_CACHE_DIRECTORY, "r-x", "r--");
    await grantHypervisorAccess(VIRTUAL_MACHINE_DIRECTORY, "rwx", "rw-");
    const imageExists = await pathExists(DESKTOP_IMAGE_PATH);

    if (imageExists) {
        await grantHypervisorAccess(DESKTOP_IMAGE_PATH, "r--", null);
    }

    const baseExists = await pathExists(BASE_IMAGE_PATH);

    if (baseExists) {
        await grantHypervisorAccess(BASE_IMAGE_PATH, "rw-", null);
    }
}

/**
 * Adds privilege escalation when not running as root.
 *
 * @param commandArguments - Command arguments.
 *
 * @returns Privileged command arguments.
 *
 * @example
 * const commandArguments = privilegedArguments(["apt-get", "update"]);
 */
function privilegedArguments(commandArguments: Array<string>): Array<string> {
    const isRoot = process.getuid?.() === 0;

    if (isRoot) {
        return commandArguments;
    }

    return ["sudo", ...commandArguments];
}

/**
 * Reads the base virtual machine domain state.
 *
 * @returns Domain state.
 *
 * @example
 * const state = await readBaseDomainState();
 */
async function readBaseDomainState(): Promise<string> {
    const stateArguments = ["domstate", BASE_BUILDER_NAME];
    const stateResult = await runVirsh(stateArguments);
    ensureCommandSuccess(stateResult, "virsh domstate");
    const state = stateResult.stdout.trim();

    return state;
}

/**
 * Runs a privileged command and captures its output.
 *
 * @param commandArguments - Command arguments.
 * @param interactive - Whether to inherit terminal streams.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runPrivileged(["virsh", "net-info", "default"]);
 */
async function runPrivileged(commandArguments: Array<string>, interactive = false): Promise<CommandResult> {
    const argumentsWithPrivileges = privilegedArguments(commandArguments);

    return runCommand({
        commandArguments: argumentsWithPrivileges,
        interactive,
    });
}

/**
 * Runs a privileged command and exits on failure.
 *
 * @param commandArguments - Command arguments.
 * @param interactive - Whether to inherit terminal streams.
 *
 * @example
 * await runPrivilegedOrExit(["apt-get", "update"], true);
 */
async function runPrivilegedOrExit(commandArguments: Array<string>, interactive = false): Promise<void> {
    const argumentsWithPrivileges = privilegedArguments(commandArguments);

    await runOrExit({
        commandArguments: argumentsWithPrivileges,
        interactive,
    });
}

/**
 * Runs the developer setup steps.
 *
 * @example
 * await runSetup();
 */
async function runSetup(): Promise<void> {
    const commandArguments = readCommandArguments();
    const help = wantsHelp(commandArguments);

    if (help) {
        writeUsage(USAGE);

        return;
    }

    const unexpected = commandArguments.filter((argument) => argument !== "--force");
    const hasUnexpected = unexpected.length > 0;

    if (hasUnexpected) {
        const names = unexpected.join(", ");

        exitWithError({
            detail: "Only `--force` is supported.",
            message: `Unexpected arguments: \`${names}\``,
            nextSteps: [
                {
                    command: "install-dependencies --help",
                    kind: "command",
                },
            ],
        });
    }

    const force = commandArguments.includes("--force");
    process.chdir(DEVELOPMENT_DIRECTORY);
    writeReport({ title: "Developer setup" });
    writeInfo("");
    writeSectionHeading("Installing development dependencies");
    await installDevelopmentDependencies();
    writeSuccess("Development dependencies installed.");
    writeInfo("");
    writeSectionHeading("Installing host packages");
    await installHostPackages();
    await ensureMultipass();
    writeSuccess("Host packages ready.");
    writeInfo("");
    writeSectionHeading("Preparing test SSH key");
    const publicKey = await ensureSshKey();
    writeSuccess("Test SSH key ready.");
    writeInfo("");
    writeSectionHeading("Configuring libvirt");
    await ensureLibvirtGroup();
    await ensureLibvirtNetwork();
    writeSuccess("Libvirt ready.");
    writeInfo("");
    writeSectionHeading("Preparing desktop base virtual machine");
    await ensureBaseVirtualMachine(publicKey, force);
    writeSuccess("Developer setup complete.");
}

/**
 * Runs a virsh command, falling back to sudo when needed.
 *
 * @param commandArguments - Arguments for virsh.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runVirsh(["domstate", "provision-base-builder"]);
 */
async function runVirsh(commandArguments: Array<string>): Promise<CommandResult> {
    const argumentsList = ["virsh", ...commandArguments];
    const directResult = await runCommand({ commandArguments: argumentsList });
    const succeeded = directResult.exitCode === 0;

    if (succeeded) {
        return directResult;
    }

    const errorOutput = `${directResult.stderr}\n${directResult.stdout}`;

    const permissionError =
        errorOutput.includes("Permission denied") ||
        errorOutput.includes("Failed to connect") ||
        errorOutput.includes("authentication unavailable");

    const directOnly = !permissionError;

    if (directOnly) {
        return directResult;
    }

    writeProgress("Administrator access is required for libvirt.");
    await validatePrivileges();
    return runPrivileged(argumentsList);
}

/**
 * Prompts for and caches sudo credentials.
 *
 * @example
 * await validatePrivileges();
 */
async function validatePrivileges(): Promise<void> {
    const isRoot = process.getuid?.() === 0;

    if (isRoot) {
        return;
    }

    await runOrExit({
        commandArguments: ["sudo", "--validate"],
        interactive: true,
    });
}

/**
 * Finds the base virtual machine IPv4 address.
 *
 * @returns IPv4 address, or null when unavailable.
 *
 * @example
 * const address = await virtualMachineAddress();
 */
async function virtualMachineAddress(): Promise<null | string> {
    const addressArguments = ["domifaddr", BASE_BUILDER_NAME, "--source", "lease"];
    const result = await runVirsh(addressArguments);
    const failed = result.exitCode !== 0;

    if (failed) {
        return null;
    }

    return parseVirtualMachineAddress(result.stdout);
}

/**
 * Checks whether the libvirt image directory is ready.
 *
 * @returns Whether the directory exists and is owned by the current user.
 *
 * @example
 * const ready = await virtualMachineDirectoryReady();
 */
async function virtualMachineDirectoryReady(): Promise<boolean> {
    const exists = await pathExists(VIRTUAL_MACHINE_DIRECTORY);
    const missing = !exists;

    if (missing) {
        return false;
    }

    const statistics = await stat(VIRTUAL_MACHINE_DIRECTORY);
    const currentUserId = process.getuid?.();
    const ownerMatches = statistics.uid === currentUserId;

    return ownerMatches;
}

/**
 * Waits for the base virtual machine to shut down.
 *
 * @param attempt - Current attempt number.
 *
 * @throws {Error} When shutdown times out.
 *
 * @example
 * await waitForBaseShutdown();
 */
async function waitForBaseShutdown(attempt = 0): Promise<void> {
    const state = await readBaseDomainState();
    const stopped = state === "shut off";

    if (stopped) {
        return;
    }

    const exhausted = attempt + 1 >= SHUTDOWN_ATTEMPTS;

    if (exhausted) {
        throw new Error("Timed out waiting for the desktop base virtual machine to shut down.");
    }

    await Bun.sleep(VIRTUAL_MACHINE_DELAY_MS);
    await waitForBaseShutdown(attempt + 1);
}

/**
 * Waits for SSH access to the installed base virtual machine.
 *
 * @param attempt - Current attempt number.
 *
 * @returns SSH address.
 *
 * @throws {Error} When SSH access times out.
 *
 * @example
 * const address = await waitForBaseSsh();
 */
async function waitForBaseSsh(attempt = 0): Promise<string> {
    const address = await virtualMachineAddress();
    const ready = await isBaseSshReady(address);
    const reached = ready && address !== null;
    const confirmedAddress = address ?? "";

    if (reached) {
        return confirmedAddress;
    }

    const exhausted = attempt + 1 >= STARTUP_ATTEMPTS;

    if (exhausted) {
        throw new Error("Timed out waiting for the installed desktop system.");
    }

    await Bun.sleep(VIRTUAL_MACHINE_DELAY_MS);
    return waitForBaseSsh(attempt + 1);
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
