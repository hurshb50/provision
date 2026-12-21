import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import {
    buildDesktopDomainConfiguration,
    checklistFor,
    instructionsFor,
    isDesktopProfile,
    parseVirtualMachineAddress,
    PROFILES,
} from "../../modules/end-to-end.ts";

describe("end-to-end helpers", () => {
    it("recognizes desktop profiles", () => {
        const desktop = isDesktopProfile("desktop");
        const server = isDesktopProfile("server");
        expect(desktop).toBe(true);
        expect(server).toBe(false);
    });

    it("defines exactly two profiles", () => {
        expect(PROFILES).toEqual(["desktop", "server"]);
    });

    it("builds desktop checklist items", () => {
        const items = checklistFor("desktop");
        const combined = items.join("\n");
        expect(items).toContain("Fonts render correctly: Comic Code and Nerd Font symbols.");
        expect(items[0]).toContain("setup-authentication");
        expect(combined).toContain("Doctor passes");
        expect(combined).toContain("Docker group warning");
        expect(combined).toContain("Bootstrap rerun is idempotent");
        expect(combined).toContain("bash /tmp/provision-bootstrap.sh desktop");
        expect(combined).toContain("Reboot works");
        expect(combined).toContain("all checks passed");
        expect(combined).toContain("GNOME settings");
        expect(combined).toContain("Wallpaper");
        expect(combined).toContain("Zed");
        expect(combined).toContain("Brave");
        expect(combined).toContain("Profile is saved");
        expect(combined).toContain("provision-personal");
        expect(combined).not.toContain("Secure Shell");
        expect(combined).not.toContain("localhost echo ok");
        expect(combined).not.toContain("signed in");
        expect(combined).not.toContain("Jira");
        expect(combined).not.toContain("ssh -T git@github.com");
        const authIndex = items.findIndex((item) => item.includes("setup-authentication"));
        const doctorIndex = items.findIndex((item) => item.includes("Doctor passes"));
        const rerunIndex = items.findIndex((item) => item.includes("Bootstrap rerun"));
        const rebootIndex = items.findIndex((item) => item.includes("Reboot works"));
        const gnomeIndex = items.findIndex((item) => item.includes("GNOME settings"));
        expect(authIndex).toBeLessThan(doctorIndex);
        expect(doctorIndex).toBeLessThan(rerunIndex);
        expect(rerunIndex).toBeLessThan(rebootIndex);
        expect(rebootIndex).toBeLessThan(gnomeIndex);
    });

    it("builds server checklist items", () => {
        const items = checklistFor("server");
        const combined = items.join("\n");
        expect(combined).toContain("Doctor passes");
        expect(combined).toContain("Bootstrap rerun is idempotent");
        expect(combined).toContain("bash /tmp/provision-bootstrap.sh server");
        expect(combined).toContain("Reboot works");
        expect(combined).toContain("Shell");
        expect(combined).toContain("GitHub");
        expect(combined).toContain("Profile is saved");
        expect(combined).toContain("setup-authentication");
        expect(combined).toContain("local keys");
        expect(combined).toContain("ssh-keygen");
        expect(combined).toContain("localhost echo ok");
        expect(combined).not.toContain("signed in");
        expect(combined).not.toContain("Jira");
        expect(combined).not.toContain("ssh -T git@github.com");
        const authIndex = items.findIndex((item) => item.includes("GitHub auth works"));
        const doctorIndex = items.findIndex((item) => item.includes("Doctor passes"));
        const rerunIndex = items.findIndex((item) => item.includes("Bootstrap rerun"));
        const rebootIndex = items.findIndex((item) => item.includes("Reboot works"));
        const shellIndex = items.findIndex((item) => item.includes("Shell opens"));
        expect(items[0]).toContain("GitHub auth works");
        expect(authIndex).toBeLessThan(doctorIndex);
        expect(doctorIndex).toBeLessThan(rerunIndex);
        expect(rerunIndex).toBeLessThan(rebootIndex);
        expect(rebootIndex).toBeLessThan(shellIndex);
    });

    it("builds manual setup instructions", () => {
        const desktopCommand = "bash /tmp/provision-bootstrap.sh desktop";
        const serverCommand = "bash /tmp/provision-bootstrap.sh server";
        const desktop = instructionsFor("desktop", desktopCommand);
        const server = instructionsFor("server", serverCommand);
        const desktopText = desktop.join("\n");
        const serverText = server.join("\n");
        const desktopBootstrapIndex = desktopText.indexOf(desktopCommand);
        const desktopSignInIndex = desktopText.indexOf("Sign in to 1Password");
        const serverBootstrapIndex = serverText.indexOf(serverCommand);
        const serverSignInIndex = serverText.indexOf("op account add --signin");
        expect(desktop[0]).toContain("Run bootstrap in the virtual machine");
        expect(desktopText).toContain("command-line interface integration");
        expect(desktopText).toContain("SSH agent");
        expect(desktopText).toContain("Enable system authentication");
        expect(desktopText).not.toContain("system tray");
        expect(desktopBootstrapIndex).toBeLessThan(desktopSignInIndex);
        expect(server[0]).toContain("Run bootstrap in the virtual machine");
        expect(serverText).toContain("op account add --signin");
        expect(serverText).toContain("op vault list");
        expect(serverBootstrapIndex).toBeLessThan(serverSignInIndex);
    });

    it("parses a libvirt IPv4 address", () => {
        const address = [192, 168, 122, 42].join(".");
        const output = ` vnet0      52:54:00:11:22:33    ipv4         ${address}/24`;
        const parsed = parseVirtualMachineAddress(output);
        expect(parsed).toBe(address);
    });

    it("returns null when the address is missing", () => {
        const parsed = parseVirtualMachineAddress(" vnet0      no address");
        expect(parsed).toBeNull();
    });

    it("builds a domain configuration with an overlay", () => {
        const overlayPath = join("virtual-machines", "overlay&test.qcow2");

        const configuration = buildDesktopDomainConfiguration({
            name: "provision-end-to-end-desktop",
            overlayPath,
        });

        expect(configuration).toContain("<name>provision-end-to-end-desktop</name>");
        expect(configuration).toContain('<source file="virtual-machines/overlay&amp;test.qcow2"/>');
        expect(configuration).toContain('<source network="default"/>');
        expect(configuration).toContain('<graphics type="spice"');
    });
});
