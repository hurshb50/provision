import { describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";

import {
    formatCommandArguments,
    isProfile,
    parseBlockDevices,
    parseDiskChoice,
    partitionCommandArguments,
    partitionPath,
    partitionPaths,
} from "../../../../system/source/modules/install-nixos.ts";

const INSTALL_SCRIPT_URL = new URL("../../../../system/source/scripts/install-nixos.ts", import.meta.url);
const INSTALL_SCRIPT_PATH = fileURLToPath(INSTALL_SCRIPT_URL);
const EXIT_FAILURE = 1;

const SAMPLE_DISKS = [
    {
        model: "Samsung SSD 860",
        path: "/dev/sda",
        size: "476.9G",
        transport: "sata",
    },
    {
        model: "",
        path: "/dev/nvme0n1",
        size: "1.8T",
        transport: "nvme",
    },
];

const SAMPLE_LSBLK = JSON.stringify({
    blockdevices: [
        {
            model: "Samsung SSD 860",
            name: "sda",
            size: "476.9G",
            tran: "sata",
            type: "disk",
        },
        {
            name: "sda1",
            size: "476.9G",
            type: "part",
        },
        {
            name: "loop0",
            size: "2G",
            type: "loop",
        },
        {
            model: "  ",
            name: "nvme0n1",
            size: "1.8T",
            tran: "nvme",
            type: "disk",
        },
    ],
});

/**
 * Runs the installer script with arguments.
 *
 * @param scriptArguments - Arguments passed to the script.
 *
 * @returns Exit code and captured output.
 *
 * @example
 * const result = await runScript(["--help"]);
 */
async function runScript(scriptArguments: Array<string>): Promise<ScriptResult> {
    const commandArguments = [process.execPath, INSTALL_SCRIPT_PATH, ...scriptArguments];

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

describe("install-nixos helpers", () => {
    it("recognizes supported profiles", () => {
        const desktop = isProfile("desktop");
        const server = isProfile("server");
        const invalid = isProfile("other");
        expect(desktop).toBe(true);
        expect(server).toBe(true);
        expect(invalid).toBe(false);
    });

    it.each([
        ["/dev/sda", 1, "/dev/sda1"],
        ["/dev/sda", 2, "/dev/sda2"],
        ["/dev/nvme0n1", 1, "/dev/nvme0n1p1"],
        ["/dev/nvme0n1", 2, "/dev/nvme0n1p2"],
        ["/dev/mmcblk0", 1, "/dev/mmcblk0p1"],
    ])("builds partition path for %s partition %d", (diskPath, partitionNumber, expected) => {
        const path = partitionPath(diskPath, partitionNumber);
        expect(path).toBe(expected);
    });

    it("builds ESP and root paths", () => {
        const paths = partitionPaths("/dev/nvme0n1");

        expect(paths).toEqual({
            esp: "/dev/nvme0n1p1",
            root: "/dev/nvme0n1p2",
        });
    });

    it("builds partitioning commands", () => {
        const commands = partitionCommandArguments("/dev/sda");

        expect(commands).toEqual([
            ["sgdisk", "--zap-all", "/dev/sda"],
            ["sgdisk", "--new=1:0:+1G", "--typecode=1:EF00", "--change-name=1:ESP", "/dev/sda"],
            ["sgdisk", "--new=2:0:0", "--typecode=2:8300", "--change-name=2:nixos", "/dev/sda"],
        ]);
    });

    it("builds formatting commands", () => {
        const commands = formatCommandArguments("/dev/sda");

        expect(commands).toEqual([
            ["mkfs.fat", "-F", "32", "-n", "boot", "/dev/sda1"],
            ["mkfs.ext4", "-F", "-L", "nixos", "/dev/sda2"],
        ]);
    });

    it("parses disk entries from lsblk output", () => {
        const disks = parseBlockDevices(SAMPLE_LSBLK);
        expect(disks).toEqual(SAMPLE_DISKS);
    });

    it("ignores invalid lsblk output", () => {
        const invalidJson = parseBlockDevices("not json");
        const missingDevices = parseBlockDevices("{}");
        expect(invalidJson).toEqual([]);
        expect(missingDevices).toEqual([]);
    });

    it.each([
        ["1", "/dev/sda"],
        ["2", "/dev/nvme0n1"],
        [" 2 ", "/dev/nvme0n1"],
    ])("parses disk choice %s", (input, expectedPath) => {
        const disk = parseDiskChoice({
            disks: SAMPLE_DISKS,
            input,
        });

        expect(disk?.path).toBe(expectedPath);
    });

    it.each(["", "0", "3", "abc", "1a", "-1"])("rejects disk choice %s", (input) => {
        const disk = parseDiskChoice({
            disks: SAMPLE_DISKS,
            input,
        });

        expect(disk).toBeUndefined();
    });
});

describe("install-nixos.ts", () => {
    it.each(["-h", "--help"])("prints usage for %s", async (flag) => {
        const result = await runScript([flag]);
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain("Usage: install-nixos <desktop|server>");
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
        expect(result.stderr).toContain("Unexpected arguments: `extra`");
    });
});
