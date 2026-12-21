import { describe, expect, it } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CLEANUP_ENTRIES } from "../../../../provisioning/source/modules/cleanup.ts";
import { pathExists } from "../../../../provisioning/source/modules/files.ts";

const CLEANUP_URL = new URL("../../../../provisioning/source/scripts/cleanup.ts", import.meta.url);
const CLEANUP = fileURLToPath(CLEANUP_URL);
const TEMPORARY_DIRECTORY = tmpdir();
const TEMPORARY_PREFIX = join(TEMPORARY_DIRECTORY, "provision-cleanup-");

const REMOVE_OPTIONS = {
    force: true,
    recursive: true,
};

async function createStubs(root: string): Promise<Fixture> {
    const binaryDirectory = join(root, "bin");
    const home = join(root, "home");
    await mkdir(binaryDirectory, { recursive: true });
    await mkdir(home, { recursive: true });
    const sudoPath = join(binaryDirectory, "sudo");
    const dpkgQueryPath = join(binaryDirectory, "dpkg-query");
    const snapPath = join(binaryDirectory, "snap");
    await writeFile(sudoPath, '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$HOME/sudo-arguments.txt"\nexit 0\n');

    await writeFile(
        dpkgQueryPath,
        "#!/bin/sh\nprintf '%s\\n' 'firefox installed' 'gh installed' 'yelp installed' 'other installed'\n",
    );

    await writeFile(
        snapPath,
        "#!/bin/sh\nif [ \"$1\" = \"list\" ]; then\n    printf '%s\\n' 'Name Version Rev Tracking Publisher Notes' 'firefox 1 1 latest/stable mozilla -'\n    exit 0\nfi\nexit 1\n",
    );

    await chmod(sudoPath, 0o755);
    await chmod(dpkgQueryPath, 0o755);
    await chmod(snapPath, 0o755);
    const path = process.env.PATH ?? "";

    const environment = {
        ...process.env,
        HOME: home,
        PATH: `${binaryDirectory}:${path}`,
    };

    return {
        environment,
        home,
        sudoArgumentsPath: join(home, "sudo-arguments.txt"),
    };
}

async function createUserFile(home: string, relativePath: string, contents = "data"): Promise<string> {
    const path = join(home, relativePath);
    const directory = dirname(path);
    await mkdir(directory, { recursive: true });
    await writeFile(path, contents);

    return path;
}

async function runCleanup(
    commandArguments: Array<string>,
    environment?: Record<string, string | undefined>,
): Promise<ScriptResult> {
    const childProcess = Bun.spawn([process.execPath, CLEANUP, ...commandArguments], {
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

async function withStubs(run: (fixture: Fixture) => Promise<void>): Promise<void> {
    const root = await mkdtemp(TEMPORARY_PREFIX);

    try {
        const fixture = await createStubs(root);
        await run(fixture);
    } finally {
        await rm(root, REMOVE_OPTIONS);
    }
}

describe("cleanup list", () => {
    it("includes approved removals", () => {
        const serialized = JSON.stringify(CLEANUP_ENTRIES);
        expect(serialized).toContain('"name":"firefox"');
        expect(serialized).toContain('"name":"yelp"');
        expect(serialized).toContain('"name":"libreoffice-writer"');
        expect(serialized).toContain('"name":"thunderbird"');
    });

    it("keeps approved apps", () => {
        const serialized = JSON.stringify(CLEANUP_ENTRIES);
        expect(serialized).not.toContain('"name":"snap-store"');
        expect(serialized).not.toContain('"name":"usb-creator-gtk"');
    });

    it("keeps package-managed keyrings and debsig paths", () => {
        const serialized = JSON.stringify(CLEANUP_ENTRIES);
        expect(serialized).not.toContain("brave-browser-archive-keyring.gpg");
        expect(serialized).not.toContain("1password-archive-keyring.gpg");
        expect(serialized).not.toContain("AC2D62742012EA22");
    });
});

describe("cleanup script", () => {
    it("prints help", async () => {
        const result = await runCleanup(["--help"]);
        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe("");
        expect(result.stdout).toContain("Usage: cleanup");
    });

    it("rejects unknown arguments", async () => {
        const result = await runCleanup(["--unknown"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("Unknown argument: `--unknown`");
    });

    it("lists pending removals in dry-run mode", async () => {
        await withStubs(async (fixture) => {
            await createUserFile(fixture.home, ".config/google-chrome/Default/Preferences");
            const result = await runCleanup(["--dry-run"], fixture.environment);
            expect(result.exitCode).toBe(0);
            expect(result.stderr).toBe("");
            expect(result.stdout).toContain("Cleanup");
            expect(result.stdout).toContain("firefox");
            expect(result.stdout).toContain("gh");
            expect(result.stdout).toContain("yelp");
            expect(result.stdout).toContain("~/.config/google-chrome");
            const chromePath = join(fixture.home, ".config/google-chrome/Default/Preferences");
            const chromeExists = await pathExists(chromePath);
            expect(chromeExists).toBe(true);
            const sudoLogExists = await pathExists(fixture.sudoArgumentsPath);
            expect(sudoLogExists).toBe(false);
        });
    });

    it("removes retired tools and user data", async () => {
        await withStubs(async (fixture) => {
            await createUserFile(fixture.home, ".config/google-chrome/Default/Preferences");
            await createUserFile(fixture.home, ".config/vite-plus/config.json");
            await createUserFile(fixture.home, ".local/zed.app/bin/zed");
            await createUserFile(fixture.home, ".local/bin/zed");

            await createUserFile(
                fixture.home,
                ".local/share/applications/dev.zed.Zed.desktop",
                "[Desktop Entry]\nExec=zed %U\n",
            );

            await createUserFile(fixture.home, ".local/share/blesh/ble.sh");
            await createUserFile(fixture.home, ".config/git/work.gitconfig");
            await createUserFile(fixture.home, ".npm/cache");
            const result = await runCleanup([], fixture.environment);
            expect(result.exitCode).toBe(0);
            expect(result.stdout).toBe("");
            expect(result.stderr).toBe("");

            const removed = [
                ".config/google-chrome",
                ".config/vite-plus",
                ".local/zed.app",
                ".local/bin/zed",
                ".local/share/applications/dev.zed.Zed.desktop",
                ".local/share/blesh",
                ".config/git/work.gitconfig",
                ".npm",
            ];

            const checks = removed.map(async (relativePath) => {
                const path = join(fixture.home, relativePath);
                const exists = await pathExists(path);

                return exists;
            });

            const results = await Promise.all(checks);
            expect(results).not.toContain(true);
            const sudoText = await Bun.file(fixture.sudoArgumentsPath).text();
            expect(sudoText).toContain("apt-get purge -y");
            expect(sudoText).toContain("firefox");
            expect(sudoText).toContain("gh");
            expect(sudoText).toContain("yelp");
            expect(sudoText).toContain("snap remove --purge firefox");
        });
    });

    it("preserves a git ble.sh checkout", async () => {
        await withStubs(async (fixture) => {
            const entry = await createUserFile(fixture.home, ".local/share/blesh/ble.sh");
            await createUserFile(fixture.home, ".local/share/blesh/.git/HEAD");
            const result = await runCleanup([], fixture.environment);
            expect(result.exitCode).toBe(0);
            const exists = await pathExists(entry);
            expect(exists).toBe(true);
        });
    });

    it("preserves a mise-managed Zed desktop entry", async () => {
        await withStubs(async (fixture) => {
            const contents = "[Desktop Entry]\nExec=/home/me/.local/share/mise/installs/zed/zed %U\n";
            const entry = await createUserFile(fixture.home, ".local/share/applications/dev.zed.Zed.desktop", contents);
            const result = await runCleanup([], fixture.environment);
            expect(result.exitCode).toBe(0);
            const text = await Bun.file(entry).text();
            expect(text).toBe(contents);
        });
    });
});

interface Fixture {
    environment: Record<string, string | undefined>;
    home: string;
    sudoArgumentsPath: string;
}

interface ScriptResult {
    exitCode: number;
    stderr: string;
    stdout: string;
}
