import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runCommand } from "../../../../provisioning/source/modules/command.ts";

const REPOSITORY_URL = new URL("../../../../", import.meta.url);
const REPOSITORY_ROOT = fileURLToPath(REPOSITORY_URL);
const IMAGE = "provision-integration-server";
const PROFILE = "server";
const BUILD_TIMEOUT = 900_000;
const RUN_TIMEOUT = 300_000;
const DOCTOR_COMMAND = "cd ~/.dotfiles && mise run doctor";

const RERUN_COMMAND =
    "cd ~/.dotfiles && MISE_GITHUB_ATTESTATIONS=false MISE_SLSA=false mise -E server bootstrap --from ~/provision --from-dir ~/.dotfiles --skip services --force-dotfiles --save-env --yes && mise run doctor";

async function buildImage(): Promise<void> {
    const dockerfile = join(REPOSITORY_ROOT, "development/Dockerfile");

    const result = await runDocker([
        "build",
        "-f",
        dockerfile,
        "--build-arg",
        `PROFILE=${PROFILE}`,
        "-t",
        IMAGE,
        REPOSITORY_ROOT,
    ]);

    const failed = result.exitCode !== 0;

    if (failed) {
        const stderr = result.stderr.trim();
        const hasStderr = stderr !== "";
        const output = hasStderr ? stderr : result.stdout.trim();
        throw new Error(`Docker build failed: ${output}`);
    }
}

async function removeImage(): Promise<void> {
    await runDocker(["image", "rm", "--force", IMAGE]);
}

async function runContainer(command: string): Promise<CommandResult> {
    return runDocker(["run", "--rm", IMAGE, "bash", "-lc", command]);
}

async function runDocker(commandArguments: Array<string>): Promise<CommandResult> {
    return runCommand({
        commandArguments: ["docker", ...commandArguments],
    });
}

describe("server profile integration", () => {
    beforeAll(
        async () => {
            await buildImage();
        },
        { timeout: BUILD_TIMEOUT },
    );

    afterAll(async () => {
        await removeImage();
    });

    it(
        "passes doctor after bootstrap",
        async () => {
            const result = await runContainer(DOCTOR_COMMAND);
            const output = `${result.stdout}\n${result.stderr}`;
            expect(result.exitCode).toBe(0);
            expect(output).toContain("Doctor");
            expect(output).toContain("  * ");
            expect(output).toContain("Next steps ----");
        },
        { timeout: RUN_TIMEOUT },
    );

    it(
        "reruns bootstrap idempotently",
        async () => {
            const result = await runContainer(RERUN_COMMAND);
            const output = `${result.stdout}\n${result.stderr}`;
            expect(result.exitCode).toBe(0);
            expect(output).toContain("already installed");
            expect(output).toContain("already converged");
            expect(output).toContain("all files are applied");
            expect(output).toContain("all tools are installed");
            expect(output).toContain("  * ");
            expect(output).toContain("Next steps ----");
        },
        { timeout: RUN_TIMEOUT },
    );
});

interface CommandResult {
    exitCode: number;
    stderr: string;
    stdout: string;
}
