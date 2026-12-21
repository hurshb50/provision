const BASE_BUILDER_NAME = "provision-base-builder";
const BASE_DISK_SIZE_GIGABYTES = 40;
const BASE_INSTALLATION_TIMEOUT_MINUTES = 60;
const BASE_MEMORY_MEGABYTES = 4096;
const BASE_VIRTUAL_CPUS = 2;
const DESKTOP_IMAGE_URL = "https://releases.ubuntu.com/26.04/ubuntu-26.04-desktop-amd64.iso";

const TEST_USER_PASSWORD_HASH =
    "$6$provision$8iHpFCfiDUhROczBOtGhsS2dXuf9AzD7U.TgTChVzmR6RascGSYEHXmccp2cJI4y1L7qwIqV/VmUXTvm27w1W/";

const DEVELOPMENT_HOST_PACKAGES = [
    "acl",
    "ca-certificates",
    "cloud-image-utils",
    "curl",
    "genisoimage",
    "git",
    "libvirt-clients",
    "libvirt-daemon-system",
    "openssh-client",
    "qemu-system-modules-spice",
    "qemu-system-x86",
    "qemu-utils",
    "snapd",
    "virt-viewer",
    "virtinst",
];

/**
 * Builds the Ubuntu autoinstall cloud-config configuration.
 *
 * @param options - Authorized SSH key.
 *
 * @returns Cloud-config YAML.
 *
 * @example
 * const configuration = buildAutoinstallConfiguration({ authorizedKey: "ssh-ed25519 AAAA" });
 */
function buildAutoinstallConfiguration(options: AutoinstallOptions): string {
    const authorizedKey = options.authorizedKey.trim();

    return `#cloud-config
autoinstall:
  version: 1
  identity:
    hostname: provision-base
    password: "${TEST_USER_PASSWORD_HASH}"
    username: tester
  ssh:
    allow-pw: false
    authorized-keys:
      - "${authorizedKey}"
    install-server: true
  storage:
    layout:
      name: direct
  late-commands:
    - curtin in-target --target=/target -- sh -c "printf '%s\\n' 'tester ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/tester && chmod 440 /etc/sudoers.d/tester"
    - curtin in-target --target=/target -- sh -c "printf '[daemon]\\nAutomaticLoginEnable=True\\nAutomaticLogin=tester\\n' > /etc/gdm3/custom.conf"
    - curtin in-target --target=/target -- mkdir -p /home/tester/.config/gnome-initial-setup
    - curtin in-target --target=/target -- touch /home/tester/.config/gnome-initial-setup-done /home/tester/.config/gnome-initial-setup/upgrade-26.04-done
    - curtin in-target --target=/target -- chown -R tester:tester /home/tester/.config
  shutdown: poweroff
`;
}

/**
 * Builds `virt-install` arguments for the desktop base VM.
 *
 * @param options - Image, seed, and destination paths.
 *
 * @returns `virt-install` command arguments.
 *
 * @example
 * const commandArguments = buildBaseVirtualMachineArguments({
 *     baseImagePath: "/tmp/base.qcow2",
 *     imagePath: "/tmp/ubuntu.iso",
 *     seedPath: "/tmp/seed.iso",
 * });
 */
function buildBaseVirtualMachineArguments(options: BaseVirtualMachineOptions): Array<string> {
    const diskOption = `path=${options.baseImagePath},size=${BASE_DISK_SIZE_GIGABYTES},format=qcow2,bus=virtio`;
    const locationOption = `${options.imagePath},kernel=/casper/vmlinuz,initrd=/casper/initrd`;
    const seedOption = `path=${options.seedPath},device=cdrom,readonly=on`;

    return [
        "virt-install",
        "--connect",
        "qemu:///system",
        "--name",
        BASE_BUILDER_NAME,
        "--memory",
        String(BASE_MEMORY_MEGABYTES),
        "--vcpus",
        String(BASE_VIRTUAL_CPUS),
        "--osinfo",
        "detect=on,name=linux2024",
        "--disk",
        diskOption,
        "--location",
        locationOption,
        "--extra-args",
        "autoinstall",
        "--disk",
        seedOption,
        "--graphics",
        "spice",
        "--noautoconsole",
        "--wait",
        String(BASE_INSTALLATION_TIMEOUT_MINUTES),
    ];
}

interface AutoinstallOptions {
    /** SSH public key authorized for the test user. */
    authorizedKey: string;
}

interface BaseVirtualMachineOptions {
    /** Destination path for the base VM image. */
    baseImagePath: string;
    /** Path to the Ubuntu Desktop installation image. */
    imagePath: string;
    /** Path to the cloud-init seed image. */
    seedPath: string;
}

export {
    BASE_BUILDER_NAME,
    buildAutoinstallConfiguration,
    buildBaseVirtualMachineArguments,
    DESKTOP_IMAGE_URL,
    DEVELOPMENT_HOST_PACKAGES,
};
