import { describe, expect, it } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
    buildDiskCreateArguments,
    buildQemuArguments,
    isoForProfile,
    isProfile,
    PROFILES,
} from "../../modules/installer.ts";

const TEST_SCRIPT_URL = new URL("../../scripts/test-installer.ts", import.meta.url);
const TEST_SCRIPT_PATH = fileURLToPath(TEST_SCRIPT_URL);
const TEST_DIRECTORY = tmpdir();
const TEST_DISK = join(TEST_DIRECTORY, "disk.qcow2");
const TEST_VARIABLES = join(TEST_DIRECTORY, "OVMF_VARS.fd");
const EXIT_FAILURE = 1;

const LIVE_OPTIONS = {
    codePath: "/firmware/OVMF_CODE.fd",
    diskPath: TEST_DISK,
    isoPath: "/cache/nixos.iso",
    profile: "desktop" as const,
    variablesPath: TEST_VARIABLES,
};

const INSTALLED_OPTIONS = {
    ...LIVE_OPTIONS,
    isoPath: null,
};

/**
 * Runs the installer VM script with arguments.
 *
 * @param scriptArguments - Arguments passed to the script.
 *
 * @returns Exit code and captured output.
 *
 * @example
 * const result = await runScript(["--help"]);
 */
async function runScript(scriptArguments: Array<string>): Promise<ScriptResult> {
    const commandArguments = [process.execPath, TEST_SCRIPT_PATH, ...scriptArguments];

    const childProcess = Bun.spawn(commandArguments, {
        stderr: "pipe",
        stdin: "ignore",
        stdout: "pipe",
    });

    const stdoutResponse = new Response(childProcess.stdout);
    const stderrResponse = new Response(childProcess.stderr);
    const stdoutPromise = stdoutResponse.text();
    const stderrPromise = stderrResponse.text();
    const [exitCode, stderr, stdout] = await Promise.all([childProcess.exited, stderrPromise, stdoutPromise]);

    return {
        exitCode,
        stderr,
        stdout,
    };
}

interface ScriptResult {
    /** Process exit code. */
    exitCode: number;
    /** Standard error output. */
    stderr: string;
    /** Standard output. */
    stdout: string;
}

describe("installer VM helpers", () => {
    it("defines supported profiles", () => {
        const desktop = isProfile("desktop");
        const server = isProfile("server");
        const other = isProfile("other");
        expect(PROFILES).toEqual(["desktop", "server"]);
        expect(desktop).toBe(true);
        expect(server).toBe(true);
        expect(other).toBe(false);
    });

    it("selects the desktop graphical ISO", () => {
        const iso = isoForProfile("desktop");
        expect(iso.filename).toBe("nixos-graphical-26.11-x86_64-linux.iso");
        expect(iso.url).toContain("latest-nixos-graphical-x86_64-linux.iso");
    });

    it("selects the server minimal ISO", () => {
        const iso = isoForProfile("server");
        expect(iso.filename).toBe("nixos-minimal-26.11-x86_64-linux.iso");
        expect(iso.url).toContain("latest-nixos-minimal-x86_64-linux.iso");
    });

    it("builds disk creation arguments", () => {
        const argumentsList = buildDiskCreateArguments(TEST_DISK);
        expect(argumentsList).toEqual(["qemu-img", "create", "-f", "qcow2", TEST_DISK, "30G"]);
    });

    it("builds live VM arguments", () => {
        const argumentsList = buildQemuArguments(LIVE_OPTIONS);
        expect(argumentsList).toContain("qemu-system-x86_64");
        expect(argumentsList).toContain("provision-installer-desktop");
        expect(argumentsList).toContain("-enable-kvm");
        expect(argumentsList).toContain("-no-reboot");
        expect(argumentsList).toContain("order=d,menu=on");
        expect(argumentsList).toContain("if=pflash,format=raw,unit=0,readonly=on,file=/firmware/OVMF_CODE.fd");
        expect(argumentsList).toContain(`if=pflash,format=raw,unit=1,file=${TEST_VARIABLES}`);
        expect(argumentsList).toContain(`file=${TEST_DISK},if=virtio,format=qcow2`);
        expect(argumentsList).toContain("virtio-net-pci,netdev=net0");
        expect(argumentsList).toContain("user,id=net0");
        expect(argumentsList).toContain("virtio-vga");
        expect(argumentsList).toContain("gtk");
        expect(argumentsList).toContain("-cdrom");
        expect(argumentsList).toContain("/cache/nixos.iso");
    });

    it("boots the installed disk without the ISO", () => {
        const argumentsList = buildQemuArguments(INSTALLED_OPTIONS);
        expect(argumentsList).toContain("order=c,menu=on");
        expect(argumentsList).not.toContain("-cdrom");
        expect(argumentsList).not.toContain("/cache/nixos.iso");
    });
});

describe("test-installer.ts", () => {
    it.each(["-h", "--help"])("prints usage for %s", async (flag) => {
        const result = await runScript([flag]);
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain("Usage: bun source/scripts/test-installer.ts <profile>");
        expect(result.stderr).toBe("");
    });

    it("fails when the profile is missing", async () => {
        const result = await runScript([]);
        expect(result.exitCode).toBe(EXIT_FAILURE);
        expect(result.stderr).toContain("Missing profile.");
    });

    it("fails for an unknown profile", async () => {
        const result = await runScript(["other"]);
        expect(result.exitCode).toBe(EXIT_FAILURE);
        expect(result.stderr).toContain("Unknown profile: `other`");
    });

    it("fails for extra arguments", async () => {
        const result = await runScript(["desktop", "extra"]);
        expect(result.exitCode).toBe(EXIT_FAILURE);
        expect(result.stderr).toContain("Unexpected arguments: extra");
    });
});
