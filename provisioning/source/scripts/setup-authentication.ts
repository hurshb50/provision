#!/usr/bin/env bun

import { homedir } from "node:os";

import { readCommandArguments, wantsHelp } from "../modules/arguments.ts";
import { requireCommands, runCommand, runOrExit } from "../modules/command.ts";
import { isSocket } from "../modules/files.ts";
import { readSecret } from "../modules/one-password.ts";
import {
    type ListItem,
    type Report,
    type Row,
    type Section,
    writeErrorReport,
    writeReport,
    writeUsage,
} from "../modules/terminal.ts";

const COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const DEFAULT_VAULT = "Personal";
const EXIT_FAILURE = 1;
const KEY_TITLE = "provision-personal";
const REQUIRED_COMMANDS = ["gh", "op"];

const USAGE = `Usage: setup-authentication [REFERENCE]

Set up GitHub and the shared SSH key using 1Password.

Arguments:
  REFERENCE   1Password token reference; GITHUB_TOKEN_REFERENCE overrides it.

Options:
  -h, --help  Show this help.`;

/**
 * Builds the authenticated report.
 *
 * @param reference - GitHub token reference.
 * @param isDesktop - Whether the active profile is desktop.
 *
 * @returns Authentication report.
 *
 * @example
 * const report = await buildAuthenticatedReport("op://Personal/GitHub/token", true);
 */
async function buildAuthenticatedReport(reference: string, isDesktop: boolean): Promise<Report> {
    const profileSections = isDesktop ? await buildDesktopSections(reference) : await buildServerSections(reference);
    const sections = [buildSessionSection(), ...profileSections];
    const warningRows = warningRowsFrom(sections);
    const hasWarnings = warningRows.length > 0;
    const nextSteps = hasWarnings ? buildWarningNextSteps(warningRows) : buildDoctorNextSteps();

    return {
        nextSteps,
        sections,
        title: "Authentication setup",
    };
}

/**
 * Builds desktop profile sections.
 *
 * @param reference - GitHub token reference.
 *
 * @returns Desktop sections.
 *
 * @example
 * const sections = await buildDesktopSections("op://Personal/GitHub/token");
 */
async function buildDesktopSections(reference: string): Promise<Array<Section>> {
    const keyRow = await ensureSshKey();
    const githubRows = await signIn(reference);
    const agentRows = await checkAgent();

    return [
        {
            rows: [keyRow],
            title: "SSH key",
        },
        {
            rows: githubRows,
            title: "GitHub",
        },
        {
            rows: agentRows,
            title: "SSH agent",
        },
    ];
}

/**
 * Builds the doctor next-step command.
 *
 * @returns Ordered next steps.
 *
 * @example
 * const steps = buildDoctorNextSteps();
 */
function buildDoctorNextSteps(): Array<ListItem> {
    return [
        {
            command: "mise run doctor",
            kind: "command",
        },
    ];
}

/**
 * Builds server profile sections.
 *
 * @param reference - GitHub token reference.
 *
 * @returns Server sections.
 *
 * @example
 * const sections = await buildServerSections("op://Personal/GitHub/token");
 */
async function buildServerSections(reference: string): Promise<Array<Section>> {
    const githubRows = await signIn(reference);

    return [
        {
            rows: githubRows,
            title: "GitHub",
        },
    ];
}

/**
 * Builds the session section for a signed-in user.
 *
 * @returns Session section.
 *
 * @example
 * const section = buildSessionSection();
 */
function buildSessionSection(): Section {
    return {
        rows: [
            {
                label: "1Password",
                status: "pass",
                value: "Signed in",
            },
        ],
        title: "Session",
    };
}

/**
 * Builds the signed-out report.
 *
 * @param isDesktop - Whether the active profile is desktop.
 *
 * @returns Authentication setup report.
 *
 * @example
 * const report = buildSignedOutReport(true);
 */
function buildSignedOutReport(isDesktop: boolean): Report {
    const nextSteps = isDesktop ? desktopSignInSteps() : serverSignInSteps();

    return {
        nextSteps,
        sections: [
            {
                rows: [
                    {
                        label: "1Password",
                        status: "fail",
                        value: "Not signed in",
                    },
                ],
                title: "Session",
            },
        ],
        title: "Authentication setup",
    };
}

/**
 * Builds recovery steps for authentication warnings.
 *
 * @param warningRows - Warning rows.
 *
 * @returns Ordered next steps.
 *
 * @example
 * const steps = buildWarningNextSteps(warningRows);
 */
function buildWarningNextSteps(warningRows: Array<Row>): Array<ListItem> {
    const actions = warningRows.flatMap((row) => warningStep(row));

    return [
        ...actions,
        {
            command: "mise run setup-authentication",
            kind: "command",
        },
    ];
}

/**
 * Checks the 1Password SSH agent and its keys.
 *
 * @returns Agent rows.
 *
 * @example
 * const rows = await checkAgent();
 */
async function checkAgent(): Promise<Array<Row>> {
    const home = homedir();
    const socket = `${home}/.1password/agent.sock`;
    const present = await isSocket(socket);
    const missing = !present;

    if (missing) {
        return [
            {
                details: ["Enable the SSH agent in 1Password settings."],
                label: "Agent",
                status: "warn",
                value: "Not available",
            },
        ];
    }

    const agentRow: Row = {
        label: "Agent",
        status: "pass",
        value: "Running",
    };

    const sshAdd = Bun.which("ssh-add");
    const sshAddMissing = sshAdd === null;

    if (sshAddMissing) {
        return [
            agentRow,
            {
                details: ["Install `openssh-client`."],
                label: "Keys",
                status: "warn",
                value: "Check unavailable",
            },
        ];
    }

    const environment = {
        ...process.env,
        SSH_AUTH_SOCK: socket,
    };

    const result = await runCommand({
        commandArguments: ["ssh-add", "-l"],
        environment,
    });

    const succeeded = result.exitCode === 0;

    if (succeeded) {
        const lines = result.stdout
            .trim()
            .split("\n")
            .filter((line) => line !== "");

        const value = keyCountValue(lines.length);

        return [
            agentRow,
            {
                label: "Keys",
                status: "pass",
                value,
            },
        ];
    }

    const noKeys = result.exitCode === 1;
    const vault = resolveVault();
    const keyAction = `Ensure \`${KEY_TITLE}\` is in the \`${vault}\` vault.`;

    if (noKeys) {
        return [
            agentRow,
            {
                details: [keyAction],
                label: "Keys",
                status: "warn",
                value: "No keys loaded",
            },
        ];
    }

    const stderr = result.stderr.trim();
    const hasError = stderr !== "";
    const detail = hasError ? stderr : "Run `ssh-add -l` to inspect the SSH agent.";

    return [
        agentRow,
        {
            details: [detail],
            label: "Keys",
            status: "warn",
            value: "Check failed",
        },
    ];
}

/**
 * Creates the shared SSH key item in 1Password.
 *
 * @param options - Item title and vault.
 *
 * @example
 * await createSshKey({ title: "provision-personal", vault: "Personal" });
 */
async function createSshKey(options: KeyOptions): Promise<void> {
    await runOrExit({
        commandArguments: [
            "op",
            "item",
            "create",
            "--category",
            "SSH Key",
            "--title",
            options.title,
            "--vault",
            options.vault,
            "--ssh-generate-key",
            "ed25519",
        ],
    });
}

/**
 * Builds desktop sign-in steps.
 *
 * @returns Ordered next steps.
 *
 * @example
 * const steps = desktopSignInSteps();
 */
function desktopSignInSteps(): Array<ListItem> {
    return [
        {
            kind: "text",
            text: "Open 1Password and sign in.",
        },
        {
            kind: "text",
            text: "Enable system authentication in Settings -> Security.",
        },
        {
            kind: "text",
            text: "In Settings -> Developer, enable CLI integration and SSH agent.",
        },
        {
            kind: "text",
            text: "Confirm `op vault list` shows your vaults.",
        },
        {
            command: "mise run setup-authentication",
            kind: "command",
        },
    ];
}

/**
 * Ensures the shared SSH key exists in 1Password.
 *
 * @returns SSH key status row.
 *
 * @example
 * const row = await ensureSshKey();
 */
async function ensureSshKey(): Promise<Row> {
    const vault = resolveVault();

    const options = {
        title: KEY_TITLE,
        vault,
    };

    const exists = await keyExists(options);

    if (exists) {
        return {
            label: "Key",
            status: "pass",
            value: `Using \`${KEY_TITLE}\` in \`${vault}\``,
        };
    }

    await createSshKey(options);

    return {
        details: ["Add the public key to target hosts."],
        label: "Key",
        status: "pass",
        value: `Created \`${KEY_TITLE}\` in \`${vault}\``,
    };
}

/**
 * Checks whether 1Password is signed in.
 *
 * @returns Whether 1Password is signed in.
 *
 * @example
 * const signedIn = await isOnePasswordSignedIn();
 */
async function isOnePasswordSignedIn(): Promise<boolean> {
    const result = await runCommand({
        commandArguments: ["op", "vault", "list"],
    });

    const signedIn = result.exitCode === 0;

    return signedIn;
}

/**
 * Formats an SSH key count.
 *
 * @param count - Number of loaded keys.
 *
 * @returns Readable key count.
 *
 * @example
 * const value = keyCountValue(1);
 */
function keyCountValue(count: number): string {
    const none = count === 0;

    if (none) {
        return "No keys loaded";
    }

    const single = count === 1;

    if (single) {
        return "One key loaded";
    }

    return `${numberWord(count)} keys loaded`;
}

/**
 * Checks whether the SSH key item already exists.
 *
 * @param options - Item title and vault.
 *
 * @returns Whether the item exists.
 *
 * @example
 * const exists = await keyExists({ title: "provision-personal", vault: "Personal" });
 */
async function keyExists(options: KeyOptions): Promise<boolean> {
    const result = await runCommand({
        commandArguments: ["op", "item", "get", options.title, "--vault", options.vault],
    });

    const exists = result.exitCode === 0;

    return exists;
}

/**
 * Runs the authentication setup.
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

    const defaultReference = readDefaultReference(commandArguments);
    const profile = process.env.MISE_ENV ?? "";
    const isDesktop = profile !== "server";
    requireCommands(REQUIRED_COMMANDS);
    const signedIn = await isOnePasswordSignedIn();
    const signedOut = !signedIn;

    if (signedOut) {
        const report = buildSignedOutReport(isDesktop);
        writeReport(report);
        process.exit(EXIT_FAILURE);
    }

    const reference = resolveReference(defaultReference);
    const report = await buildAuthenticatedReport(reference, isDesktop);
    writeReport(report);
}

/**
 * Converts small counts to words.
 *
 * @param count - Numeric count.
 *
 * @returns Number word or digits.
 *
 * @example
 * const word = numberWord(2);
 */
function numberWord(count: number): string {
    const word = COUNT_WORDS[count];

    return word ?? String(count);
}

/**
 * Reads the default reference from positional arguments.
 *
 * @param commandArguments - Command-line arguments.
 *
 * @returns Default reference, or an empty string when missing.
 *
 * @example
 * const reference = readDefaultReference(["op://Personal/GitHub/token"]);
 */
function readDefaultReference(commandArguments: Array<string>): string {
    const [reference = ""] = commandArguments;

    return reference;
}

/**
 * Resolves the GitHub token reference.
 *
 * @param defaultReference - Profile default reference.
 *
 * @returns Reference to read from 1Password.
 *
 * @example
 * const reference = resolveReference("op://Personal/GitHub/token");
 */
function resolveReference(defaultReference: string): string {
    const configured = process.env.GITHUB_TOKEN_REFERENCE ?? "";
    const hasOverride = configured !== "";
    const reference = hasOverride ? configured : defaultReference;
    const missing = reference === "";

    if (missing) {
        writeErrorReport({
            detail: "Run `setup-authentication --help` for usage.",
            message: "Missing default GitHub token reference.",
        });

        process.exit(EXIT_FAILURE);
    }

    const invalid = !reference.startsWith("op://");

    if (invalid) {
        writeErrorReport({
            detail: "Check the reference and rerun.",
            message: "GitHub token reference must start with `op://`.",
        });

        process.exit(EXIT_FAILURE);
    }

    return reference;
}

/**
 * Resolves the 1Password vault.
 *
 * @returns Vault name.
 *
 * @example
 * const vault = resolveVault();
 */
function resolveVault(): string {
    const configured = process.env.SSH_KEY_VAULT ?? "";
    const hasOverride = configured !== "";
    const vault = hasOverride ? configured : DEFAULT_VAULT;

    return vault;
}

/**
 * Builds server sign-in steps.
 *
 * @returns Ordered next steps.
 *
 * @example
 * const steps = serverSignInSteps();
 */
function serverSignInSteps(): Array<ListItem> {
    return [
        {
            kind: "code",
            lines: ["eval $(op account add --signin)", "op vault list"],
        },
        {
            command: "mise run setup-authentication",
            kind: "command",
        },
    ];
}

/**
 * Signs in to GitHub with a 1Password token.
 *
 * @param reference - Token reference.
 *
 * @returns GitHub status rows.
 *
 * @example
 * const rows = await signIn("op://Personal/GitHub/token");
 */
async function signIn(reference: string): Promise<Array<Row>> {
    const token = await readSecret(reference);

    await runOrExit({
        commandArguments: ["gh", "auth", "login", "--with-token"],
        stdin: `${token}\n`,
    });

    await runOrExit({ commandArguments: ["gh", "auth", "setup-git"] });
    const status = await runCommand({ commandArguments: ["gh", "auth", "status"] });
    const failed = status.exitCode !== 0;

    if (failed) {
        const stderr = status.stderr.trim();
        const hasError = stderr !== "";
        const detail = hasError ? stderr : "Run `gh auth status` to inspect.";

        writeErrorReport({
            detail,
            message: "GitHub authentication verification failed.",
        });

        process.exit(EXIT_FAILURE);
    }

    return [
        {
            label: "Account",
            status: "pass",
            value: "Signed in",
        },
        {
            label: "Git signing",
            status: "pass",
            value: "Configured",
        },
    ];
}

/**
 * Lists warning rows across sections.
 *
 * @param sections - Report sections.
 *
 * @returns Warning rows.
 *
 * @example
 * const rows = warningRowsFrom(sections);
 */
function warningRowsFrom(sections: Array<Section>): Array<Row> {
    const rows = sections.flatMap((section) => section.rows ?? []);

    return rows.filter((row) => row.status === "warn");
}

/**
 * Creates a warning step from row details.
 *
 * @param row - Warning row.
 *
 * @returns List items.
 *
 * @example
 * const steps = warningStep(row);
 */
function warningStep(row: Row): Array<ListItem> {
    const details = row.details ?? [];
    const first = details[0];
    const missing = first === undefined;

    if (missing) {
        return [];
    }

    return [
        {
            kind: "text",
            text: first,
        },
    ];
}

interface KeyOptions {
    /** Item title. */
    title: string;
    /** 1Password vault name. */
    vault: string;
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
