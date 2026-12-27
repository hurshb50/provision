import { describe, expect, it } from "bun:test";
import { access, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT_URL = new URL("../../../../", import.meta.url);
const REPO_ROOT = fileURLToPath(REPO_ROOT_URL);
const AUTH_SCRIPT_PATH = join(REPO_ROOT, "system/source/assets/scripts/setup-authentication.ts");
const DARK_READER_EXTENSION_ID = "eimadpbcbfnmbkopoojfekhnkhdbieeh";
const EXECUTE_MASK = 0o111;
const RESTORE_ON_STARTUP = 5;
const VAULT_EXTENSION_ID = "aeblfdkhhhdcdjpifhhbdiojplfjncoa";

const COMMON_SYSTEM_EXPECTATIONS = [
    '"vivaldi"',
    "programs._1password.enable = true",
    "users.users.hursh",
    "virtualisation.docker.enable = true",
];

const DESKTOP_HOST_IMPORTS = [
    "../modules/home-desktop.nix",
    "../modules/system-common.nix",
    "../modules/system-desktop.nix",
    "./desktop-hardware.nix",
];

const SERVER_HOST_IMPORTS = [
    "../modules/home-common.nix",
    "../modules/system-common.nix",
    "../modules/system-server.nix",
    "./server-hardware.nix",
];

const HARDWARE_TEMPLATES = [
    "system/source/assets/hosts/desktop-hardware.nix",
    "system/source/assets/hosts/server-hardware.nix",
];

const LEGACY_PATHS = [
    ".dockerignore",
    "bootstrap.sh",
    "development/Dockerfile",
    "development/source/tests/unit/bootstrap.test.ts",
    "development/source/tests/unit/brave-settings.test.ts",
    "development/source/tests/unit/cleanup.test.ts",
    "development/source/tests/unit/doctor.test.ts",
    "development/source/tests/unit/mise.test.ts",
    "development/source/tests/unit/profiles.test.ts",
    "development/source/tests/unit/scripts.test.ts",
    "mise",
    "system/source/assets/modules/brave-settings.ts",
    "system/source/assets/packages/brave-settings.nix",
    "system/source/assets/policies/common/brave-policies.json",
    "system/source/assets/policies/desktop/brave-extensions.json",
    "system/source/assets/scripts/brave-settings.ts",
    "system/source/assets/scripts/cleanup.ts",
    "system/source/assets/scripts/doctor.ts",
    "system/source/assets/scripts/gnome-settings.ts",
    "system/source/assets/scripts/setup-authentication.sh",
    "system/source/assets/scripts/zed-desktop-entry.ts",
];

const REQUIRED_LAYOUT = [
    "system/flake.lock",
    "system/flake.nix",
    "system/source/assets/hosts/desktop-hardware.nix",
    "system/source/assets/hosts/desktop.nix",
    "system/source/assets/hosts/server-hardware.nix",
    "system/source/assets/hosts/server.nix",
    "system/source/assets/packages/comic-code.nix",
    "system/source/assets/packages/nerd-font-symbols.nix",
    "system/source/assets/packages/setup-authentication.nix",
    "system/source/assets/packages/vivaldi-settings.nix",
    "system/source/assets/policies/common/vivaldi-policies.json",
    "system/source/assets/policies/desktop/vivaldi-extensions.json",
    "system/source/assets/modules/home-common.nix",
    "system/source/assets/modules/home-desktop.nix",
    "system/source/assets/modules/log.ts",
    "system/source/assets/modules/terminal.ts",
    "system/source/assets/modules/system-common.nix",
    "system/source/assets/modules/system-desktop.nix",
    "system/source/assets/modules/system-server.nix",
    "system/source/assets/modules/vivaldi-settings.ts",
    "system/source/assets/scripts/setup-authentication.ts",
    "system/source/assets/scripts/vivaldi-settings.ts",
    "system/source/assets/tests/checks.nix",
    "system/source/assets/tests/desktop-virtual-machine.nix",
    "system/source/assets/tests/end-to-end-virtual-machine.nix",
    "system/source/assets/tests/server-virtual-machine.nix",
];

/**
 * Converts a JSON value into a record.
 *
 * @param value - Parsed JSON value.
 *
 * @returns Record value or an empty object.
 *
 * @example
 * const record = asRecord(value);
 */
function asRecord(value: unknown): Record<string, unknown> {
    const record = isRecord(value);

    if (record) {
        return value;
    }

    return {};
}

/**
 * Finds target configuration files with forbidden references.
 *
 * @param files - Configuration files to inspect.
 *
 * @returns Paths containing forbidden references.
 *
 * @example
 * const violations = findForbiddenReferences(files);
 */
function findForbiddenReferences(files: Array<FileContents>): Array<string> {
    const offenders = files.filter((file) => hasForbiddenReference(file.contents));

    return offenders.map((file) => file.path);
}

/**
 * Finds expected strings missing from text.
 *
 * @param options - Text and expected strings.
 *
 * @returns Missing strings.
 *
 * @example
 * const missing = findMissingStrings({ contents, expected });
 */
function findMissingStrings(options: MissingStringsOptions): Array<string> {
    return options.expected.filter((value) => !options.contents.includes(value));
}

/**
 * Checks whether text references forbidden source paths.
 *
 * @param contents - File contents.
 *
 * @returns True when a forbidden path is present.
 *
 * @example
 * const forbidden = hasForbiddenReference(contents);
 */
function hasForbiddenReference(contents: string): boolean {
    const hasDevelopment = contents.includes("development/");

    return hasDevelopment;
}

/**
 * Checks whether a path is a regular file.
 *
 * @param path - Path to inspect.
 *
 * @returns True when the path is a regular file.
 *
 * @example
 * const file = await isFile("flake.nix");
 */
async function isFile(path: string): Promise<boolean> {
    try {
        const stats = await stat(path);

        return stats.isFile();
    } catch {
        return false;
    }
}

/**
 * Checks whether a JSON value is a record.
 *
 * @param value - Value to inspect.
 *
 * @returns True when the value is a plain object.
 *
 * @example
 * const record = isRecord(value);
 */
function isRecord(value: unknown): value is Record<string, unknown> {
    const isObject = typeof value === "object" && value !== null;
    const isArray = Array.isArray(value);
    const isNotArray = !isArray;

    return isObject && isNotArray;
}

/**
 * Lists NixOS target configuration files.
 *
 * @returns Absolute configuration file paths.
 *
 * @example
 * const files = await listConfigurationFiles();
 */
async function listConfigurationFiles(): Promise<Array<string>> {
    const flakePath = repositoryPath("system/flake.nix");
    const hostsDirectory = repositoryPath("system/source/assets/hosts");
    const modulesDirectory = repositoryPath("system/source/assets/modules");
    const hostsFiles = await listNixFiles(hostsDirectory);
    const moduleFiles = await listNixFiles(modulesDirectory);

    return [flakePath, ...hostsFiles, ...moduleFiles];
}

/**
 * Lists Nix files under a directory.
 *
 * @param directory - Directory to search.
 *
 * @returns Absolute Nix file paths.
 *
 * @example
 * const files = await listNixFiles(directory);
 */
async function listNixFiles(directory: string): Promise<Array<string>> {
    const entries = await readdir(directory, {
        recursive: true,
        withFileTypes: true,
    });

    const nixEntries = entries.filter((entry) => entry.isFile() && entry.name.endsWith(".nix"));

    return nixEntries.map((entry) => join(entry.parentPath, entry.name));
}

/**
 * Parses JSON text into a record.
 *
 * @param text - JSON text.
 *
 * @returns Parsed record or an empty object.
 *
 * @example
 * const record = parseJsonRecord(text);
 */
function parseJsonRecord(text: string): Record<string, unknown> {
    const value: unknown = JSON.parse(text);
    const record = isRecord(value);

    if (record) {
        return value;
    }

    return {};
}

/**
 * Checks whether a path exists.
 *
 * @param path - Path to inspect.
 *
 * @returns True when the path exists.
 *
 * @example
 * const exists = await pathExists("bootstrap.sh");
 */
async function pathExists(path: string): Promise<boolean> {
    try {
        await access(path);

        return true;
    } catch {
        return false;
    }
}

/**
 * Reads configuration files and their contents.
 *
 * @returns Configuration file contents.
 *
 * @example
 * const files = await readConfigurationFiles();
 */
async function readConfigurationFiles(): Promise<Array<FileContents>> {
    const paths = await listConfigurationFiles();

    const reads = paths.map(async (path) => {
        const contents = await readFile(path, "utf8");

        return {
            contents,
            path,
        };
    });

    return Promise.all(reads);
}

/**
 * Resolves a path relative to the repository root.
 *
 * @param relativePath - Repository-relative path.
 *
 * @returns Absolute path.
 *
 * @example
 * const path = repositoryPath("flake.nix");
 */
function repositoryPath(relativePath: string): string {
    return join(REPO_ROOT, relativePath);
}

/**
 * Extracts string entries from an unknown value.
 *
 * @param value - Candidate array.
 *
 * @returns String entries.
 *
 * @example
 * const entries = stringsFrom(value);
 */
function stringsFrom(value: unknown): Array<string> {
    const isList = Array.isArray(value);

    if (isList) {
        return value.filter((item) => typeof item === "string");
    }

    return [];
}

interface FileContents {
    /** File contents. */
    contents: string;
    /** Absolute file path. */
    path: string;
}

interface MissingStringsOptions {
    /** Text to search. */
    contents: string;
    /** Strings expected in the text. */
    expected: Array<string>;
}

describe("repository migration", () => {
    it.each(REQUIRED_LAYOUT)("requires %s", async (relativePath) => {
        const path = repositoryPath(relativePath);
        const file = await isFile(path);
        expect(file).toBe(true);
    });

    it.each(LEGACY_PATHS)("removes legacy path %s", async (relativePath) => {
        const path = repositoryPath(relativePath);
        const exists = await pathExists(path);
        expect(exists).toBe(false);
    });

    it("pins nixpkgs and home-manager in flake.lock", async () => {
        const path = repositoryPath("system/flake.lock");
        const text = await readFile(path, "utf8");
        const lock = parseJsonRecord(text);
        const nodes = asRecord(lock.nodes);
        const hasNixpkgs = Object.hasOwn(nodes, "nixpkgs");
        const hasHomeManager = Object.hasOwn(nodes, "home-manager");
        const nixpkgsNode = asRecord(nodes.nixpkgs);
        const homeManagerNode = asRecord(nodes["home-manager"]);
        const nixpkgsLocked = asRecord(nixpkgsNode.locked);
        const homeManagerLocked = asRecord(homeManagerNode.locked);
        expect(hasNixpkgs).toBe(true);
        expect(hasHomeManager).toBe(true);
        expect(typeof nixpkgsLocked.rev).toBe("string");
        expect(nixpkgsLocked.rev).not.toBe("");
        expect(typeof homeManagerLocked.rev).toBe("string");
        expect(homeManagerLocked.rev).not.toBe("");
    });

    it("does not reference development in target configs", async () => {
        const files = await readConfigurationFiles();
        const violations = findForbiddenReferences(files);
        expect(files).not.toHaveLength(0);
        expect(violations).toEqual([]);
    });

    it("imports desktop system and home modules", async () => {
        const path = repositoryPath("system/source/assets/hosts/desktop.nix");
        const contents = await readFile(path, "utf8");

        const missing = findMissingStrings({
            contents,
            expected: DESKTOP_HOST_IMPORTS,
        });

        expect(missing).toEqual([]);
    });

    it("imports server system and home modules", async () => {
        const path = repositoryPath("system/source/assets/hosts/server.nix");
        const contents = await readFile(path, "utf8");

        const missing = findMissingStrings({
            contents,
            expected: SERVER_HOST_IMPORTS,
        });

        expect(missing).toEqual([]);
    });

    it("installs the global setup-authentication command", async () => {
        const homePath = repositoryPath("system/source/assets/modules/home-common.nix");
        const packagePath = repositoryPath("system/source/assets/packages/setup-authentication.nix");
        const homeContents = await readFile(homePath, "utf8");
        const packageContents = await readFile(packagePath, "utf8");
        expect(homeContents).toContain("setup-authentication.nix");
        expect(packageContents).toContain("$out/bin/setup-authentication");
    });

    it("configures shared system settings", async () => {
        const path = repositoryPath("system/source/assets/modules/system-common.nix");
        const contents = await readFile(path, "utf8");

        const missing = findMissingStrings({
            contents,
            expected: COMMON_SYSTEM_EXPECTATIONS,
        });

        expect(missing).toEqual([]);
    });

    it("configures GitHub credentials in gitconfig", async () => {
        const path = repositoryPath("system/source/assets/dotfiles/common/.gitconfig");
        const contents = await readFile(path, "utf8");
        expect(contents).toContain('[credential "https://github.com"]');
        expect(contents).toContain("helper = !gh auth git-credential");
    });

    it("defines shared Vivaldi policies", async () => {
        const path = repositoryPath("system/source/assets/policies/common/vivaldi-policies.json");
        const text = await readFile(path, "utf8");
        const policies = parseJsonRecord(text);
        expect(policies.PasswordManagerEnabled).toBe(false);
        expect(policies.RestoreOnStartup).toBe(RESTORE_ON_STARTUP);
        expect(policies.VivaldiDefaultBookmarksEnabled).toBe(false);
        expect(policies.VivaldiVPNEnabled).toBe(false);
    });

    it("forces the desktop browser extensions", async () => {
        const path = repositoryPath("system/source/assets/policies/desktop/vivaldi-extensions.json");
        const text = await readFile(path, "utf8");
        const extensions = parseJsonRecord(text);
        const entries = stringsFrom(extensions.ExtensionInstallForcelist);
        const joined = entries.join("\n");
        expect(joined).toContain(VAULT_EXTENSION_ID);
        expect(joined).toContain(DARK_READER_EXTENSION_ID);
    });

    it("makes the authentication script executable", async () => {
        const scriptStats = await stat(AUTH_SCRIPT_PATH);
        const executeBits = scriptStats.mode & EXECUTE_MASK;
        const scriptFile = scriptStats.isFile();
        expect(scriptFile).toBe(true);
        expect(executeBits).toBeGreaterThan(0);
    });

    it.each(HARDWARE_TEMPLATES)("keeps hardware template %s", async (relativePath) => {
        const path = repositoryPath(relativePath);
        const contents = await readFile(path, "utf8");
        const trimmed = contents.trim();
        expect(trimmed).not.toBe("");
        expect(contents).toContain('fileSystems."/"');
    });
});
