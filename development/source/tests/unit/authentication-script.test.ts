import { describe, expect, it } from "bun:test";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const AUTH_SCRIPT_URL = new URL("../../../../system/source/scripts/setup-authentication.ts", import.meta.url);
const AUTH_SCRIPT_PATH = fileURLToPath(AUTH_SCRIPT_URL);
const DEFAULT_DEEPSEEK_REFERENCE = "op://Personal/Deepseek/credential";
const DEFAULT_REFERENCE = "op://Personal/GitHub/token";
const EXECUTABLE_MODE = 0o755;
const KEY_TITLE = "provision-personal";
const NO_KEYS_MESSAGE = "The agent has no identities.";
const ONE_KEY_OUTPUT = "256 SHA256:unit-test-key test@example.com (ED25519)";
const TEMPORARY_DIRECTORY = tmpdir();
const TEMPORARY_PREFIX = join(TEMPORARY_DIRECTORY, "provision-auth-");
const TEST_DEEPSEEK_TOKEN = "unit-test-deepseek-key";
const TEST_TOKEN = "unit-test-github-token";

const OP_STUB = `#!/usr/bin/env bash
{
    printf 'op'
    for argument in "$@"; do
        printf '\\t%s' "$argument"
    done
    printf '\\n'
} >> "$STUB_CALL_LOG"

command_name="$1"
subcommand="$2"

if [[ "$command_name" == "vault" && "$subcommand" == "list" ]]; then
    if [[ "$OP_VAULT_OK" == "0" ]]; then
        exit 1
    fi
    printf 'Personal\\n'
    exit 0
fi

if [[ "$command_name" == "read" ]]; then
    if [[ "$2" == "$OP_DEEPSEEK_REFERENCE" ]]; then
        if [[ "$OP_DEEPSEEK_READ_STATUS" != "0" ]]; then
            exit "$OP_DEEPSEEK_READ_STATUS"
        fi
        if [[ "$OP_DEEPSEEK_READ_EMPTY" == "1" ]]; then
            exit 0
        fi
        printf '%s\\n' "$OP_DEEPSEEK_READ_VALUE"
        exit 0
    fi
    if [[ "$OP_READ_STATUS" != "0" ]]; then
        exit "$OP_READ_STATUS"
    fi
    if [[ "$OP_READ_EMPTY" == "1" ]]; then
        exit 0
    fi
    printf '%s\\n' "$OP_READ_VALUE"
    exit 0
fi

if [[ "$command_name" == "item" && "$subcommand" == "get" ]]; then
    if [[ "$OP_ITEM_EXISTS" == "1" ]]; then
        printf 'SSH Key\\n'
        exit 0
    fi
    exit 1
fi

if [[ "$command_name" == "item" && "$subcommand" == "create" ]]; then
    if [[ "$OP_ITEM_CREATE_STATUS" != "0" ]]; then
        exit "$OP_ITEM_CREATE_STATUS"
    fi
    exit 0
fi

exit 1
`;

const GH_STUB = `#!/usr/bin/env bash
{
    printf 'gh'
    for argument in "$@"; do
        printf '\\t%s' "$argument"
    done
    printf '\\n'
} >> "$STUB_CALL_LOG"

command_name="$1"
subcommand="$2"

if [[ "$command_name" == "auth" && "$subcommand" == "login" ]]; then
    cat > "$STUB_STDIN_LOG"
    if [[ "$GH_LOGIN_STATUS" != "0" ]]; then
        printf 'HTTP 401: Bad credentials\n' >&2
        exit "$GH_LOGIN_STATUS"
    fi
    exit 0
fi

if [[ "$command_name" == "auth" && "$subcommand" == "status" ]]; then
    if [[ "$GH_STATUS_STATUS" != "0" ]]; then
        printf 'You are not logged in.\\n'
        exit "$GH_STATUS_STATUS"
    fi
    printf 'Logged in to github.com account test\\n'
    exit 0
fi

exit 1
`;

const SSH_ADD_STUB = `#!/usr/bin/env bash
{
    printf 'ssh-add'
    for argument in "$@"; do
        printf '\\t%s' "$argument"
    done
    printf '\\n'
} >> "$STUB_CALL_LOG"

printf '%s\\n' "$SSH_AUTH_SOCK" > "$STUB_ENV_LOG"

if [[ "$SSH_ADD_STATUS" == "0" ]]; then
    printf '%s\\n' "$SSH_ADD_OUTPUT"
else
    printf '%s\\n' "$SSH_ADD_ERROR"
fi

exit "$SSH_ADD_STATUS"
`;

/**
 * Creates a temporary environment with fake system commands.
 *
 * @returns Temporary environment paths.
 *
 * @example
 * const environment = await createEnvironment();
 */
async function createEnvironment(): Promise<AuthEnvironment> {
    const rootDirectory = await mkdtemp(TEMPORARY_PREFIX);
    const binDirectory = join(rootDirectory, "bin");
    const emptyDirectory = join(rootDirectory, "empty-bin");
    const homeDirectory = join(rootDirectory, "home");
    const agentDirectory = join(homeDirectory, ".1password");
    const opPath = join(binDirectory, "op");
    const ghPath = join(binDirectory, "gh");
    const sshAddPath = join(binDirectory, "ssh-add");
    await mkdir(binDirectory, { recursive: true });
    await mkdir(emptyDirectory, { recursive: true });
    await mkdir(agentDirectory, { recursive: true });
    await writeFile(opPath, OP_STUB, { mode: EXECUTABLE_MODE });
    await writeFile(ghPath, GH_STUB, { mode: EXECUTABLE_MODE });
    await writeFile(sshAddPath, SSH_ADD_STUB, { mode: EXECUTABLE_MODE });

    return {
        binDirectory,
        emptyDirectory,
        envLog: join(rootDirectory, "ssh-add-env.log"),
        homeDirectory,
        rootDirectory,
        stdinLog: join(rootDirectory, "gh-stdin.log"),
        stubLog: join(rootDirectory, "calls.log"),
    };
}

/**
 * Finds a recorded call with exact command and arguments.
 *
 * @param options - Search options.
 *
 * @returns Matching call when present.
 *
 * @example
 * const call = findCall({ calls, command: "gh", expectedArguments: ["auth", "status"] });
 */
function findCall(options: FindCallOptions): StubCall | undefined {
    const target = [options.command, ...options.expectedArguments].join("|");
    return options.calls.find((call) => [call.command, ...call.arguments].join("|") === target);
}

/**
 * Finds recorded calls for one command.
 *
 * @param options - Search options.
 *
 * @returns Matching calls.
 *
 * @example
 * const calls = findCalls({ calls, command: "gh" });
 */
function findCalls(options: FindCallsOptions): Array<StubCall> {
    return options.calls.filter((call) => call.command === options.command);
}

/**
 * Formats recorded calls as readable command lines.
 *
 * @param calls - Recorded calls.
 *
 * @returns Formatted command lines.
 *
 * @example
 * const lines = formatCalls(calls);
 */
function formatCalls(calls: Array<StubCall>): Array<string> {
    return calls.map((call) => [call.command, ...call.arguments].join(" "));
}

/**
 * Reads recorded stub invocations.
 *
 * @param environment - Test environment.
 *
 * @returns Parsed stub calls.
 *
 * @example
 * const calls = await readStubCalls(environment);
 */
async function readStubCalls(environment: AuthEnvironment): Promise<Array<StubCall>> {
    try {
        const text = await readFile(environment.stubLog, "utf8");
        const lines = text.split("\n").filter((line) => line !== "");

        return lines.map((line) => {
            const cells = line.split("\t");
            const command = cells[0] ?? "";
            const commandArguments = cells.slice(1);

            return {
                arguments: commandArguments,
                command,
            };
        });
    } catch {
        return [];
    }
}

/**
 * Removes a temporary auth environment.
 *
 * @param environment - Test environment.
 *
 * @example
 * await removeEnvironment(environment);
 */
async function removeEnvironment(environment: AuthEnvironment): Promise<void> {
    await rm(environment.rootDirectory, {
        force: true,
        recursive: true,
    });
}

/**
 * Runs the auth script with controlled environment variables.
 *
 * @param options - Script arguments and environment.
 *
 * @returns Exit code and captured output.
 *
 * @example
 * const result = await runAuthScript({ environment, scriptArguments: ["server"] });
 */
async function runAuthScript(options: RunAuthScriptOptions): Promise<ScriptResult> {
    const { environment } = options;
    const scriptArguments = options.scriptArguments ?? [];
    const overrides = options.overrides ?? {};
    const bunPath = process.execPath;

    const environmentVariables: Record<string, string> = {
        GH_LOGIN_STATUS: "0",
        GH_STATUS_STATUS: "0",
        HOME: environment.homeDirectory,
        OP_DEEPSEEK_READ_EMPTY: "0",
        OP_DEEPSEEK_READ_STATUS: "0",
        OP_DEEPSEEK_READ_VALUE: TEST_DEEPSEEK_TOKEN,
        OP_DEEPSEEK_REFERENCE: DEFAULT_DEEPSEEK_REFERENCE,
        OP_ITEM_CREATE_STATUS: "0",
        OP_ITEM_EXISTS: "0",
        OP_READ_EMPTY: "0",
        OP_READ_STATUS: "0",
        OP_READ_VALUE: TEST_TOKEN,
        OP_VAULT_OK: "1",
        PATH: `${environment.binDirectory}:/usr/bin:/bin`,
        SSH_ADD_ERROR: NO_KEYS_MESSAGE,
        SSH_ADD_OUTPUT: ONE_KEY_OUTPUT,
        SSH_ADD_STATUS: "0",
        STUB_CALL_LOG: environment.stubLog,
        STUB_ENV_LOG: environment.envLog,
        STUB_STDIN_LOG: environment.stdinLog,
        ...overrides,
    };

    const commandArguments = [bunPath, AUTH_SCRIPT_PATH, ...scriptArguments];

    const child = Bun.spawn(commandArguments, {
        env: environmentVariables,
        stderr: "pipe",
        stdin: "ignore",
        stdout: "pipe",
    });

    const stdoutResponse = new Response(child.stdout);
    const stderrResponse = new Response(child.stderr);
    const stdoutPromise = stdoutResponse.text();
    const stderrPromise = stderrResponse.text();
    const [exitCode, stderr, stdout] = await Promise.all([child.exited, stderrPromise, stdoutPromise]);

    return {
        exitCode,
        stderr,
        stdout,
    };
}

/**
 * Starts a Unix socket server for the 1Password agent path.
 *
 * @param socketPath - Socket path to create.
 *
 * @returns Listening server.
 *
 * @example
 * const server = await startAgentSocket(socketPath);
 */
async function startAgentSocket(socketPath: string): Promise<Server> {
    const server = createServer();
    server.listen(socketPath);
    await once(server, "listening");
    return server;
}

/**
 * Stops a Unix socket server.
 *
 * @param server - Listening server.
 *
 * @example
 * await stopAgentSocket(server);
 */
async function stopAgentSocket(server: Server): Promise<void> {
    server.close();
    await once(server, "close");
}

interface AuthEnvironment {
    /** Directory holding stub executables. */
    binDirectory: string;
    /** Empty directory used for missing-command checks. */
    emptyDirectory: string;
    /** File recording the SSH agent socket passed to ssh-add. */
    envLog: string;
    /** Temporary home directory. */
    homeDirectory: string;
    /** Temporary workspace directory. */
    rootDirectory: string;
    /** File recording standard input passed to gh. */
    stdinLog: string;
    /** File recording stub invocations. */
    stubLog: string;
}

interface FindCallOptions {
    /** Recorded calls. */
    calls: Array<StubCall>;
    /** Command name to match. */
    command: string;
    /** Arguments that must match exactly. */
    expectedArguments: Array<string>;
}

interface FindCallsOptions {
    /** Recorded calls. */
    calls: Array<StubCall>;
    /** Command name to match. */
    command: string;
}

interface RunAuthScriptOptions {
    /** Test environment. */
    environment: AuthEnvironment;
    /** Environment overrides. */
    overrides?: Record<string, string>;
    /** Arguments passed to the script. */
    scriptArguments?: Array<string>;
}

interface ScriptResult {
    /** Process exit code. */
    exitCode: number;
    /** Standard error output. */
    stderr: string;
    /** Standard output. */
    stdout: string;
}

interface StubCall {
    /** Arguments passed to the command. */
    arguments: Array<string>;
    /** Executed command name. */
    command: string;
}

describe("setup-authentication.ts", () => {
    it.each(["-h", "--help"])("prints usage for %s", async (flag) => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                scriptArguments: [flag],
            });

            expect(result.exitCode).toBe(0);
            expect(result.stdout).toContain("Usage: setup-authentication <desktop|server> [op-reference]");
            expect(result.stderr).toBe("");
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("fails when the profile is missing", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({ environment });
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("Error ----");
            expect(result.stderr).toContain("Missing profile.");
            expect(result.stderr).toContain("Choose `desktop` or `server`.");
            expect(result.stderr).toContain("`setup-authentication --help`");
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("fails for an unknown profile", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                scriptArguments: ["windows"],
            });

            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("Error ----");
            expect(result.stderr).toContain("Unknown profile: `windows`");
            expect(result.stderr).toContain("Choose `desktop` or `server`.");
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("fails for extra arguments", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                scriptArguments: ["server", DEFAULT_REFERENCE, "extra"],
            });

            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("Error ----");
            expect(result.stderr).toContain("Unexpected arguments: `extra`");
            expect(result.stderr).toContain("Provide one profile and one optional reference.");
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("fails when required commands are missing", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { PATH: environment.emptyDirectory },
                scriptArguments: ["server"],
            });

            const calls = await readStubCalls(environment);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("Error ----");
            expect(result.stderr).toContain("Missing required commands: `op`, `gh`, `ssh-add`");
            expect(result.stderr).toContain("Install the missing tools and ensure they are on your `PATH`.");
            expect(calls).toHaveLength(0);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("prints sign-in instructions when 1Password vault lookup fails", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { OP_VAULT_OK: "0" },
                scriptArguments: ["server"],
            });

            const calls = await readStubCalls(environment);

            const ghCalls = findCalls({
                calls,
                command: "gh",
            });

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toBe("");
            expect(result.stdout).toContain("Authentication setup");
            expect(result.stdout).toContain("Session ----");
            expect(result.stdout).toContain("Not signed in");
            expect(result.stdout).toContain("Add a 1Password account and sign in:");
            expect(result.stdout).toContain("eval $(op account add --signin)");
            expect(result.stdout).toContain("op vault list");
            expect(result.stdout).toContain("`setup-authentication server`");
            expect(ghCalls).toHaveLength(0);
            expect(opLines).toEqual(["op vault list"]);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("rejects an invalid argument reference", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                scriptArguments: ["server", "invalid-reference"],
            });

            const calls = await readStubCalls(environment);

            const ghCalls = findCalls({
                calls,
                command: "gh",
            });

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("Error ----");
            expect(result.stderr).toContain("GitHub token reference must start with `op://`.");
            expect(ghCalls).toHaveLength(0);
            expect(opLines).toEqual(["op vault list"]);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("rejects an invalid environment reference", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { GITHUB_TOKEN_REFERENCE: "invalid-reference" },
                scriptArguments: ["server", DEFAULT_REFERENCE],
            });

            const calls = await readStubCalls(environment);

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("Error ----");
            expect(result.stderr).toContain("GitHub token reference must start with `op://`.");
            expect(opLines).toEqual(["op vault list"]);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("fails when the token cannot be read", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { OP_READ_STATUS: "1" },
                scriptArguments: ["server"],
            });

            const calls = await readStubCalls(environment);

            const ghCalls = findCalls({
                calls,
                command: "gh",
            });

            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("Could not read secret from 1Password.");
            expect(result.stderr).toContain(`Reference: \`${DEFAULT_REFERENCE}\``);
            expect(ghCalls).toHaveLength(0);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("fails when the token is empty", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { OP_READ_EMPTY: "1" },
                scriptArguments: ["server"],
            });

            const calls = await readStubCalls(environment);

            const ghCalls = findCalls({
                calls,
                command: "gh",
            });

            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("1Password returned an empty secret.");
            expect(result.stderr).toContain(`Reference: \`${DEFAULT_REFERENCE}\``);
            expect(ghCalls).toHaveLength(0);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("fails when GitHub sign-in fails", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { GH_LOGIN_STATUS: "1" },
                scriptArguments: ["server"],
            });

            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("GitHub sign-in failed.");
            expect(result.stderr).toContain("HTTP 401: Bad credentials");
            expect(result.stdout).not.toContain(TEST_TOKEN);
            expect(result.stderr).not.toContain(TEST_TOKEN);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("configures GitHub on the server profile without touching SSH", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                scriptArguments: ["server"],
            });

            const calls = await readStubCalls(environment);

            const ghCalls = findCalls({
                calls,
                command: "gh",
            });

            const ghLines = formatCalls(ghCalls);

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);

            const sshCalls = findCalls({
                calls,
                command: "ssh-add",
            });

            const stdin = await readFile(environment.stdinLog, "utf8");
            const submittedToken = stdin.trim();
            expect(result.exitCode).toBe(0);
            expect(result.stderr).toBe("");
            expect(result.stdout).toContain("Authentication setup");
            expect(result.stdout).toContain("Session ----");
            expect(result.stdout).toContain("Signed in");
            expect(result.stdout).toContain("GitHub ----");
            expect(result.stdout).toContain("Account");
            expect(result.stdout).not.toContain("SSH key");
            expect(result.stdout).not.toContain("Next steps");
            expect(result.stdout).not.toContain(TEST_TOKEN);
            expect(result.stderr).not.toContain(TEST_TOKEN);
            expect(ghLines).toEqual(["gh auth login --with-token", "gh auth status"]);
            expect(opLines).toEqual(["op vault list", `op read ${DEFAULT_REFERENCE}`]);
            expect(sshCalls).toHaveLength(0);
            expect(submittedToken).toBe(TEST_TOKEN);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("creates a desktop key and uses the agent socket", async () => {
        const environment = await createEnvironment();
        const socketPath = join(environment.homeDirectory, ".1password", "agent.sock");
        const server = await startAgentSocket(socketPath);

        try {
            const result = await runAuthScript({
                environment,
                scriptArguments: ["desktop"],
            });

            const calls = await readStubCalls(environment);

            const ghCalls = findCalls({
                calls,
                command: "gh",
            });

            const ghLines = formatCalls(ghCalls);

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);

            const sshCalls = findCalls({
                calls,
                command: "ssh-add",
            });

            const sshLines = formatCalls(sshCalls);

            const createCall = findCall({
                calls,
                command: "op",
                expectedArguments: [
                    "item",
                    "create",
                    "--category",
                    "SSH Key",
                    "--title",
                    KEY_TITLE,
                    "--vault",
                    "Personal",
                    "--ssh-generate-key",
                    "ed25519",
                ],
            });

            const stdin = await readFile(environment.stdinLog, "utf8");
            const submittedToken = stdin.trim();
            const environmentValue = await readFile(environment.envLog, "utf8");
            const recordedSocket = environmentValue.trim();
            const openCodeKeyPath = join(environment.homeDirectory, ".local/share/opencode/deepseek-token");
            const storedDeepSeekKey = await readFile(openCodeKeyPath, "utf8");
            const keyStats = await stat(openCodeKeyPath);
            const keyMode = keyStats.mode & 0o777;
            expect(result.exitCode).toBe(0);
            expect(result.stderr).toBe("");
            expect(result.stdout).toContain("SSH key ----");
            expect(result.stdout).toContain(`Created \`${KEY_TITLE}\` in \`Personal\``);
            expect(result.stdout).toContain("Add the public key to target hosts.");
            expect(result.stdout).toContain("GitHub ----");
            expect(result.stdout).toContain("OpenCode ----");
            expect(result.stdout).toContain("DeepSeek");
            expect(result.stdout).toContain("Configured");
            expect(result.stdout).toContain("SSH agent ----");
            expect(result.stdout).toContain("Agent");
            expect(result.stdout).toContain("Running");
            expect(result.stdout).toContain("One key loaded");
            expect(result.stdout).not.toContain("Next steps");
            expect(result.stdout).not.toContain(TEST_TOKEN);
            expect(result.stdout).not.toContain(TEST_DEEPSEEK_TOKEN);

            expect(opLines).toEqual([
                "op vault list",
                `op read ${DEFAULT_REFERENCE}`,
                `op read ${DEFAULT_DEEPSEEK_REFERENCE}`,
                `op item get ${KEY_TITLE} --vault Personal`,
                `op item create --category SSH Key --title ${KEY_TITLE} --vault Personal --ssh-generate-key ed25519`,
            ]);

            expect(storedDeepSeekKey).toBe(TEST_DEEPSEEK_TOKEN);
            expect(keyMode).toBe(0o600);
            expect(createCall).toBeDefined();
            expect(ghLines).toEqual(["gh auth login --with-token", "gh auth status"]);
            expect(submittedToken).toBe(TEST_TOKEN);
            expect(sshLines).toEqual(["ssh-add -l"]);
            expect(recordedSocket).toBe(socketPath);
        } finally {
            await stopAgentSocket(server);
            await removeEnvironment(environment);
        }
    });

    it("keeps an existing desktop key", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { OP_ITEM_EXISTS: "1" },
                scriptArguments: ["desktop"],
            });

            const calls = await readStubCalls(environment);

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);

            const createCall = findCall({
                calls,
                command: "op",
                expectedArguments: [
                    "item",
                    "create",
                    "--category",
                    "SSH Key",
                    "--title",
                    KEY_TITLE,
                    "--vault",
                    "Personal",
                    "--ssh-generate-key",
                    "ed25519",
                ],
            });

            expect(result.exitCode).toBe(0);
            expect(result.stdout).toContain(`Using \`${KEY_TITLE}\` in \`Personal\``);

            expect(opLines).toEqual([
                "op vault list",
                `op read ${DEFAULT_REFERENCE}`,
                `op read ${DEFAULT_DEEPSEEK_REFERENCE}`,
                `op item get ${KEY_TITLE} --vault Personal`,
            ]);

            expect(createCall).toBeUndefined();
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("warns when the desktop agent has no keys", async () => {
        const environment = await createEnvironment();
        const socketPath = join(environment.homeDirectory, ".1password", "agent.sock");
        const server = await startAgentSocket(socketPath);

        try {
            const result = await runAuthScript({
                environment,
                overrides: {
                    OP_ITEM_EXISTS: "1",
                    SSH_ADD_STATUS: "1",
                },
                scriptArguments: ["desktop"],
            });

            const calls = await readStubCalls(environment);

            const sshCalls = findCalls({
                calls,
                command: "ssh-add",
            });

            const sshLines = formatCalls(sshCalls);
            const environmentValue = await readFile(environment.envLog, "utf8");
            const recordedSocket = environmentValue.trim();
            expect(result.exitCode).toBe(0);
            expect(result.stderr).toBe("");
            expect(result.stdout).toContain("No keys loaded");
            expect(result.stdout).toContain(`Ensure \`${KEY_TITLE}\` is in the \`Personal\` vault.`);
            expect(result.stdout).toContain("Next steps ----");
            expect(result.stdout).toContain("`setup-authentication desktop`");
            expect(sshLines).toEqual(["ssh-add -l"]);
            expect(recordedSocket).toBe(socketPath);
        } finally {
            await stopAgentSocket(server);
            await removeEnvironment(environment);
        }
    });

    it("trims whitespace from the token", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { OP_READ_VALUE: `  ${TEST_TOKEN}  ` },
                scriptArguments: ["server"],
            });

            const stdin = await readFile(environment.stdinLog, "utf8");
            const submittedToken = stdin.trim();
            expect(result.exitCode).toBe(0);
            expect(submittedToken).toBe(TEST_TOKEN);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("honors the GITHUB_TOKEN_REFERENCE override", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { GITHUB_TOKEN_REFERENCE: "op://Shared/GitHub/token" },
                scriptArguments: ["server", DEFAULT_REFERENCE],
            });

            const calls = await readStubCalls(environment);

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);
            const stdin = await readFile(environment.stdinLog, "utf8");
            const submittedToken = stdin.trim();
            expect(result.exitCode).toBe(0);
            expect(opLines).toEqual(["op vault list", "op read op://Shared/GitHub/token"]);
            expect(submittedToken).toBe(TEST_TOKEN);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("honors the SSH_KEY_VAULT override", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { SSH_KEY_VAULT: "Work" },
                scriptArguments: ["desktop"],
            });

            const calls = await readStubCalls(environment);

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);

            const createCall = findCall({
                calls,
                command: "op",
                expectedArguments: [
                    "item",
                    "create",
                    "--category",
                    "SSH Key",
                    "--title",
                    KEY_TITLE,
                    "--vault",
                    "Work",
                    "--ssh-generate-key",
                    "ed25519",
                ],
            });

            expect(result.exitCode).toBe(0);
            expect(result.stdout).toContain(`Created \`${KEY_TITLE}\` in \`Work\``);

            expect(opLines).toEqual([
                "op vault list",
                `op read ${DEFAULT_REFERENCE}`,
                `op read ${DEFAULT_DEEPSEEK_REFERENCE}`,
                `op item get ${KEY_TITLE} --vault Work`,
                `op item create --category SSH Key --title ${KEY_TITLE} --vault Work --ssh-generate-key ed25519`,
            ]);

            expect(createCall).toBeDefined();
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("rejects an invalid DeepSeek reference", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { DEEPSEEK_API_KEY_REFERENCE: "not-a-reference" },
                scriptArguments: ["desktop"],
            });

            const calls = await readStubCalls(environment);

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("DeepSeek API key reference must start with `op://`.");
            expect(opLines).toEqual(["op vault list"]);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("fails when the DeepSeek key cannot be read", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { OP_DEEPSEEK_READ_STATUS: "1" },
                scriptArguments: ["desktop"],
            });

            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("Could not read DeepSeek API key from 1Password.");
            expect(result.stderr).toContain(DEFAULT_DEEPSEEK_REFERENCE);
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("fails when the DeepSeek key is empty", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: { OP_DEEPSEEK_READ_EMPTY: "1" },
                scriptArguments: ["desktop"],
            });

            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("1Password returned an empty DeepSeek API key.");
        } finally {
            await removeEnvironment(environment);
        }
    });

    it("honors the DEEPSEEK_API_KEY_REFERENCE override", async () => {
        const environment = await createEnvironment();

        try {
            const result = await runAuthScript({
                environment,
                overrides: {
                    DEEPSEEK_API_KEY_REFERENCE: "op://Shared/DeepSeek/key",
                    OP_DEEPSEEK_READ_VALUE: `  ${TEST_DEEPSEEK_TOKEN}  `,
                    OP_DEEPSEEK_REFERENCE: "op://Shared/DeepSeek/key",
                    OP_ITEM_EXISTS: "1",
                },
                scriptArguments: ["desktop"],
            });

            const calls = await readStubCalls(environment);

            const opCalls = findCalls({
                calls,
                command: "op",
            });

            const opLines = formatCalls(opCalls);
            const openCodeKeyPath = join(environment.homeDirectory, ".local/share/opencode/deepseek-token");
            const storedDeepSeekKey = await readFile(openCodeKeyPath, "utf8");
            expect(result.exitCode).toBe(0);

            expect(opLines).toEqual([
                "op vault list",
                `op read ${DEFAULT_REFERENCE}`,
                "op read op://Shared/DeepSeek/key",
                `op item get ${KEY_TITLE} --vault Personal`,
            ]);

            expect(storedDeepSeekKey).toBe(TEST_DEEPSEEK_TOKEN);
        } finally {
            await removeEnvironment(environment);
        }
    });
});
