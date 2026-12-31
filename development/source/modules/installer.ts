const CPU_COUNT = 4;
const DESKTOP_ISO_FILENAME = "nixos-graphical-26.11-x86_64-linux.iso";
const DESKTOP_ISO_URL = "https://channels.nixos.org/nixos-26.11/latest-nixos-graphical-x86_64-linux.iso";
const DISK_SIZE = "30G";
const MEMORY_MIB = 8192;
const NIX_FEATURES = ["--extra-experimental-features", "nix-command flakes"];
const OVMF_CODE_RELATIVE_PATH = "FV/OVMF_CODE.fd";
const OVMF_VARS_RELATIVE_PATH = "FV/OVMF_VARS.fd";
const PROFILES: Array<Profile> = ["desktop", "server"];
const PROFILE_SET = new Set<string>(PROFILES);
const QEMU_BINARY = "qemu-system-x86_64";
const QEMU_IMAGE_BINARY = "qemu-img";
const SERVER_ISO_FILENAME = "nixos-minimal-26.11-x86_64-linux.iso";
const SERVER_ISO_URL = "https://channels.nixos.org/nixos-26.11/latest-nixos-minimal-x86_64-linux.iso";
const VM_OVMF_ATTRIBUTE = "packages.x86_64-linux.vm-ovmf";
const VM_QEMU_ATTRIBUTE = "packages.x86_64-linux.vm-qemu";

/**
 * Builds arguments for creating the disposable VM disk.
 *
 * @param diskPath - Disk image path.
 *
 * @returns `qemu-img` command arguments.
 *
 * @example
 * const args = buildDiskCreateArguments("/tmp/disk.qcow2");
 */
function buildDiskCreateArguments(diskPath: string): Array<string> {
    return [QEMU_IMAGE_BINARY, "create", "-f", "qcow2", diskPath, DISK_SIZE];
}

/**
 * Builds Nix build arguments for a VM dependency package.
 *
 * @param options - Flake path and package attribute.
 *
 * @returns `nix build` command arguments.
 *
 * @example
 * const args = buildNixBuildArguments({ flakePath, packageAttribute });
 */
function buildNixBuildArguments(options: NixBuildOptions): Array<string> {
    const installable = `${options.flakePath}#${options.packageAttribute}`;

    return ["nix", ...NIX_FEATURES, "build", "--no-link", "--print-out-paths", installable];
}

/**
 * Builds Nix shell arguments to run a command from a VM dependency package.
 *
 * @param options - Flake path, package attribute, and command.
 *
 * @returns `nix shell` command arguments.
 *
 * @example
 * const args = buildNixShellArguments({ commandArguments, flakePath, packageAttribute });
 */
function buildNixShellArguments(options: NixShellOptions): Array<string> {
    const installable = `${options.flakePath}#${options.packageAttribute}`;

    return ["nix", ...NIX_FEATURES, "shell", installable, "-c", ...options.commandArguments];
}

/**
 * Builds QEMU arguments for the installer VM.
 *
 * @param options - VM paths and profile.
 *
 * @returns `qemu-system-x86_64` command arguments.
 *
 * @example
 * const args = buildQemuArguments(options);
 */
function buildQemuArguments(options: QemuOptions): Array<string> {
    const isoPath = options.isoPath;
    const live = isoPath !== null;
    const bootOrder = live ? "d" : "c";
    const noReboot = options.noReboot;

    const commandArguments = [
        QEMU_BINARY,
        "-name",
        `provision-installer-${options.profile}`,
        "-enable-kvm",
        "-machine",
        "q35",
        "-cpu",
        "host",
        "-smp",
        String(CPU_COUNT),
        "-m",
        String(MEMORY_MIB),
        "-drive",
        `if=pflash,format=raw,unit=0,readonly=on,file=${options.codePath}`,
        "-drive",
        `if=pflash,format=raw,unit=1,file=${options.variablesPath}`,
        "-drive",
        `file=${options.diskPath},if=virtio,format=qcow2`,
        "-boot",
        `order=${bootOrder},menu=on`,
        "-device",
        "virtio-net-pci,netdev=net0",
        "-netdev",
        "user,id=net0",
        "-device",
        "virtio-vga",
        "-display",
        "gtk",
    ];

    if (noReboot) {
        commandArguments.push("-no-reboot");
    }

    if (live) {
        commandArguments.push("-cdrom", isoPath);
    }

    return commandArguments;
}

/**
 * Returns the ISO for a profile.
 *
 * @param profile - Active profile.
 *
 * @returns ISO file name and download URL.
 *
 * @example
 * const iso = isoForProfile("desktop");
 */
function isoForProfile(profile: Profile): Iso {
    const desktop = profile === "desktop";

    if (desktop) {
        return {
            filename: DESKTOP_ISO_FILENAME,
            url: DESKTOP_ISO_URL,
        };
    }

    return {
        filename: SERVER_ISO_FILENAME,
        url: SERVER_ISO_URL,
    };
}

/**
 * Checks whether a value is a supported profile.
 *
 * @param value - Candidate profile name.
 *
 * @returns True when the value is a profile.
 *
 * @example
 * const valid = isProfile("desktop");
 */
function isProfile(value: string): value is Profile {
    return PROFILE_SET.has(value);
}

interface Iso {
    /** Cached ISO file name. */
    filename: string;
    /** ISO download URL. */
    url: string;
}

interface NixBuildOptions {
    /** Flake path. */
    flakePath: string;
    /** Flake package attribute. */
    packageAttribute: string;
}

interface NixShellOptions {
    /** Command and arguments to execute. */
    commandArguments: Array<string>;
    /** Flake path. */
    flakePath: string;
    /** Flake package attribute. */
    packageAttribute: string;
}

interface QemuOptions {
    /** OVMF code firmware path. */
    codePath: string;
    /** Disposable disk image path. */
    diskPath: string;
    /** Installer ISO path, or null to boot the installed disk. */
    isoPath: null | string;
    /** Whether guest reboots exit QEMU. */
    noReboot: boolean;
    /** Active profile. */
    profile: Profile;
    /** Writable OVMF variables path. */
    variablesPath: string;
}

type Profile = "desktop" | "server";

export {
    buildDiskCreateArguments,
    buildNixBuildArguments,
    buildNixShellArguments,
    buildQemuArguments,
    isoForProfile,
    isProfile,
    OVMF_CODE_RELATIVE_PATH,
    OVMF_VARS_RELATIVE_PATH,
    PROFILES,
    VM_OVMF_ATTRIBUTE,
    VM_QEMU_ATTRIBUTE,
};
export type { Iso, NixBuildOptions, NixShellOptions, Profile, QemuOptions };
