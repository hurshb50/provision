import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { runCommand } from "./command.ts";
import { pathExists } from "./files.ts";

const APT_FORMAT = ["$", "{binary:Package} $", "{db:Status-Status}\\n"].join("");
const APT_INSTALLED_STATE = "installed";
const COLON_SEPARATOR = ":";
const EMPTY_TEXT = "";
const HOME_DIRECTORY = "~";
const HOME_PREFIX = "~/";
const NONINTERACTIVE_ENVIRONMENT = "noninteractive";
const SNAP_LIST_ARGUMENTS = ["snap", "list"];
const WHITESPACE_PATTERN = /\s+/u;

const CLEANUP_ENTRIES: Array<CleanupEntry> = [
    aptPackage("google-chrome-stable"),
    aptPackage("google-chrome-beta"),
    aptPackage("google-chrome-unstable"),
    aptPackage("zoxide"),
    aptPackage("gh"),
    aptPackage("fzf"),
    aptPackage("xclip"),
    aptPackage("wl-clipboard"),
    aptPackage("firefox"),
    aptPackage("thunderbird"),
    aptPackage("yelp"),
    aptPackage("gnome-calculator"),
    aptPackage("gnome-clocks"),
    aptPackage("orca"),
    aptPackage("deja-dup"),
    aptPackage("file-roller"),
    aptPackage("gnome-calendar"),
    aptPackage("gnome-snapshot"),
    aptPackage("rhythmbox"),
    aptPackage("shotwell"),
    aptPackage("showtime"),
    aptPackage("remmina"),
    aptPackage("simple-scan"),
    aptPackage("transmission-gtk"),
    aptPackage("libreoffice-base-core"),
    aptPackage("libreoffice-calc"),
    aptPackage("libreoffice-common"),
    aptPackage("libreoffice-core"),
    aptPackage("libreoffice-draw"),
    aptPackage("libreoffice-gnome"),
    aptPackage("libreoffice-gtk3"),
    aptPackage("libreoffice-impress"),
    aptPackage("libreoffice-math"),
    aptPackage("libreoffice-style-colibre"),
    aptPackage("libreoffice-style-elementary"),
    aptPackage("libreoffice-style-yaru"),
    aptPackage("libreoffice-uiconfig-calc"),
    aptPackage("libreoffice-uiconfig-common"),
    aptPackage("libreoffice-uiconfig-draw"),
    aptPackage("libreoffice-uiconfig-impress"),
    aptPackage("libreoffice-uiconfig-math"),
    aptPackage("libreoffice-uiconfig-writer"),
    aptPackage("libreoffice-writer"),
    aptPackage("python3-uno"),
    aptPackage("uno-libs-private"),
    aptPackage("ure"),
    aptPackage("ibus"),
    aptPackage("ibus-data"),
    aptPackage("ibus-gtk"),
    aptPackage("ibus-gtk3"),
    aptPackage("ibus-gtk4"),
    aptPackage("ibus-table"),
    aptPackage("ibus-table-cangjie3"),
    aptPackage("ibus-table-cangjie5"),
    aptPackage("ibus-table-cangjie-big"),
    aptPackage("im-config"),
    aptPackage("libchewing3"),
    aptPackage("libchewing3-data"),
    aptPackage("libm17n-0"),
    aptPackage("libmarisa1"),
    aptPackage("libopencc1.1"),
    aptPackage("libopencc-data"),
    aptPackage("libotf1"),
    aptPackage("libpinyin15"),
    aptPackage("libpinyin-data"),
    aptPackage("m17n-db"),
    aptPackage("python3-ibus-1.0"),
    aptPackage("language-pack-en"),
    aptPackage("language-pack-en-base"),
    aptPackage("language-pack-gnome-en"),
    aptPackage("language-pack-gnome-en-base"),
    snapPackage("firefox"),
    snapPackage("thunderbird"),
    systemPath("/usr/share/keyrings/google-chrome.gpg"),
    systemPath("/etc/apt/sources.list.d/google-chrome.list"),
    systemPath("/etc/apt/sources.list.d/google-chrome.sources"),
    systemPath("/etc/apt/trusted.gpg.d/google-chrome.gpg"),
    systemPath("/etc/opt/chrome"),
    systemPath("/opt/google/chrome"),
    systemPath("/usr/share/keyrings/github-cli.gpg"),
    systemPath("/etc/apt/sources.list.d/github-cli.list"),
    systemPath("/usr/share/keyrings/docker.gpg"),
    systemPath("/etc/apt/sources.list.d/docker.list"),
    systemPath("/etc/apt/sources.list.d/brave-browser-release.sources"),
    systemPath("/etc/apt/sources.list.d/brave-browser-release.list"),
    userPath("~/bin/oh-my-posh"),
    userPath("~/.local/bin/oh-my-posh"),
    userPath("~/.local/bin/zoxide"),
    userPath("~/.local/share/man/man1/zoxide.1"),
    userPath("~/.local/share/man/man1/zoxide-add.1"),
    userPath("~/.local/share/man/man1/zoxide-import.1"),
    userPath("~/.local/share/man/man1/zoxide-init.1"),
    userPath("~/.local/share/man/man1/zoxide-query.1"),
    userPath("~/.local/share/man/man1/zoxide-remove.1"),
    userPath("~/.local/zed.app"),
    userPath("~/.local/bin/zed"),
    userPath("~/.local/share/applications/dev.zed.Zed.desktop", {
        skipIfContains: "mise/installs",
    }),
    userPath("~/.local/share/blesh", {
        skipIfPathExists: "~/.local/share/blesh/.git",
    }),
    userPath("~/.config/google-chrome"),
    userPath("~/.cache/google-chrome"),
    userPath("~/.config/google-chrome-beta"),
    userPath("~/.cache/google-chrome-beta"),
    userPath("~/.config/google-chrome-unstable"),
    userPath("~/.cache/google-chrome-unstable"),
    userPath("~/.config/vite-plus"),
    userPath("~/.local/share/vite-plus"),
    userPath("~/.cache/vite-plus"),
    userPath("~/.npm"),
    userPath("~/.cache/node"),
    userPath("~/.cache/npm"),
    userPath("~/.cache/pnpm"),
    userPath("~/.local/share/pnpm"),
    userPath("~/.pnpm-store"),
    userPath("~/.config/git/work.gitconfig"),
    userPath("~/.config/git/personal.gitconfig"),
    userPath("~/snap/firefox"),
    userPath("~/.mozilla/firefox"),
    userPath("~/.cache/mozilla/firefox"),
    userPath("~/snap/thunderbird"),
    userPath("~/.thunderbird"),
    userPath("~/.cache/thunderbird"),
    userPath("~/.config/libreoffice"),
    userPath("~/.local/share/rhythmbox"),
    userPath("~/.cache/rhythmbox"),
    userPath("~/.local/share/shotwell"),
    userPath("~/.config/shotwell"),
    userPath("~/.config/remmina"),
    userPath("~/.local/share/remmina"),
    userPath("~/.config/transmission"),
    userPath("~/.config/deja-dup"),
    userPath("~/.cache/deja-dup"),
    userPath("~/.config/simple-scan"),
    userPath("~/.config/ibus"),
    userPath("~/.cache/ibus"),
];

/**
 * Applies a cleanup plan.
 *
 * @param plan - Cleanup plan to apply.
 *
 * @throws {Error} When a removal fails.
 *
 * @example
 * await applyCleanupPlan(plan);
 */
async function applyCleanupPlan(plan: CleanupPlan): Promise<void> {
    const hasAptPackages = plan.aptPackages.length > 0;

    if (hasAptPackages) {
        await purgeAptPackages(plan.aptPackages);
    }

    await removeSnaps(plan.snaps);
    await removePaths(plan.paths);
}

/**
 * Builds an APT package cleanup entry.
 *
 * @param name - Package name.
 *
 * @returns APT cleanup entry.
 *
 * @example
 * const entry = aptPackage("firefox");
 */
function aptPackage(name: string): AptCleanup {
    return {
        kind: "apt-package",
        name,
    };
}

/**
 * Builds the cleanup plan for the current machine.
 *
 * @param options - Cleanup options.
 *
 * @returns Packages, snaps, and paths to remove.
 *
 * @example
 * const plan = await buildCleanupPlan({ homeDirectory: "/home/me" });
 */
async function buildCleanupPlan(options: CleanupOptions): Promise<CleanupPlan> {
    const packageCheck = installedAptPackages();
    const snapCheck = installedSnapPackages();
    const [installedPackages, installedSnaps] = await Promise.all([packageCheck, snapCheck]);
    const aptEntries = CLEANUP_ENTRIES.filter((entry): entry is AptCleanup => isAptCleanup(entry));
    const aptNames = aptEntries.map((entry) => entry.name);
    const aptPackages = aptNames.filter((name) => installedPackages.has(name));
    const snapEntries = CLEANUP_ENTRIES.filter((entry): entry is SnapCleanup => isSnapCleanup(entry));
    const snapNames = snapEntries.map((entry) => entry.name);
    const snaps = snapNames.filter((name) => installedSnaps.has(name));
    const pathEntries = CLEANUP_ENTRIES.filter((entry): entry is PathCleanup => isPathCleanup(entry));
    const pathChecks = pathEntries.map(async (entry) => checkPathEntry(entry, options.homeDirectory));
    const pathResults = await Promise.all(pathChecks);
    const paths = pathResults.filter((item): item is CleanupPath => isCleanupPath(item));

    return {
        aptPackages,
        paths,
        snaps,
    };
}

/**
 * Checks whether a path entry should be removed.
 *
 * @param entry - Path cleanup entry.
 * @param homeDirectory - User home directory.
 *
 * @returns Resolved path cleanup item, or null when skipped.
 *
 * @example
 * const item = await checkPathEntry(entry, "/home/me");
 */
async function checkPathEntry(entry: PathCleanup, homeDirectory: string): Promise<CleanupPath | null> {
    const path = expandHomePath(entry.path, homeDirectory);
    const exists = await pathExists(path);
    const missing = !exists;

    if (missing) {
        return null;
    }

    const skipPath = entry.skipIfPathExists;
    const hasSkipPath = skipPath !== undefined;
    let skippedByPath = false;

    if (hasSkipPath) {
        skippedByPath = await skippedPathExists(skipPath, homeDirectory);
    }

    if (skippedByPath) {
        return null;
    }

    const skipText = entry.skipIfContains;
    const hasSkipText = skipText !== undefined;
    let skippedByText = false;

    if (hasSkipText) {
        skippedByText = await pathFileContains(path, skipText);
    }

    if (skippedByText) {
        return null;
    }

    return {
        elevated: entry.elevated,
        label: entry.path,
        path,
    };
}

/**
 * Lists cleanup item labels from a plan.
 *
 * @param plan - Cleanup plan.
 *
 * @returns Item labels in removal order.
 *
 * @example
 * const items = cleanupPlanItems(plan);
 */
function cleanupPlanItems(plan: CleanupPlan): Array<string> {
    const pathLabels = plan.paths.map((item) => item.label);

    return [...plan.aptPackages, ...plan.snaps, ...pathLabels];
}

/**
 * Ensures a command succeeded.
 *
 * @param result - Command result.
 * @param fallback - Fallback error message.
 *
 * @throws {Error} When the command failed.
 *
 * @example
 * ensureSuccess(result, "Command failed.");
 */
function ensureSuccess(result: CleanupCommandResult, fallback: string): void {
    const succeeded = result.exitCode === 0;

    if (succeeded) {
        return;
    }

    const message = result.stderr.trim();
    const hasMessage = message !== EMPTY_TEXT;
    const detail = hasMessage ? message : fallback;

    throw new Error(detail);
}

/**
 * Expands a leading home shortcut.
 *
 * @param path - Path with an optional `~` prefix.
 * @param homeDirectory - User home directory.
 *
 * @returns Expanded path.
 *
 * @example
 * const path = expandHomePath("~/.config", "/home/me");
 */
function expandHomePath(path: string, homeDirectory: string): string {
    const isHome = path === HOME_DIRECTORY;

    if (isHome) {
        return homeDirectory;
    }

    const isHomePath = path.startsWith(HOME_PREFIX);

    if (isHomePath) {
        const relative = path.slice(HOME_PREFIX.length);
        const expanded = join(homeDirectory, relative);

        return expanded;
    }

    return path;
}

/**
 * Lists installed APT package names.
 *
 * @returns Installed package names.
 *
 * @example
 * const packages = await installedAptPackages();
 */
async function installedAptPackages(): Promise<Set<string>> {
    const commandArguments = ["dpkg-query", "-W", "-f", APT_FORMAT];
    const result = await runCommand({ commandArguments });
    const failed = result.exitCode !== 0;

    if (failed) {
        return new Set<string>();
    }

    const lines = result.stdout.split("\n");
    const parsed = lines.map((line) => parseAptLine(line));
    const names = parsed.filter((value): value is string => isDefinedString(value));

    return new Set(names);
}

/**
 * Lists installed snap names.
 *
 * @returns Installed snap names.
 *
 * @example
 * const snaps = await installedSnapPackages();
 */
async function installedSnapPackages(): Promise<Set<string>> {
    const result = await runCommand({ commandArguments: SNAP_LIST_ARGUMENTS });
    const failed = result.exitCode !== 0;

    if (failed) {
        return new Set<string>();
    }

    const lines = result.stdout.split("\n");
    const entries = lines.slice(1);
    const parsed = entries.map((line) => parseSnapLine(line));
    const names = parsed.filter((value): value is string => isDefinedString(value));

    return new Set(names);
}

/**
 * Checks whether an entry is an APT package.
 *
 * @param entry - Cleanup entry.
 *
 * @returns Whether the entry is an APT package.
 *
 * @example
 * const apt = isAptCleanup(entry);
 */
function isAptCleanup(entry: CleanupEntry): entry is AptCleanup {
    const apt = entry.kind === "apt-package";

    return apt;
}

/**
 * Checks whether a path item is resolved.
 *
 * @param item - Path cleanup item or null.
 *
 * @returns Whether the item exists.
 *
 * @example
 * const resolved = isCleanupPath(item);
 */
function isCleanupPath(item: CleanupPath | null): item is CleanupPath {
    const resolved = item !== null;

    return resolved;
}

/**
 * Checks whether a parsed value is a string.
 *
 * @param value - Parsed value.
 *
 * @returns Whether the value is a string.
 *
 * @example
 * const defined = isDefinedString(value);
 */
function isDefinedString(value: null | string): value is string {
    const defined = value !== null;

    return defined;
}

/**
 * Checks whether an entry is a path.
 *
 * @param entry - Cleanup entry.
 *
 * @returns Whether the entry is a path.
 *
 * @example
 * const path = isPathCleanup(entry);
 */
function isPathCleanup(entry: CleanupEntry): entry is PathCleanup {
    const path = entry.kind === "path";

    return path;
}

/**
 * Checks whether an entry is a snap package.
 *
 * @param entry - Cleanup entry.
 *
 * @returns Whether the entry is a snap package.
 *
 * @example
 * const snap = isSnapCleanup(entry);
 */
function isSnapCleanup(entry: CleanupEntry): entry is SnapCleanup {
    const snap = entry.kind === "snap-package";

    return snap;
}

/**
 * Parses an APT package query line.
 *
 * @param line - Query output line.
 *
 * @returns Installed package name, or null.
 *
 * @example
 * const name = parseAptLine("firefox installed");
 */
function parseAptLine(line: string): null | string {
    const trimmed = line.trim();
    const blank = trimmed === EMPTY_TEXT;

    if (blank) {
        return null;
    }

    const fields = trimmed.split(WHITESPACE_PATTERN);
    const [fullName, state] = fields;
    const missingName = fullName === undefined;

    if (missingName) {
        return null;
    }

    const installed = state === APT_INSTALLED_STATE;
    const missingInstalledState = !installed;

    if (missingInstalledState) {
        return null;
    }

    const [name] = fullName.split(COLON_SEPARATOR);
    const missingBaseName = name === undefined;

    if (missingBaseName) {
        return null;
    }

    return name;
}

/**
 * Parses a snap list line.
 *
 * @param line - Snap list output line.
 *
 * @returns Snap name, or null.
 *
 * @example
 * const name = parseSnapLine("firefox 1 1 latest/stable mozilla -");
 */
function parseSnapLine(line: string): null | string {
    const trimmed = line.trim();
    const blank = trimmed === EMPTY_TEXT;

    if (blank) {
        return null;
    }

    const fields = trimmed.split(WHITESPACE_PATTERN);
    const [name] = fields;
    const missingName = name === undefined;

    if (missingName) {
        return null;
    }

    return name;
}

/**
 * Checks whether a file contains text.
 *
 * @param path - File path.
 * @param text - Text to find.
 *
 * @returns Whether the file contains the text.
 *
 * @example
 * const contains = await pathFileContains("/tmp/file", "text");
 */
async function pathFileContains(path: string, text: string): Promise<boolean> {
    const contents = await readFile(path, "utf8").catch(() => EMPTY_TEXT);
    const contained = contents.includes(text);

    return contained;
}

/**
 * Purges installed APT packages.
 *
 * @param packages - Package names.
 *
 * @throws {Error} When package removal fails.
 *
 * @example
 * await purgeAptPackages(["firefox"]);
 */
async function purgeAptPackages(packages: Array<string>): Promise<void> {
    const environment = {
        ...process.env,
        DEBIAN_FRONTEND: NONINTERACTIVE_ENVIRONMENT,
    };

    const commandArguments = ["sudo", "apt-get", "purge", "-y", ...packages];

    const result = await runCommand({
        commandArguments,
        environment,
    });

    ensureSuccess(result, "Could not purge packages.");
}

/**
 * Removes a user or system path.
 *
 * @param item - Resolved path cleanup item.
 *
 * @throws {Error} When system path removal fails.
 *
 * @example
 * await removePath(item);
 */
async function removePath(item: CleanupPath): Promise<void> {
    const elevated = item.elevated;

    if (elevated) {
        const commandArguments = ["sudo", "rm", "-rf", "--", item.path];
        const result = await runCommand({ commandArguments });
        ensureSuccess(result, `Could not remove \`${item.path}\`.`);

        return;
    }

    await rm(item.path, {
        force: true,
        recursive: true,
    });
}

/**
 * Removes path items sequentially.
 *
 * @param paths - Path cleanup items.
 *
 * @throws {Error} When path removal fails.
 *
 * @example
 * await removePaths(paths);
 */
async function removePaths(paths: Array<CleanupPath>): Promise<void> {
    const [item, ...remaining] = paths;
    const exhausted = item === undefined;

    if (exhausted) {
        return;
    }

    await removePath(item);
    await removePaths(remaining);
}

/**
 * Removes a snap and its data.
 *
 * @param name - Snap name.
 *
 * @throws {Error} When snap removal fails.
 *
 * @example
 * await removeSnap("firefox");
 */
async function removeSnap(name: string): Promise<void> {
    const commandArguments = ["sudo", "snap", "remove", "--purge", name];
    const result = await runCommand({ commandArguments });
    ensureSuccess(result, `Could not remove snap \`${name}\`.`);
}

/**
 * Removes snaps sequentially.
 *
 * @param snaps - Snap names.
 *
 * @throws {Error} When snap removal fails.
 *
 * @example
 * await removeSnaps(["firefox"]);
 */
async function removeSnaps(snaps: Array<string>): Promise<void> {
    const [name, ...remaining] = snaps;
    const exhausted = name === undefined;

    if (exhausted) {
        return;
    }

    await removeSnap(name);
    await removeSnaps(remaining);
}

/**
 * Checks whether a skip path exists.
 *
 * @param skipPath - Path that suppresses cleanup.
 * @param homeDirectory - User home directory.
 *
 * @returns Whether the skip path exists.
 *
 * @example
 * const exists = await skippedPathExists("~/.git", "/home/me");
 */
async function skippedPathExists(skipPath: string, homeDirectory: string): Promise<boolean> {
    const resolved = expandHomePath(skipPath, homeDirectory);
    const exists = await pathExists(resolved);

    return exists;
}

/**
 * Builds a snap cleanup entry.
 *
 * @param name - Snap name.
 *
 * @returns Snap cleanup entry.
 *
 * @example
 * const entry = snapPackage("firefox");
 */
function snapPackage(name: string): SnapCleanup {
    return {
        kind: "snap-package",
        name,
    };
}

/**
 * Builds a system path cleanup entry.
 *
 * @param path - System path.
 *
 * @returns System path cleanup entry.
 *
 * @example
 * const entry = systemPath("/etc/example");
 */
function systemPath(path: string): PathCleanup {
    return {
        elevated: true,
        kind: "path",
        path,
    };
}

/**
 * Builds a user path cleanup entry.
 *
 * @param path - User path.
 * @param options - Optional skip conditions.
 *
 * @returns User path cleanup entry.
 *
 * @example
 * const entry = userPath("~/.cache/example");
 */
function userPath(path: string, options?: PathCleanupOptions): PathCleanup {
    const entry: PathCleanup = {
        elevated: false,
        kind: "path",
        path,
    };

    const skipIfContains = options?.skipIfContains;
    const hasSkipIfContains = skipIfContains !== undefined;

    if (hasSkipIfContains) {
        entry.skipIfContains = skipIfContains;
    }

    const skipIfPathExists = options?.skipIfPathExists;
    const hasSkipIfPathExists = skipIfPathExists !== undefined;

    if (hasSkipIfPathExists) {
        entry.skipIfPathExists = skipIfPathExists;
    }

    return entry;
}

interface AptCleanup {
    /** Entry kind. */
    kind: "apt-package";
    /** Package name. */
    name: string;
}

interface CleanupCommandResult {
    /** Process exit code. */
    exitCode: number;
    /** Standard error output. */
    stderr: string;
}

interface CleanupOptions {
    /** User home directory. */
    homeDirectory: string;
}

interface CleanupPath {
    /** Whether removal requires elevated privileges. */
    elevated: boolean;
    /** Label shown in reports. */
    label: string;
    /** Expanded path. */
    path: string;
}

interface CleanupPlan {
    /** APT packages to remove. */
    aptPackages: Array<string>;
    /** Paths to remove. */
    paths: Array<CleanupPath>;
    /** Snaps to remove. */
    snaps: Array<string>;
}

interface PathCleanup {
    /** Whether removal requires elevated privileges. */
    elevated: boolean;
    /** Entry kind. */
    kind: "path";
    /** Path to remove. */
    path: string;
    /** Skip when the file contains this text. */
    skipIfContains?: string;
    /** Skip when this path exists. */
    skipIfPathExists?: string;
}

interface PathCleanupOptions {
    /** Skip when the file contains this text. */
    skipIfContains?: string;
    /** Skip when this path exists. */
    skipIfPathExists?: string;
}

interface SnapCleanup {
    /** Entry kind. */
    kind: "snap-package";
    /** Snap name. */
    name: string;
}

type CleanupEntry = AptCleanup | PathCleanup | SnapCleanup;

export { applyCleanupPlan, buildCleanupPlan, CLEANUP_ENTRIES, type CleanupPlan, cleanupPlanItems };
