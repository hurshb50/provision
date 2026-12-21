import { describe, expect, it } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SETUP_AUTHENTICATION_URL = new URL(
    "../../../../provisioning/source/scripts/setup-authentication.ts",
    import.meta.url,
);

const DOCTOR_URL = new URL("../../../../provisioning/source/scripts/doctor.ts", import.meta.url);
const INSTALL_DEPENDENCIES_URL = new URL("../../scripts/install-dependencies.ts", import.meta.url);
const TEST_INTEGRATION_URL = new URL("../../scripts/test-integration.ts", import.meta.url);
const TEST_END_TO_END_URL = new URL("../../scripts/test-end-to-end.ts", import.meta.url);
const SETUP_AUTHENTICATION = fileURLToPath(SETUP_AUTHENTICATION_URL);
const DOCTOR = fileURLToPath(DOCTOR_URL);
const INSTALL_DEPENDENCIES = fileURLToPath(INSTALL_DEPENDENCIES_URL);
const TEST_INTEGRATION = fileURLToPath(TEST_INTEGRATION_URL);
const TEST_END_TO_END = fileURLToPath(TEST_END_TO_END_URL);
const TEMPORARY_DIRECTORY = tmpdir();
const TEMPORARY_PREFIX = join(TEMPORARY_DIRECTORY, "provision-auth-");

const REMOVE_OPTIONS = {
    force: true,
    recursive: true,
};

function buildEnvironment(binaryDirectory: string, home: string): Record<string, string | undefined> {
    const path = process.env.PATH ?? "";

    return {
        ...process.env,
        GITHUB_TOKEN_REFERENCE: "",
        HOME: home,
        MISE_ENV: "server",
        OP_AUTH_EXIT: "0",
        OP_ITEM_GET_EXIT: "1",
        PATH: `${binaryDirectory}:${path}`,
        SSH_KEY_VAULT: "",
    };
}

async function createStubs(root: string): Promise<void> {
    const binaryDirectory = join(root, "bin");
    const home = join(root, "home");
    const opPath = join(binaryDirectory, "op");
    const ghPath = join(binaryDirectory, "gh");
    const sshAddPath = join(binaryDirectory, "ssh-add");
    await mkdir(binaryDirectory, { recursive: true });
    await mkdir(home, { recursive: true });

    await writeFile(
        opPath,
        '#!/bin/sh\nprintf \'%s\\n\' "$@" >> "$HOME/op-arguments.txt"\nif [ "$1" = "read" ]; then printf \'token\\n\'; exit 0; fi\nif [ "$1" = "vault" ]; then exit "$OP_AUTH_EXIT"; fi\nif [ "$1" = "item" ] && [ "$2" = "get" ]; then exit "$OP_ITEM_GET_EXIT"; fi\n',
    );

    await writeFile(ghPath, '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$HOME/gh-arguments.txt"\nexit 0\n');
    await writeFile(sshAddPath, "#!/bin/sh\nprintf '256 SHA256:test provision-personal (ED25519)\\n'\n");
    await chmod(opPath, 0o755);
    await chmod(ghPath, 0o755);
    await chmod(sshAddPath, 0o755);
}

function ghArgumentsPath(environment: Record<string, string | undefined>): string {
    const home = homeDirectory(environment);

    return join(home, "gh-arguments.txt");
}

function homeDirectory(environment: Record<string, string | undefined>): string {
    const home = environment.HOME ?? "";

    return home;
}

function opArgumentsPath(environment: Record<string, string | undefined>): string {
    const home = homeDirectory(environment);

    return join(home, "op-arguments.txt");
}

async function runScript(
    script: string,
    commandArguments: Array<string>,
    environment?: Record<string, string | undefined>,
): Promise<ScriptResult> {
    const childProcess = Bun.spawn([process.execPath, script, ...commandArguments], {
        env: environment ?? process.env,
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
}

async function withStubs(run: (environment: Record<string, string | undefined>) => Promise<void>): Promise<void> {
    const root = await mkdtemp(TEMPORARY_PREFIX);
    const binaryDirectory = join(root, "bin");
    const home = join(root, "home");

    try {
        await createStubs(root);
        const environment = buildEnvironment(binaryDirectory, home);
        await run(environment);
    } finally {
        await rm(root, REMOVE_OPTIONS);
    }
}

describe("setup-authentication", () => {
    it("prints help", async () => {
        const result = await runScript(SETUP_AUTHENTICATION, ["--help"]);
        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe("");
        expect(result.stdout).toContain("Usage: setup-authentication");
    });

    it("prints simple sign-in steps on desktop", async () => {
        await withStubs(async (environment) => {
            const signedOut = {
                ...environment,
                MISE_ENV: "desktop",
                OP_AUTH_EXIT: "1",
            };

            const result = await runScript(SETUP_AUTHENTICATION, ["op://Personal/GitHub/token"], signedOut);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toBe("");
            expect(result.stdout).toContain("Authentication setup");
            expect(result.stdout).toContain("Not signed in");
            expect(result.stdout).toContain("Open 1Password and sign in.");
            expect(result.stdout).toContain("Enable system authentication");
            expect(result.stdout).toContain("enable CLI integration and SSH agent");
            expect(result.stdout).toContain("Confirm `op vault list` shows your vaults.");
        });
    });

    it("prints simple sign-in steps on server", async () => {
        await withStubs(async (environment) => {
            const signedOut = {
                ...environment,
                OP_AUTH_EXIT: "1",
            };

            const result = await runScript(SETUP_AUTHENTICATION, ["op://Personal/GitHub/token"], signedOut);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toBe("");
            expect(result.stdout).toContain("Not signed in");
            expect(result.stdout).toContain("eval $(op account add --signin)");
        });
    });

    it("prints server success output and verifies GitHub", async () => {
        await withStubs(async (environment) => {
            const result = await runScript(SETUP_AUTHENTICATION, ["op://Personal/GitHub/token"], environment);
            expect(result.exitCode).toBe(0);
            expect(result.stderr).toBe("");

            const expected = [
                "",
                "Authentication setup",
                "",
                "Session ----",
                "",
                "  + 1Password           Signed in",
                "",
                "GitHub ----",
                "",
                "  + Account             Signed in",
                "  + Git signing         Configured",
                "",
                "Next steps ----",
                "",
                "  1. `mise run doctor`",
                "",
            ].join("\n");

            expect(result.stdout).toBe(expected);
            const argumentsPath = ghArgumentsPath(environment);
            const argumentsFile = Bun.file(argumentsPath);
            const argumentsText = await argumentsFile.text();
            expect(argumentsText).toContain("auth status");
            expect(result.stdout).not.toContain("SSH key");
            expect(result.stdout).not.toContain("Docker group");
            expect(result.stdout).not.toContain("ssh -T git@github.com");
            expect(result.stdout).not.toContain("agent socket");
        });
    });

    it("reports 1Password agent keys on desktop", async () => {
        await withStubs(async (environment) => {
            const home = homeDirectory(environment);
            const socketDirectory = join(home, ".1password");
            const socketPath = join(socketDirectory, "agent.sock");
            await mkdir(socketDirectory, { recursive: true });

            const listener = Bun.listen({
                socket: {
                    data(socket) {
                        socket.end();
                    },
                },
                unix: socketPath,
            });

            try {
                const desktop = {
                    ...environment,
                    MISE_ENV: "desktop",
                };

                const result = await runScript(SETUP_AUTHENTICATION, ["op://Personal/GitHub/token"], desktop);
                expect(result.exitCode).toBe(0);
                expect(result.stdout).toContain("Created `provision-personal` in `Personal`");
                expect(result.stdout).toContain("+ Agent               Running");
                expect(result.stdout).toContain("+ Keys                One key loaded");
            } finally {
                listener.stop();
            }
        });
    });

    it("skips an existing SSH key on desktop", async () => {
        await withStubs(async (environment) => {
            const existing = {
                ...environment,
                MISE_ENV: "desktop",
                OP_ITEM_GET_EXIT: "0",
            };

            const result = await runScript(SETUP_AUTHENTICATION, ["op://Personal/GitHub/token"], existing);
            expect(result.exitCode).toBe(0);
            expect(result.stdout).toContain("Using `provision-personal` in `Personal`");
            const argumentsPath = opArgumentsPath(environment);
            const argumentsText = await Bun.file(argumentsPath).text();
            expect(argumentsText).not.toContain("create");
        });
    });

    it("accepts a vault override", async () => {
        await withStubs(async (environment) => {
            const overridden = {
                ...environment,
                MISE_ENV: "desktop",
                SSH_KEY_VAULT: "Backup",
            };

            const result = await runScript(SETUP_AUTHENTICATION, ["op://Personal/GitHub/token"], overridden);
            expect(result.exitCode).toBe(0);
            expect(result.stdout).toContain("Created `provision-personal` in `Backup`");
            const argumentsPath = opArgumentsPath(environment);
            const argumentsText = await Bun.file(argumentsPath).text();
            expect(argumentsText).toContain("--vault\nBackup");
            expect(argumentsText).toContain("--title\nprovision-personal");
        });
    });

    it("rejects a missing reference", async () => {
        await withStubs(async (environment) => {
            const result = await runScript(SETUP_AUTHENTICATION, [], environment);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("Error ----");
            expect(result.stderr).toContain("Missing default GitHub token reference.");
            expect(result.stdout).toBe("");
        });
    });

    it("rejects a non-1Password reference", async () => {
        await withStubs(async (environment) => {
            const result = await runScript(SETUP_AUTHENTICATION, ["https://example.com/token"], environment);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain("GitHub token reference must start with `op://`.");
        });
    });
});

describe("doctor", () => {
    it("prints help", async () => {
        const result = await runScript(DOCTOR, ["--help"]);
        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe("");
        expect(result.stdout).toContain("Usage: doctor");
    });

    it("rejects an unknown profile", async () => {
        const result = await runScript(DOCTOR, ["unknown"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Unknown profile: `unknown`");
        expect(result.stderr).toContain("Expected one of: desktop, server.");
    });

    it("rejects a missing profile", async () => {
        const result = await runScript(DOCTOR, []);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Missing profile.");
        expect(result.stderr).toContain("Expected one of: desktop, server.");
    });
});

describe("install-dependencies", () => {
    it("prints help", async () => {
        const result = await runScript(INSTALL_DEPENDENCIES, ["--help"]);
        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe("");
        expect(result.stdout).toContain("Usage: install-dependencies");
    });

    it("rejects unexpected arguments", async () => {
        const result = await runScript(INSTALL_DEPENDENCIES, ["extra"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Unexpected arguments: `extra`");
    });
});

describe("test-integration", () => {
    it("prints help", async () => {
        const result = await runScript(TEST_INTEGRATION, ["--help"]);
        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe("");
        expect(result.stdout).toContain("Usage: test-integration");
    });

    it("rejects a missing command", async () => {
        const result = await runScript(TEST_INTEGRATION, []);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Missing command.");
    });

    it("rejects an unknown command", async () => {
        const result = await runScript(TEST_INTEGRATION, ["unknown"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Unknown command: `unknown`");
    });

    it("rejects extra container arguments", async () => {
        const result = await runScript(TEST_INTEGRATION, ["container", "server"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Unexpected arguments: `server`");
    });

    it("rejects a missing virtual machine profile", async () => {
        const result = await runScript(TEST_INTEGRATION, ["virtual-machine"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Missing profile.");
    });

    it("rejects an unknown virtual machine profile", async () => {
        const result = await runScript(TEST_INTEGRATION, ["virtual-machine", "unknown"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Unknown profile: `unknown`");
    });
});

describe("test-end-to-end", () => {
    it("prints help", async () => {
        const result = await runScript(TEST_END_TO_END, ["--help"]);
        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe("");
        expect(result.stdout).toContain("Usage: test-end-to-end");
    });

    it("rejects a missing profile", async () => {
        const result = await runScript(TEST_END_TO_END, []);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Missing profile.");
    });

    it("rejects an unknown profile", async () => {
        const result = await runScript(TEST_END_TO_END, ["unknown"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Unknown profile: `unknown`");
    });

    it("rejects extra arguments", async () => {
        const result = await runScript(TEST_END_TO_END, ["server", "extra"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Unexpected arguments: `extra`");
    });

    it("rejects the removed no-bootstrap flag", async () => {
        const result = await runScript(TEST_END_TO_END, ["server", "--no-bootstrap"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Unexpected arguments: `--no-bootstrap`");
    });
});

interface ScriptResult {
    exitCode: number;
    stderr: string;
    stdout: string;
}
