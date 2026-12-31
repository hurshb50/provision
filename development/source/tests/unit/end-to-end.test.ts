import { describe, expect, it } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    buildEndToEndVirtualMachineExpression,
    buildRunnerEnvironment,
    buildSshArguments,
    checklistFor,
    DEFAULT_USERNAME,
    formatSshCommand,
    installerChecklistFor,
    installerInstructionsFor,
    instructionsFor,
    isDesktopProfile,
    parseChecklistAnswer,
    prechecksFor,
    PROFILES,
    SSH_PORT,
} from "../../modules/end-to-end.ts";

const TEST_PORT = 2222;
const TEST_ROOT = tmpdir();
const TEST_IDENTITY = join(TEST_ROOT, "test-key");
const TEST_DISK_IMAGE = join(TEST_ROOT, "desktop.qcow2");
const TEST_SHARED_DIRECTORY = join(TEST_ROOT, "shared");
const TEST_RUN_DIRECTORY = join(TEST_ROOT, "run");
const TEST_PUBLIC_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITest test@example";
const TEST_REPOSITORY = "/home/hursh/provision";

describe("end-to-end helpers", () => {
    it("recognizes desktop profiles", () => {
        const desktop = isDesktopProfile("desktop");
        const server = isDesktopProfile("server");
        expect(desktop).toBe(true);
        expect(server).toBe(false);
    });

    it("defines exactly two profiles", () => {
        expect(PROFILES).toEqual(["desktop", "server"]);
    });

    it("defaults to the hursh username", () => {
        expect(DEFAULT_USERNAME).toBe("hursh");
    });

    it("builds desktop checklist items", () => {
        const items = checklistFor("desktop");
        const combined = items.join("\n");
        const authIndex = items.findIndex((item) => item.includes("Authentication works"));
        const dockerIndex = items.findIndex((item) => item.includes("Docker works"));
        const rerunIndex = items.findIndex((item) => item.includes("Rebuild works"));
        const rebootIndex = items.findIndex((item) => item.includes("Reboot works"));
        const hyprlandIndex = items.findIndex((item) => item.includes("Hyprland starts"));
        const shortcutsIndex = items.findIndex((item) => item.includes("Shortcuts work"));
        const waybarIndex = items.findIndex((item) => item.includes("Waybar shows"));
        const thunarIndex = items.findIndex((item) => item.includes("Thunar opens"));
        const neovimIndex = items.findIndex((item) => item.includes("Neovim"));
        const openCodeIndex = items.findIndex((item) => item.includes("OpenCode"));
        const vivaldiIndex = items.findIndex((item) => item.includes("Vivaldi"));
        const fontsIndex = items.findIndex((item) => item.includes("Fonts"));
        expect(combined).toContain("setup-authentication desktop");
        expect(combined).toContain("gh auth status");
        expect(combined).toContain("ssh-add -l");
        expect(combined).toContain("cd ~/provision && nixos-rebuild build --flake ./system#desktop");
        expect(combined).toContain("Comic Code");
        expect(combined).toContain("Nunito");
        expect(combined).toContain("Nerd Font Symbols");
        expect(combined).not.toContain("test key");
        expect(authIndex).toBeGreaterThanOrEqual(0);
        expect(authIndex).toBeLessThan(dockerIndex);
        expect(dockerIndex).toBeLessThan(rerunIndex);
        expect(rerunIndex).toBeLessThan(rebootIndex);
        expect(rebootIndex).toBeLessThan(hyprlandIndex);
        expect(hyprlandIndex).toBeLessThan(shortcutsIndex);
        expect(shortcutsIndex).toBeLessThan(waybarIndex);
        expect(waybarIndex).toBeLessThan(thunarIndex);
        expect(thunarIndex).toBeLessThan(fontsIndex);
        expect(fontsIndex).toBeLessThan(neovimIndex);
        expect(neovimIndex).toBeLessThan(openCodeIndex);
        expect(openCodeIndex).toBeLessThan(vivaldiIndex);
    });

    it("builds server checklist items", () => {
        const items = checklistFor("server");
        const combined = items.join("\n");
        const authIndex = items.findIndex((item) => item.includes("GitHub auth works"));
        const dockerIndex = items.findIndex((item) => item.includes("Docker works"));
        const rerunIndex = items.findIndex((item) => item.includes("Rebuild works"));
        const rebootIndex = items.findIndex((item) => item.includes("Reboot works"));
        const shellIndex = items.findIndex((item) => item.includes("Shell opens"));
        expect(combined).toContain("setup-authentication server");
        expect(combined).toContain("gh auth status");
        expect(combined).toContain("cd ~/provision && nixos-rebuild build --flake ./system#server");
        expect(combined).toContain("SSH works");
        expect(combined).not.toContain("Comic Code");
        expect(items[0]).toContain("GitHub auth works");
        expect(authIndex).toBeLessThan(dockerIndex);
        expect(dockerIndex).toBeLessThan(rerunIndex);
        expect(rerunIndex).toBeLessThan(rebootIndex);
        expect(rebootIndex).toBeLessThan(shellIndex);
    });

    it("builds installer desktop checklist items", () => {
        const items = installerChecklistFor("desktop");
        const combined = items.join("\n");
        expect(items[0]).toContain("boots from disk with systemd-boot");
        expect(combined).toContain("setup-authentication desktop");
        expect(combined).toContain("Hyprland starts");
        expect(combined).not.toContain("SSH works with the generated test key");
        expect(combined).not.toContain("Hostname");
    });

    it("builds installer server checklist items", () => {
        const items = installerChecklistFor("server");
        const combined = items.join("\n");
        expect(items[0]).toContain("boots from disk with systemd-boot");
        expect(combined).toContain("Hostname is `server`");
        expect(combined).toContain("console login returns");
        expect(combined).not.toContain("test key");
        expect(combined).not.toContain("Comic Code");
    });

    it("builds installer instructions", () => {
        const desktop = installerInstructionsFor("desktop").join("\n");
        const server = installerInstructionsFor("server").join("\n");
        expect(desktop).toContain("Sign in to 1Password in the installed virtual machine");
        expect(desktop).toContain("QEMU window");
        expect(server).toContain("op account add --signin");
        expect(server).toContain("op vault list");
        expect(server).toContain("QEMU window");
    });

    it("builds profile-specific instructions", () => {
        const sshCommand = formatSshCommand({
            identityPath: TEST_IDENTITY,
            port: TEST_PORT,
            username: DEFAULT_USERNAME,
        });

        const desktop = instructionsFor({
            profile: "desktop",
            sshCommand,
        });

        const server = instructionsFor({
            profile: "server",
            sshCommand,
        });

        const desktopText = desktop.join("\n");
        const serverText = server.join("\n");
        expect(desktop[0]).toContain("Sign in to 1Password in the virtual machine");
        expect(desktopText).toContain("Open Ghostty");
        expect(desktopText).toContain("Optional SSH");
        expect(desktopText).toContain(sshCommand);
        expect(desktopText).toContain("CLI integration");
        expect(desktopText).toContain("SSH agent");
        expect(desktopText).toContain("~/provision");
        expect(server[0]).toContain(sshCommand);
        expect(serverText).toContain("op account add --signin");
        expect(serverText).toContain("op vault list");
        expect(serverText).toContain("~/provision");
    });

    it("builds a Nix virtual machine expression", () => {
        const expression = buildEndToEndVirtualMachineExpression({
            profile: "desktop",
            publicKey: TEST_PUBLIC_KEY,
            repositoryRoot: TEST_REPOSITORY,
        });

        expect(expression).toContain(`path:${TEST_REPOSITORY}/system`);
        expect(expression).toContain(`${TEST_REPOSITORY}/system/source/tests/end-to-end-virtual-machine.nix`);
        expect(expression).toContain('profile = "desktop"');
        expect(expression).toContain('username = "hursh"');
        expect(expression).toContain(TEST_PUBLIC_KEY);
        expect(expression).toContain("builtins.getFlake");
        expect(expression).toContain("inherit flake");
    });

    it("normalizes a repository root with a trailing slash", () => {
        const expression = buildEndToEndVirtualMachineExpression({
            profile: "desktop",
            publicKey: TEST_PUBLIC_KEY,
            repositoryRoot: `${TEST_REPOSITORY}/`,
        });

        expect(expression).toContain(`path:${TEST_REPOSITORY}/system"`);
        expect(expression).not.toContain(`${TEST_REPOSITORY}//`);
    });

    it("uses an optional username in the Nix expression", () => {
        const expression = buildEndToEndVirtualMachineExpression({
            profile: "server",
            publicKey: TEST_PUBLIC_KEY,
            repositoryRoot: TEST_REPOSITORY,
            username: "tester",
        });

        expect(expression).toContain('username = "tester"');
        expect(expression).not.toContain('username = "hursh"');
    });

    it("escapes Nix string values", () => {
        const expression = buildEndToEndVirtualMachineExpression({
            profile: "server",
            publicKey: 'ssh-ed25519 AAAA "quoted" \\ value',
            repositoryRoot: TEST_REPOSITORY,
        });

        expect(expression).toContain('\\"quoted\\"');
        expect(expression).toContain("\\\\ value");
    });

    it("builds QEMU runner environment overrides", () => {
        const environment = buildRunnerEnvironment({
            diskImage: TEST_DISK_IMAGE,
            networkOptions: "hostfwd=tcp:127.0.0.1:2222-:22",
            qemuOptions: "",
            sharedDirectory: TEST_SHARED_DIRECTORY,
            temporaryDirectory: TEST_RUN_DIRECTORY,
        });

        expect(environment).toEqual({
            NIX_DISK_IMAGE: TEST_DISK_IMAGE,
            QEMU_NET_OPTS: "hostfwd=tcp:127.0.0.1:2222-:22",
            QEMU_OPTS: "",
            SHARED_DIR: TEST_SHARED_DIRECTORY,
            TMPDIR: TEST_RUN_DIRECTORY,
        });
    });

    it("builds SSH arguments", () => {
        const argumentsList = buildSshArguments({
            identityPath: TEST_IDENTITY,
            port: TEST_PORT,
            username: DEFAULT_USERNAME,
        });

        const portText = String(TEST_PORT);
        expect(argumentsList).toContain("BatchMode=yes");
        expect(argumentsList[0]).toBe("ssh");
        expect(argumentsList).toContain("StrictHostKeyChecking=no");
        expect(argumentsList).toContain("UserKnownHostsFile=/dev/null");
        expect(argumentsList).toContain("-i");
        expect(argumentsList).toContain(TEST_IDENTITY);
        expect(argumentsList).toContain("-p");
        expect(argumentsList).toContain(portText);
        expect(argumentsList).toContain("hursh@127.0.0.1");
        expect(argumentsList).not.toContain("true");
    });

    it("appends an SSH command when provided", () => {
        const argumentsList = buildSshArguments({
            command: "hostname",
            identityPath: TEST_IDENTITY,
            port: TEST_PORT,
            username: DEFAULT_USERNAME,
        });

        const lastArgument = argumentsList.at(-1);
        expect(lastArgument).toBe("hostname");
    });

    it("formats an SSH command", () => {
        const command = formatSshCommand({
            identityPath: TEST_IDENTITY,
            port: TEST_PORT,
            username: DEFAULT_USERNAME,
        });

        const portText = String(TEST_PORT);
        expect(command).toContain(`ssh -i ${TEST_IDENTITY}`);
        expect(command).toContain(`-p ${portText}`);
        expect(command).toContain("StrictHostKeyChecking=no");
        expect(command).toContain("UserKnownHostsFile=/dev/null");
        expect(command).toContain("hursh@127.0.0.1");
    });

    it("parses checklist answers", () => {
        const yes = parseChecklistAnswer("y");
        const fullYes = parseChecklistAnswer("yes");
        const paddedYes = parseChecklistAnswer(" Y ");
        const no = parseChecklistAnswer("n");
        const fullNo = parseChecklistAnswer("no");
        const skipped = parseChecklistAnswer("s");
        const fullSkip = parseChecklistAnswer("skip");
        const maybe = parseChecklistAnswer("maybe");
        const empty = parseChecklistAnswer("");
        expect(yes).toBe("pass");
        expect(fullYes).toBe("pass");
        expect(paddedYes).toBe("pass");
        expect(no).toBe("fail");
        expect(fullNo).toBe("fail");
        expect(skipped).toBe("skip");
        expect(fullSkip).toBe("skip");
        expect(maybe).toBeNull();
        expect(empty).toBeNull();
    });

    it("builds shared and desktop prechecks", () => {
        const serverChecks = prechecksFor("server");
        const desktopChecks = prechecksFor("desktop");
        const serverLabels = serverChecks.map((check) => check.label);
        const desktopLabels = desktopChecks.map((check) => check.label);
        const hostnameCheck = serverChecks.find((check) => check.label === "Hostname");
        const desktopHostname = desktopChecks.find((check) => check.label === "Hostname");
        expect(serverLabels).toContain("Hostname");
        expect(serverLabels).toContain("Docker");
        expect(serverLabels).toContain("Git");
        expect(serverLabels).toContain("Bun");
        expect(serverLabels).toContain("1Password CLI");
        expect(serverLabels).not.toContain("Vivaldi");
        expect(desktopLabels).toContain("Vivaldi");
        expect(desktopLabels).toContain("Hyprland");
        expect(desktopLabels).toContain("Waybar");
        expect(desktopLabels).toContain("Mako");
        expect(desktopLabels).toContain("Thunar");
        expect(desktopLabels).toContain("Overskride");
        expect(desktopLabels).toContain("Pwvucontrol");
        expect(desktopLabels).toContain("Network editor");
        expect(desktopLabels).toContain("ReGreet");
        expect(desktopLabels).toContain("Neovim");
        expect(desktopLabels).toContain("OpenCode");
        expect(desktopLabels).toContain("Vivaldi policy");
        expect(desktopLabels).toContain("Vivaldi extensions");
        expect(desktopLabels).toContain("1Password Vivaldi");
        expect(desktopLabels).toContain("Dconf database");
        expect(hostnameCheck?.expected).toBe("server");
        expect(desktopHostname?.expected).toBe("desktop");
        expect(desktopChecks.length).toBeGreaterThan(serverChecks.length);
    });

    it("matches the VM SSH port", () => {
        expect(SSH_PORT).toBe(22);
    });
});
