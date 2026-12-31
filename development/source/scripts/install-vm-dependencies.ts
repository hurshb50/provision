#!/usr/bin/env bun

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Command } from "commander";

import { writeInfo, writeProgress, writeSuccess } from "../../../system/source/modules/terminal.ts";
import { requireCommands, runCommand } from "../modules/command.ts";
import {
    buildNixBuildArguments,
    buildNixShellArguments,
    VM_OVMF_ATTRIBUTE,
    VM_QEMU_ATTRIBUTE,
} from "../modules/installer.ts";

const REPOSITORY_URL = new URL("../../../", import.meta.url);
const REPOSITORY_PATH = fileURLToPath(REPOSITORY_URL);
const REPOSITORY_ROOT = resolve(REPOSITORY_PATH);
const FLAKE_PATH = `path:${REPOSITORY_ROOT}/system`;

/**
 * Builds a VM dependency package with Nix.
 *
 * @param packageAttribute - Flake package attribute.
 *
 * @returns Store path of the built package.
 *
 * @throws When the package cannot be built.
 *
 * @example
 * const storePath = await buildPackage(VM_QEMU_ATTRIBUTE);
 */
async function buildPackage(packageAttribute: string): Promise<string> {
    writeProgress(`Installing ${packageAttribute}...`);

    const commandArguments = buildNixBuildArguments({
        flakePath: FLAKE_PATH,
        packageAttribute,
    });

    const result = await runCommand({ commandArguments });
    const failed = result.exitCode !== 0;

    if (failed) {
        const output = [result.stderr.trim(), result.stdout.trim()].filter((line) => line !== "");
        const detail = output.join("\n");

        throw new Error(`Could not install ${packageAttribute}.\n${detail}`);
    }

    const lines = result.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");

    const storePath = lines.at(-1);
    const missing = storePath === undefined || storePath === "";

    if (missing) {
        throw new Error(`Could not resolve ${packageAttribute}.`);
    }

    writeInfo(storePath);

    return storePath;
}

/**
 * Installs VM test dependencies.
 *
 * @throws When dependencies cannot be built.
 *
 * @example
 * await installVmDependencies();
 */
async function installVmDependencies(): Promise<void> {
    requireCommands(["nix"]);
    await buildPackage(VM_QEMU_ATTRIBUTE);
    await buildPackage(VM_OVMF_ATTRIBUTE);
    await verifyQemuDisplay();
    writeSuccess("VM dependencies installed.");
}

/**
 * Runs the command-line interface.
 *
 * @example
 * await main();
 */
async function main(): Promise<void> {
    const program = new Command();
    program.name("install-vm-dependencies.ts");
    program.description("Install VM test dependencies with Nix.");

    program.action(async (): Promise<void> => {
        await installVmDependencies();
    });

    await program.parseAsync();
}

/**
 * Checks that Nix-provided QEMU supports the GTK display.
 *
 * @throws When the GTK display backend is unavailable.
 *
 * @example
 * await verifyQemuDisplay();
 */
async function verifyQemuDisplay(): Promise<void> {
    const commandArguments = buildNixShellArguments({
        commandArguments: ["qemu-system-x86_64", "-display", "help"],
        flakePath: FLAKE_PATH,
        packageAttribute: VM_QEMU_ATTRIBUTE,
    });

    const result = await runCommand({ commandArguments });
    const output = `${result.stdout}\n${result.stderr}`;
    const available = result.exitCode === 0 && output.includes("gtk");
    const missing = !available;

    if (missing) {
        throw new Error("QEMU GTK display is unavailable.");
    }
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
