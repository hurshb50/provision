#!/usr/bin/env bun

import { chmod, mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { Command } from "commander";

import { writeStderr, writeStdout } from "../../../system/source/modules/log.ts";
import { pathExists } from "../modules/files.ts";

const BINARY_NAME = "nix-portable";
const EXECUTABLE_MODE = 0o755;
const EXIT_FAILURE = 1;
const NIX_PORTABLE_URL = "https://github.com/DavHau/nix-portable/releases/download/v012/nix-portable-x86_64";
const SHIM_NAME = "nix";

/**
 * Builds the nix shim script.
 *
 * @param binaryPath - Path to nix-portable.
 *
 * @returns Shell script text.
 *
 * @example
 * const script = buildShimScript("/tmp/nix-portable");
 */
function buildShimScript(binaryPath: string): string {
    const quotedPath = quoteShellValue(binaryPath);
    const lines = ["#!/bin/sh", `exec ${quotedPath} nix "$@"`, ""];

    return lines.join("\n");
}

/**
 * Installs the nix-portable binary when missing.
 *
 * @param options - Download destination.
 *
 * @example
 * await installBinary({ binaryPath: "/tmp/nix-portable" });
 */
async function installBinary(options: BinaryOptions): Promise<void> {
    const exists = await pathExists(options.binaryPath);

    if (exists) {
        writeStdout("Nix: nix-portable already installed");
        return;
    }

    writeStdout("Nix: downloading nix-portable...");
    const response = await fetch(NIX_PORTABLE_URL);
    const downloaded = response.ok;
    const failed = !downloaded;

    if (failed) {
        throw new Error(`Could not download nix-portable (HTTP ${response.status}).`);
    }

    const directory = dirname(options.binaryPath);
    const temporaryPath = `${options.binaryPath}.download`;
    await mkdir(directory, { recursive: true });
    await Bun.write(temporaryPath, response);
    await chmod(temporaryPath, EXECUTABLE_MODE);
    await rename(temporaryPath, options.binaryPath);
    writeStdout("Nix: nix-portable installed");
}

/**
 * Installs nix-portable when needed.
 *
 * @throws When the host is unsupported.
 *
 * @example
 * await installPortable();
 */
async function installPortable(): Promise<void> {
    const available = nixAvailable();

    if (available) {
        writeStdout("Nix: available");
        return;
    }

    const linux = process.platform === "linux";
    const x64 = process.arch === "x64";
    const supported = linux && x64;
    const unsupported = !supported;

    if (unsupported) {
        throw new Error("nix-portable supports x86_64-linux only.");
    }

    const homeDirectory = homedir();
    const dataDirectory = join(homeDirectory, ".local/share/provision");
    const binaryPath = join(dataDirectory, BINARY_NAME);
    const shimDirectory = join(homeDirectory, ".local/bin");
    const shimPath = join(shimDirectory, SHIM_NAME);
    await installBinary({ binaryPath });

    await writeShim({
        binaryPath,
        shimPath,
    });

    const pathValue = process.env.PATH ?? "";

    const onPath = isDirectoryOnPath({
        directory: shimDirectory,
        pathValue,
    });

    const missingFromPath = !onPath;

    if (missingFromPath) {
        writeStderr(`Warning: add ${shimDirectory} to PATH.`);
        process.exit(EXIT_FAILURE);
    }
}

/**
 * Checks whether a directory is on `PATH`.
 *
 * @param options - Directory and PATH text.
 *
 * @returns True when the directory is on `PATH`.
 *
 * @example
 * const onPath = isDirectoryOnPath({ directory: "/bin", pathValue: "/bin" });
 */
function isDirectoryOnPath(options: PathOptions): boolean {
    const entries = options.pathValue.split(":");

    return entries.includes(options.directory);
}

/**
 * Runs the command-line interface.
 *
 * @example
 * await main();
 */
async function main(): Promise<void> {
    const program = new Command();
    program.name("install-nix.ts");
    program.description("Install nix-portable when Nix is unavailable.");

    program.action(async (): Promise<void> => {
        await installPortable();
    });

    await program.parseAsync();
}

/**
 * Checks whether Nix is available.
 *
 * @returns True when `nix` is on `PATH`.
 *
 * @example
 * const available = nixAvailable();
 */
function nixAvailable(): boolean {
    return Bun.which("nix") !== null;
}

/**
 * Quotes a value for a shell script.
 *
 * @param value - Value to quote.
 *
 * @returns Single-quoted shell value.
 *
 * @example
 * const quoted = quoteShellValue("a b");
 */
function quoteShellValue(value: string): string {
    const escaped = value.replaceAll("'", "'\\''");

    return `'${escaped}'`;
}

/**
 * Writes the nix shim when missing.
 *
 * @param options - Shim and binary paths.
 *
 * @example
 * await writeShim({ binaryPath: "/tmp/nix-portable", shimPath: "/tmp/nix" });
 */
async function writeShim(options: ShimOptions): Promise<void> {
    const exists = await pathExists(options.shimPath);

    if (exists) {
        return;
    }

    const directory = dirname(options.shimPath);
    const content = buildShimScript(options.binaryPath);
    await mkdir(directory, { recursive: true });
    await writeFile(options.shimPath, content, { mode: EXECUTABLE_MODE });
    writeStdout(`Nix: shim written to ${options.shimPath}`);
}

interface BinaryOptions {
    /** Destination path. */
    binaryPath: string;
}

interface PathOptions {
    /** Directory to search. */
    directory: string;
    /** PATH value. */
    pathValue: string;
}

interface ShimOptions {
    /** Destination path. */
    binaryPath: string;
    /** Shim path. */
    shimPath: string;
}

const isMain = Bun.main === import.meta.path;

if (isMain) {
    await main();
}
