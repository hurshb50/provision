const PROFILES = ["desktop", "server"];
const DESKTOP_PROFILES = new Set(["desktop"]);
const ADDRESS_PATTERN = /ipv4\s+(\d{1,3}(?:\.\d{1,3}){3})\//u;

const DESKTOP_INSTRUCTIONS = [
    "Sign in to 1Password.",
    "Enable system authentication in Settings -> Security.",
    "In 1Password, enable command-line interface integration and SSH agent.",
];

const SERVER_INSTRUCTIONS = ["Sign in to 1Password CLI: `eval $(op account add --signin)`, then `op vault list`."];

const DESKTOP_AUTHENTICATION_CHECK =
    "Run and confirm authentication: `cd ~/.dotfiles && mise run setup-authentication` creates `provision-personal` and lists agent keys; `gh auth status` passes.";

const DESKTOP_CHECKLIST = [
    "GNOME settings persisted after reboot: dark theme, accent color, dock, and keyboard options.",
    "Wallpaper appears in both light and dark modes.",
    "Fonts render correctly: Comic Code and Nerd Font symbols.",
    "Shell opens with expected prompt, completion, and aliases.",
    "Profile is saved: `cat ~/.config/mise/miserc.local.toml` shows desktop.",
    "Zed launches with expected settings and keymap.",
    "Brave launches with expected policies and extensions.",
];

const SERVER_AUTH_CHECK =
    "GitHub auth works: `cd ~/.dotfiles && mise run setup-authentication`, then `gh auth status`.";

const SERVER_CHECKLIST = [
    "Shell opens with expected prompt, completion, and aliases after reboot.",
    "Profile is saved: `cat ~/.config/mise/miserc.local.toml` shows server.",
];

const SERVER_SECURE_SHELL_ITEM =
    'Secure Shell works with local keys: `mkdir -p ~/.ssh && ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519 && cat ~/.ssh/id_ed25519.pub >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && ssh -o StrictHostKeyChecking=no localhost echo ok`.';

const DOCTOR_CHECK =
    "Doctor passes: `cd ~/.dotfiles && mise run doctor` reports no failures and one expected Docker group warning before reboot.";

const REBOOT_CHECK =
    "Reboot works: reboot the virtual machine, then confirm `cd ~/.dotfiles && mise run doctor` reports all checks passed.";

/**
 * Builds a libvirt domain configuration for a disposable overlay.
 *
 * @param options - Domain name and overlay path.
 *
 * @returns Libvirt domain XML.
 *
 * @example
 * const configuration = buildDesktopDomainConfiguration({ name: "provision-end-to-end", overlayPath: "/tmp/overlay.qcow2" });
 */
function buildDesktopDomainConfiguration(options: DesktopDomainOptions): string {
    const name = escapeXml(options.name);
    const overlayPath = escapeXml(options.overlayPath);

    return `<domain type="kvm">
  <name>${name}</name>
  <memory unit="GiB">4</memory>
  <vcpu>2</vcpu>
  <os>
    <type arch="x86_64">hvm</type>
    <boot dev="hd"/>
  </os>
  <features>
    <acpi/>
    <apic/>
  </features>
  <cpu mode="host-passthrough" check="none"/>
  <clock offset="utc"/>
  <on_poweroff>destroy</on_poweroff>
  <on_reboot>restart</on_reboot>
  <on_crash>destroy</on_crash>
  <devices>
    <disk type="file" device="disk">
      <driver name="qemu" type="qcow2"/>
      <source file="${overlayPath}"/>
      <target dev="vda" bus="virtio"/>
    </disk>
    <interface type="network">
      <source network="default"/>
      <model type="virtio"/>
    </interface>
    <serial type="pty">
      <target port="0"/>
    </serial>
    <console type="pty">
      <target type="serial" port="0"/>
    </console>
    <graphics type="spice" autoport="yes">
      <listen type="address" address="127.0.0.1"/>
    </graphics>
    <video>
      <model type="qxl"/>
    </video>
  </devices>
</domain>`;
}

/**
 * Lists manual checklist items for a profile.
 *
 * @param profile - Active profile.
 *
 * @returns Profile-specific checklist items.
 *
 * @example
 * const items = checklistFor("desktop");
 */
function checklistFor(profile: string): Array<string> {
    const isDesktop = DESKTOP_PROFILES.has(profile);
    const rerunItem = `Bootstrap rerun is idempotent: \`bash /tmp/provision-bootstrap.sh ${profile}\` reports converged state.`;

    if (isDesktop) {
        return [DESKTOP_AUTHENTICATION_CHECK, DOCTOR_CHECK, rerunItem, REBOOT_CHECK, ...DESKTOP_CHECKLIST];
    }

    return [SERVER_AUTH_CHECK, DOCTOR_CHECK, rerunItem, REBOOT_CHECK, ...SERVER_CHECKLIST, SERVER_SECURE_SHELL_ITEM];
}

/**
 * Escapes XML text.
 *
 * @param value - Text to escape.
 *
 * @returns Escaped text.
 *
 * @example
 * const escaped = escapeXml("a&b");
 */
function escapeXml(value: string): string {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

/**
 * Lists manual setup instructions for a profile.
 *
 * @param profile - Active profile.
 * @param bootstrapCommand - Bootstrap command shown for manual setup.
 *
 * @returns Profile-specific setup instructions.
 *
 * @example
 * const instructions = instructionsFor("desktop", "bash /tmp/provision-bootstrap.sh desktop");
 */
function instructionsFor(profile: string, bootstrapCommand: string): Array<string> {
    const isDesktop = DESKTOP_PROFILES.has(profile);
    const instructions = isDesktop ? DESKTOP_INSTRUCTIONS : SERVER_INSTRUCTIONS;
    const bootstrapInstruction = `Run bootstrap in the virtual machine: \`${bootstrapCommand}\`.`;

    return [bootstrapInstruction, ...instructions];
}

/**
 * Checks whether a profile is a desktop profile.
 *
 * @param profile - Active profile.
 *
 * @returns Whether the profile is a desktop profile.
 *
 * @example
 * const desktop = isDesktopProfile("desktop");
 */
function isDesktopProfile(profile: string): boolean {
    return DESKTOP_PROFILES.has(profile);
}

/**
 * Parses an IPv4 address from libvirt `domifaddr` output.
 *
 * @param output - Command output.
 *
 * @returns IPv4 address, or null when absent.
 *
 * @example
 * const address = parseVirtualMachineAddress(" vnet0 52:54:00:00:00:01 ipv4 192.168.122.10/24");
 */
function parseVirtualMachineAddress(output: string): null | string {
    const match = ADDRESS_PATTERN.exec(output);
    const address = match?.[1] ?? null;

    return address;
}

interface DesktopDomainOptions {
    /** Domain name. */
    name: string;
    /** Overlay disk path. */
    overlayPath: string;
}

export {
    buildDesktopDomainConfiguration,
    checklistFor,
    instructionsFor,
    isDesktopProfile,
    parseVirtualMachineAddress,
    PROFILES,
};
