import { resolve } from "node:path";

const DEFAULT_USERNAME = "hursh";
const PROFILES: Array<string> = ["desktop", "server"];
const SSH_PORT = 22;
const VIRTUAL_MACHINE_REPOSITORY = "~/provision";
const DESKTOP_PROFILES = new Set(["desktop"]);

const DESKTOP_INSTRUCTIONS = [
    "Sign in to 1Password in the virtual machine.",
    "Enable CLI integration and the SSH agent in 1Password.",
    "Open Ghostty with Super+Return in the virtual machine.",
    `The repository is in \`${VIRTUAL_MACHINE_REPOSITORY}\`.`,
];

const SERVER_INSTRUCTIONS = [
    "Sign in to 1Password CLI in the virtual machine: `eval $(op account add --signin)`.",
    "Confirm CLI access with `op vault list`.",
    `The repository is in \`${VIRTUAL_MACHINE_REPOSITORY}\`.`,
];

const DESKTOP_CHECKLIST = [
    "Authentication works: `setup-authentication desktop` succeeds; `gh auth status` and `ssh-add -l` pass.",
    "Docker works: `docker info` succeeds.",
    `Rebuild works: \`cd ${VIRTUAL_MACHINE_REPOSITORY} && nixos-rebuild build --flake ./system#desktop\` succeeds.`,
    "Reboot works: `sudo reboot`; login and desktop return.",
    "Hyprland starts: wallpaper, Waybar, and notifications appear.",
    "Shortcuts work: Super+Return, Super+R, workspaces, and Super+L.",
    "Waybar shows workspaces, window title, battery, and clock.",
    "Thunar opens with Super+E and shows files.",
    "Fonts render: Comic Code, Nunito, Ubuntu Sans, and Nerd Font Symbols.",
    "Shell opens with expected prompt, completion, and aliases.",
    "Neovim launches in Ghostty with expected configuration.",
    "OpenCode launches with the DeepSeek provider configured.",
    "Vivaldi launches with expected policies, extensions, and settings.",
];

const SERVER_CHECKLIST = [
    "GitHub auth works: `setup-authentication server` succeeds; `gh auth status` passes.",
    "Docker works: `docker info` succeeds.",
    `Rebuild works: \`cd ${VIRTUAL_MACHINE_REPOSITORY} && nixos-rebuild build --flake ./system#server\` succeeds.`,
    "Reboot works: `sudo reboot`; SSH returns.",
    "Shell opens with expected prompt, completion, and aliases.",
    "SSH works with the generated test key: reconnect from your host using the printed SSH command.",
];

const INSTALLER_DESKTOP_CHECKLIST = ["Installed system boots from disk with systemd-boot.", ...DESKTOP_CHECKLIST];

const INSTALLER_SERVER_CHECKLIST = [
    "Installed system boots from disk with systemd-boot.",
    "Hostname is `server`: `hostname` prints `server`.",
    "GitHub auth works: `setup-authentication server` succeeds; `gh auth status` passes.",
    "Docker works: `docker info` succeeds.",
    `Rebuild works: \`cd ${VIRTUAL_MACHINE_REPOSITORY} && nixos-rebuild build --flake ./system#server\` succeeds.`,
    "Reboot works: `sudo reboot`; console login returns.",
    "Shell opens with expected prompt, completion, and aliases.",
];

const INSTALLER_DESKTOP_INSTRUCTIONS = [
    "Sign in to 1Password in the installed virtual machine.",
    "Enable CLI integration and the SSH agent in 1Password.",
    `The repository is in \`${VIRTUAL_MACHINE_REPOSITORY}\`.`,
    "Answer the checklist here while using the QEMU window.",
];

const INSTALLER_SERVER_INSTRUCTIONS = [
    "Sign in to 1Password CLI in the installed virtual machine: `eval $(op account add --signin)`.",
    "Confirm CLI access with `op vault list`.",
    `The repository is in \`${VIRTUAL_MACHINE_REPOSITORY}\`.`,
    "Answer the checklist here while using the QEMU window.",
];

/**
 * Builds the Nix expression for a disposable end-to-end VM.
 *
 * @param options - Repository, profile, and connection details.
 *
 * @returns Nix expression text.
 *
 * @example
 * const expression = buildEndToEndVirtualMachineExpression(options);
 */
function buildEndToEndVirtualMachineExpression(options: EndToEndVirtualMachineExpressionOptions): string {
    const repositoryRoot = resolve(options.repositoryRoot);
    const flakeReference = quoteNixString(`path:${repositoryRoot}/system`);
    const modulePath = quoteNixString(`${repositoryRoot}/system/source/tests/end-to-end-virtual-machine.nix`);

    return [
        "let",
        `  flake = builtins.getFlake ${flakeReference};`,
        "in",
        `import ${modulePath} {`,
        "  inherit flake;",
        `  profile = ${quoteNixString(options.profile)};`,
        `  username = ${quoteNixString(options.username ?? DEFAULT_USERNAME)};`,
        `  publicKey = ${quoteNixString(options.publicKey)};`,
        "}",
    ].join("\n");
}

/**
 * Builds the QEMU environment overrides for a VM run.
 *
 * @param options - Paths and QEMU options.
 *
 * @returns Environment overrides.
 *
 * @example
 * const environment = buildRunnerEnvironment(options);
 */
function buildRunnerEnvironment(options: RunnerEnvironmentOptions): Record<string, string> {
    return {
        NIX_DISK_IMAGE: options.diskImage,
        QEMU_NET_OPTS: options.networkOptions,
        QEMU_OPTS: options.qemuOptions,
        SHARED_DIR: options.sharedDirectory,
        TMPDIR: options.temporaryDirectory,
    };
}

/**
 * Builds SSH arguments for the disposable VM.
 *
 * @param options - Connection details.
 *
 * @returns SSH argument list.
 *
 * @example
 * const args = buildSshArguments(options);
 */
function buildSshArguments(options: SshCommandOptions): Array<string> {
    const argumentsList = [
        "ssh",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=5",
        "-o",
        "StrictHostKeyChecking=no",
        "-o",
        "UserKnownHostsFile=/dev/null",
        "-o",
        "LogLevel=ERROR",
        "-i",
        options.identityPath,
        "-p",
        String(options.port),
        `${options.username}@127.0.0.1`,
    ];

    const command = options.command;
    const hasNoCommand = command === undefined;

    if (hasNoCommand) {
        return argumentsList;
    }

    return [...argumentsList, command];
}

/**
 * Lists manual checklist items for a profile.
 *
 * @param profile - Active profile.
 *
 * @returns Profile-specific checklist items.
 *
 * @example
 * const items = checklistFor("desktop");
 */
function checklistFor(profile: string): Array<string> {
    const isDesktop = DESKTOP_PROFILES.has(profile);

    if (isDesktop) {
        return [...DESKTOP_CHECKLIST];
    }

    return [...SERVER_CHECKLIST];
}

/**
 * Formats an SSH command for display.
 *
 * @param options - Connection details.
 *
 * @returns SSH command text.
 *
 * @example
 * const command = formatSshCommand(options);
 */
function formatSshCommand(options: SshCommandOptions): string {
    const port = String(options.port);

    return [
        "ssh",
        "-i",
        options.identityPath,
        "-p",
        port,
        "-o",
        "StrictHostKeyChecking=no",
        "-o",
        "UserKnownHostsFile=/dev/null",
        `${options.username}@127.0.0.1`,
    ].join(" ");
}

/**
 * Lists installer checklist items for a profile.
 *
 * @param profile - Active profile.
 *
 * @returns Installer checklist items.
 *
 * @example
 * const items = installerChecklistFor("desktop");
 */
function installerChecklistFor(profile: string): Array<string> {
    const isDesktop = DESKTOP_PROFILES.has(profile);

    if (isDesktop) {
        return [...INSTALLER_DESKTOP_CHECKLIST];
    }

    return [...INSTALLER_SERVER_CHECKLIST];
}

/**
 * Lists installer setup instructions for a profile.
 *
 * @param profile - Active profile.
 *
 * @returns Profile-specific installer instructions.
 *
 * @example
 * const instructions = installerInstructionsFor("desktop");
 */
function installerInstructionsFor(profile: string): Array<string> {
    const isDesktop = DESKTOP_PROFILES.has(profile);

    if (isDesktop) {
        return [...INSTALLER_DESKTOP_INSTRUCTIONS];
    }

    return [...INSTALLER_SERVER_INSTRUCTIONS];
}

/**
 * Lists manual setup instructions for a profile.
 *
 * @param options - Profile and displayed SSH command.
 *
 * @returns Profile-specific instructions.
 *
 * @example
 * const instructions = instructionsFor({ profile: "desktop", sshCommand });
 */
function instructionsFor(options: InstructionsOptions): Array<string> {
    const isDesktop = DESKTOP_PROFILES.has(options.profile);

    if (isDesktop) {
        const optionalSsh = `Optional SSH: \`${options.sshCommand}\`.`;

        return [...DESKTOP_INSTRUCTIONS, optionalSsh];
    }

    const connection = `SSH into the VM: \`${options.sshCommand}\`.`;

    return [connection, ...SERVER_INSTRUCTIONS];
}

/**
 * Checks whether a profile is a desktop profile.
 *
 * @param profile - Active profile.
 *
 * @returns Whether the profile is a desktop profile.
 *
 * @example
 * const desktop = isDesktopProfile("desktop");
 */
function isDesktopProfile(profile: string): boolean {
    return DESKTOP_PROFILES.has(profile);
}

/**
 * Parses one checklist answer.
 *
 * @param answer - Raw user answer.
 *
 * @returns Parsed answer, or null when invalid.
 *
 * @example
 * const answer = parseChecklistAnswer("y");
 */
function parseChecklistAnswer(answer: string): ChecklistAnswer | null {
    const normalized = answer.trim().toLowerCase();
    const passed = normalized === "y" || normalized === "yes";

    if (passed) {
        return "pass";
    }

    const failed = normalized === "n" || normalized === "no";

    if (failed) {
        return "fail";
    }

    const skipped = normalized === "s" || normalized === "skip";

    if (skipped) {
        return "skip";
    }

    return null;
}

/**
 * Lists automated SSH prechecks for a profile.
 *
 * @param profile - Active profile.
 *
 * @returns Shell commands and expectations.
 *
 * @example
 * const checks = prechecksFor("server");
 */
function prechecksFor(profile: string): Array<Precheck> {
    const commonChecks: Array<Precheck> = [
        {
            command: "hostname",
            expected: profile,
            label: "Hostname",
        },
        {
            command: "systemctl is-active docker.service",
            expected: "active",
            label: "Docker",
        },
        {
            command: "command -v git",
            label: "Git",
        },
        {
            command: "command -v bun",
            label: "Bun",
        },
        {
            command: "command -v op",
            label: "1Password CLI",
        },
        {
            command: "test -e /home/hursh/.bashrc",
            label: "Bash config",
        },
        {
            command: "test -e /home/hursh/.gitconfig",
            label: "Git config",
        },
        {
            command: "test -e /home/hursh/.agents/skills",
            label: "Agent skills",
        },
    ];

    const server = !isDesktopProfile(profile);

    if (server) {
        return commonChecks;
    }

    const desktopChecks: Array<Precheck> = [
        {
            command: "command -v vivaldi",
            label: "Vivaldi",
        },
        {
            command: "command -v Hyprland",
            label: "Hyprland",
        },
        {
            command: "command -v waybar",
            label: "Waybar",
        },
        {
            command: "command -v mako",
            label: "Mako",
        },
        {
            command: "command -v thunar",
            label: "Thunar",
        },
        {
            command: "command -v overskride",
            label: "Overskride",
        },
        {
            command: "command -v pwvucontrol",
            label: "Pwvucontrol",
        },
        {
            command: "command -v nm-connection-editor",
            label: "Network editor",
        },
        {
            command: "test -s /etc/greetd/regreet.toml",
            label: "ReGreet",
        },
        {
            command: "bash -lc 'command -v nvim'",
            label: "Neovim",
        },
        {
            command: "bash -lc 'command -v opencode'",
            label: "OpenCode",
        },
        {
            command: "test -s /etc/vivaldi/policies/managed/policies.json",
            label: "Vivaldi policy",
        },
        {
            command: "test -s /etc/vivaldi/policies/managed/extensions.json",
            label: "Vivaldi extensions",
        },
        {
            command: "grep -q vivaldi-bin /etc/1password/custom_allowed_browsers",
            label: "1Password Vivaldi",
        },
        {
            command: "fc-match 'Comic Code Ligatures' | grep -qi 'Comic Code'",
            label: "Comic Code",
        },
        {
            command: "fc-match 'Nunito' | grep -qi 'Nunito'",
            label: "Nunito",
        },
        {
            command: "fc-match 'Symbols Nerd Font' | grep -qi 'Symbols Nerd Font'",
            label: "Nerd Font Symbols",
        },
        {
            command: "test -s /home/hursh/.config/dconf/user",
            label: "Dconf database",
        },
        {
            command: "command -v 1password",
            label: "1Password GUI",
        },
    ];

    return [...commonChecks, ...desktopChecks];
}

/**
 * Quotes a value as a Nix string.
 *
 * @param value - Text to quote.
 *
 * @returns Quoted Nix string literal.
 *
 * @example
 * const quoted = quoteNixString("desktop");
 */
function quoteNixString(value: string): string {
    return JSON.stringify(value);
}

interface ChecklistResult {
    /** Parsed answer. */
    answer: ChecklistAnswer;
    /** Checklist item text. */
    item: string;
}

interface EndToEndVirtualMachineExpressionOptions {
    /** Active profile. */
    profile: string;
    /** SSH public key for the test user. */
    publicKey: string;
    /** Absolute repository path. */
    repositoryRoot: string;
    /** Test username. */
    username?: string;
}

interface InstructionsOptions {
    /** Active profile. */
    profile: string;
    /** Printed SSH command. */
    sshCommand: string;
}

interface Precheck {
    /** Shell command to run over SSH. */
    command: string;
    /** Expected trimmed output, when fixed. */
    expected?: string;
    /** Row label. */
    label: string;
}

interface RunnerEnvironmentOptions {
    /** Disk image path. */
    diskImage: string;
    /** QEMU network options. */
    networkOptions: string;
    /** QEMU options. */
    qemuOptions: string;
    /** Shared directory path. */
    sharedDirectory: string;
    /** Temporary directory path. */
    temporaryDirectory: string;
}

interface SshCommandOptions {
    /** Optional remote command. */
    command?: string;
    /** SSH identity path. */
    identityPath: string;
    /** Forwarded SSH port. */
    port: number;
    /** Remote username. */
    username: string;
}

type ChecklistAnswer = "fail" | "pass" | "skip";

export {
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
    VIRTUAL_MACHINE_REPOSITORY,
};
export type { ChecklistAnswer, ChecklistResult, Precheck };
