import { describe, expect, it } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { checkBootstrap, checkDotfiles } from "../../../../provisioning/source/modules/mise.ts";

const TEMPORARY_DIRECTORY = tmpdir();
const TEMPORARY_PREFIX = join(TEMPORARY_DIRECTORY, "provision-mise-");

const REMOVE_OPTIONS = {
    force: true,
    recursive: true,
};

const PASSING_BOOTSTRAP = JSON.stringify({
    files: [
        {
            action: "noop",
            id: {
                kind: "file",
                name: "/etc/example",
            },
        },
    ],
    packages: {
        apt: {
            available: true,
            packages: [
                {
                    package: "git",
                    state: "installed",
                },
            ],
        },
    },
    repos: [
        {
            path_raw: "~/.local/share/blesh",
            state: "current",
        },
    ],
    services: [
        {
            action: "noop",
            id: {
                kind: "service",
                name: "docker",
            },
        },
    ],
    tools: [
        {
            state: "installed",
            tool: "gh",
        },
    ],
});

const FAILING_BOOTSTRAP = JSON.stringify({
    files: [
        {
            action: "create",
            id: {
                kind: "file",
                name: "/etc/brave/policies/managed/mise.json",
            },
        },
    ],
    packages: {
        apt: {
            available: true,
            packages: [
                {
                    package: "gawk",
                    state: "missing",
                },
            ],
        },
    },
    repos: [
        {
            path_raw: "~/.local/share/blesh",
            state: "conflict",
        },
    ],
    services: [
        {
            action: "unknown",
            id: {
                kind: "service",
                name: "docker",
            },
        },
    ],
    tools: [
        {
            state: "missing",
            tool: "gh",
        },
    ],
});

const UNKNOWN_FILE_BOOTSTRAP = JSON.stringify({
    files: [
        {
            action: "unknown",
            id: {
                kind: "file",
                name: "/etc/example",
            },
        },
    ],
    packages: {},
    repos: [],
    services: [],
    tools: [],
});

const APPLIED_DOTFILES = JSON.stringify({
    edits: [],
    files: [{ state: "applied" }, { state: "applied" }],
});

const FAILING_DOTFILES = JSON.stringify({
    edits: [],
    files: [{ state: "differs" }, { state: "missing" }],
});

function restoreEnvironment(name: string, value: string | undefined): void {
    const missing = value === undefined;

    if (missing) {
        delete process.env[name];

        return;
    }

    process.env[name] = value;
}

async function withMiseStub<T>(options: StubOptions, run: () => Promise<T>): Promise<T> {
    const root = await mkdtemp(TEMPORARY_PREFIX);
    const binaryDirectory = join(root, "bin");
    const output = join(root, "output.json");
    const error = join(root, "error.txt");
    const stub = join(binaryDirectory, "mise");
    await mkdir(binaryDirectory, { recursive: true });
    await writeFile(output, options.output);
    await writeFile(error, options.stderr);
    const script = `#!/bin/sh\ncat '${output}'\ncat '${error}' >&2\nexit ${options.exitCode}\n`;
    await writeFile(stub, script);
    await chmod(stub, 0o755);
    const previousPath = process.env.PATH;
    const previousBinary = process.env.MISE_BIN;
    process.env.PATH = `${binaryDirectory}:${previousPath ?? ""}`;
    process.env.MISE_BIN = "mise";

    try {
        return await run();
    } finally {
        restoreEnvironment("PATH", previousPath);
        restoreEnvironment("MISE_BIN", previousBinary);
        await rm(root, REMOVE_OPTIONS);
    }
}

const OPTIONS = {
    profile: "server",
    repositoryRoot: "/repository",
};

describe("checkBootstrap", () => {
    it("passes when mise reports converged state", async () => {
        const results = await withMiseStub(
            {
                exitCode: 0,
                output: PASSING_BOOTSTRAP,
                stderr: "",
            },
            async () => checkBootstrap(OPTIONS),
        );

        const statuses = results.map((result) => result.status);
        expect(statuses).toEqual(["pass", "pass", "pass", "pass", "pass"]);

        expect(results[0]).toEqual({
            label: "Packages",
            status: "pass",
            value: "1 installed",
        });

        expect(results[1]).toEqual({
            label: "Files",
            status: "pass",
            value: "1 unchanged",
        });

        expect(results[2]).toEqual({
            label: "Repositories",
            status: "pass",
            value: "1 current",
        });

        expect(results[3]).toEqual({
            label: "Services",
            status: "pass",
            value: "1 active",
        });

        expect(results[4]).toEqual({
            label: "Tools",
            status: "pass",
            value: "1 installed",
        });
    });

    it("reports package, file, repository, service, and tool issues", async () => {
        const results = await withMiseStub(
            {
                exitCode: 0,
                output: FAILING_BOOTSTRAP,
                stderr: "",
            },
            async () => checkBootstrap(OPTIONS),
        );

        expect(results).toEqual([
            {
                details: ["gawk (missing)"],
                label: "Packages",
                status: "fail",
                value: "Missing packages",
            },
            {
                details: ["/etc/brave/policies/managed/mise.json (create)"],
                label: "Files",
                status: "fail",
                value: "Need attention",
            },
            {
                details: ["~/.local/share/blesh (conflict)"],
                label: "Repositories",
                status: "fail",
                value: "Need attention",
            },
            {
                details: ["docker (unknown)"],
                label: "Services",
                status: "warn",
                value: "Need attention",
            },
            {
                details: ["gh (missing)"],
                label: "Tools",
                status: "fail",
                value: "Need attention",
            },
        ]);
    });

    it("warns when file state is unknown", async () => {
        const results = await withMiseStub(
            {
                exitCode: 0,
                output: UNKNOWN_FILE_BOOTSTRAP,
                stderr: "",
            },
            async () => checkBootstrap(OPTIONS),
        );

        expect(results[0]).toEqual({
            label: "Packages",
            status: "pass",
            value: "0 installed",
        });

        expect(results[1]).toEqual({
            details: ["/etc/example (unknown)"],
            label: "Files",
            status: "warn",
            value: "Need attention",
        });
    });

    it("fails on invalid output", async () => {
        const results = await withMiseStub(
            {
                exitCode: 0,
                output: "not json",
                stderr: "",
            },
            async () => checkBootstrap(OPTIONS),
        );

        expect(results).toEqual([
            {
                label: "Bootstrap",
                status: "fail",
                value: "Invalid status output",
            },
        ]);
    });

    it("fails when mise exits unsuccessfully", async () => {
        const results = await withMiseStub(
            {
                exitCode: 2,
                output: "",
                stderr: "mise failed",
            },
            async () => checkBootstrap(OPTIONS),
        );

        expect(results).toEqual([
            {
                details: ["bootstrap status failed: mise failed"],
                label: "Bootstrap",
                status: "fail",
                value: "Status check failed",
            },
        ]);
    });
});

describe("checkDotfiles", () => {
    it("passes when dotfiles are applied", async () => {
        const result = await withMiseStub(
            {
                exitCode: 0,
                output: APPLIED_DOTFILES,
                stderr: "",
            },
            async () => checkDotfiles(OPTIONS),
        );

        expect(result).toEqual({
            label: "Dotfiles",
            status: "pass",
            value: "2 entries applied",
        });
    });

    it("fails when dotfiles differ", async () => {
        const result = await withMiseStub(
            {
                exitCode: 0,
                output: FAILING_DOTFILES,
                stderr: "",
            },
            async () => checkDotfiles(OPTIONS),
        );

        expect(result).toEqual({
            details: ["2 entries differ; run `mise dot apply`."],
            label: "Dotfiles",
            status: "fail",
            value: "Need attention",
        });
    });

    it("fails on invalid output", async () => {
        const result = await withMiseStub(
            {
                exitCode: 0,
                output: "not json",
                stderr: "",
            },
            async () => checkDotfiles(OPTIONS),
        );

        expect(result).toEqual({
            label: "Dotfiles",
            status: "fail",
            value: "Invalid status output",
        });
    });
});

interface StubOptions {
    exitCode: number;
    output: string;
    stderr: string;
}
