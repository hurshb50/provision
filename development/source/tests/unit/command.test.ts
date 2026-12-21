import { describe, expect, it } from "bun:test";

import { runCommand } from "../../../../provisioning/source/modules/command.ts";

describe("runCommand", () => {
    it("captures stdout and stderr", async () => {
        const result = await runCommand({
            commandArguments: ["sh", "-c", "printf out; printf err >&2"],
        });

        expect(result).toEqual({
            exitCode: 0,
            stderr: "err",
            stdout: "out",
        });
    });

    it("passes standard input", async () => {
        const result = await runCommand({
            commandArguments: ["cat"],
            stdin: "hello",
        });

        expect(result.stdout).toBe("hello");
    });

    it("returns failure for a missing command", async () => {
        const result = await runCommand({
            commandArguments: ["provision-command-that-does-not-exist"],
        });

        expect(result.exitCode).not.toBe(0);
        expect(result.stderr).not.toBe("");
    });

    it("returns the exit code in interactive mode", async () => {
        const result = await runCommand({
            commandArguments: ["sh", "-c", "exit 7"],
            interactive: true,
        });

        expect(result.exitCode).toBe(7);
    });

    it("passes environment overrides", async () => {
        const result = await runCommand({
            commandArguments: ["sh", "-c", 'printf %s "$PROVISION_TEST"'],
            environment: {
                ...process.env,
                PROVISION_TEST: "value",
            },
        });

        expect(result.stdout).toBe("value");
    });
});
