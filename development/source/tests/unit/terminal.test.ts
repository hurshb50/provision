import { describe, expect, it } from "bun:test";

import {
    detectCapabilities,
    formatErrorReport,
    formatLegend,
    formatProgress,
    formatPrompt,
    formatReport,
    type LegendEntry,
    type Row,
    type Section,
} from "../../../../system/source/assets/modules/terminal.ts";

const PLAIN = {
    ansi: false,
    color: false,
    unicode: false,
};

const RICH = {
    ansi: true,
    color: true,
    unicode: true,
};

const ANSI_ONLY = {
    ansi: true,
    color: false,
    unicode: true,
};

const AUTH_SECTIONS: Array<Section> = [
    {
        rows: [
            {
                label: "1Password",
                status: "pass",
                value: "Signed in",
            },
        ],
        title: "Session",
    },
    {
        rows: [
            {
                details: ["Add the public key to target hosts."],
                label: "Key",
                status: "pass",
                value: "Created `provision-personal` in `Personal`",
            },
        ],
        title: "SSH key",
    },
    {
        rows: [
            {
                label: "Account",
                status: "pass",
                value: "Signed in",
            },
            {
                label: "Git signing",
                status: "pass",
                value: "Configured",
            },
        ],
        title: "GitHub",
    },
    {
        rows: [
            {
                label: "Agent",
                status: "pass",
                value: "Running",
            },
            {
                label: "Keys",
                status: "pass",
                value: "One key loaded",
            },
        ],
        title: "SSH agent",
    },
];

const DOCTOR_SECTIONS: Array<Section> = [
    {
        rows: [
            {
                label: "OS",
                status: "pass",
                value: "Ubuntu 24.04",
            } satisfies Row,
            {
                label: "Updates",
                status: "warn",
                value: "Three packages are available",
            },
        ],
        title: "System",
    },
    {
        rows: [
            {
                label: "1Password",
                status: "pass",
                value: "Signed in",
            },
            {
                details: ["Git over HTTPS cannot authenticate."],
                label: "GitHub",
                status: "fail",
                value: "Not signed in",
            },
        ],
        title: "Authentication",
    },
];

describe("detectCapabilities", () => {
    it("enables styling on a UTF-8 terminal", () => {
        const capabilities = detectCapabilities(
            { isTTY: true },
            {
                LANG: "en_US.UTF-8",
                TERM: "xterm-256color",
            },
        );

        expect(capabilities).toEqual({
            ansi: true,
            color: true,
            unicode: true,
        });
    });

    it("keeps color disabled for nonempty NO_COLOR", () => {
        const capabilities = detectCapabilities(
            { isTTY: true },
            {
                LANG: "en_US.UTF-8",
                NO_COLOR: "1",
                TERM: "xterm-256color",
            },
        );

        expect(capabilities.color).toBe(false);
        expect(capabilities.ansi).toBe(true);
        expect(capabilities.unicode).toBe(true);
    });

    it("ignores empty NO_COLOR", () => {
        const capabilities = detectCapabilities(
            { isTTY: true },
            {
                LANG: "en_US.UTF-8",
                NO_COLOR: "",
                TERM: "xterm-256color",
            },
        );

        expect(capabilities.color).toBe(true);
    });

    it("disables styling for non-TTY streams", () => {
        const capabilities = detectCapabilities({ isTTY: false }, {});

        expect(capabilities).toEqual({
            ansi: false,
            color: false,
            unicode: false,
        });
    });

    it("disables styling for TERM=dumb", () => {
        const capabilities = detectCapabilities(
            { isTTY: true },
            {
                LANG: "en_US.UTF-8",
                TERM: "dumb",
            },
        );

        expect(capabilities).toEqual({
            ansi: false,
            color: false,
            unicode: false,
        });
    });

    it("falls back to ASCII for non-UTF-8 locales", () => {
        const capabilities = detectCapabilities(
            { isTTY: true },
            {
                LANG: "C",
                TERM: "xterm-256color",
            },
        );

        expect(capabilities.ansi).toBe(true);
        expect(capabilities.color).toBe(true);
        expect(capabilities.unicode).toBe(false);
    });
});

describe("formatLegend", () => {
    it("formats prompt legends", () => {
        const entries: Array<LegendEntry> = [
            {
                key: "y",
                label: "pass",
                status: "pass",
            },
            {
                key: "n",
                label: "fail",
                status: "fail",
            },
            {
                key: "s",
                label: "skip",
            },
        ];

        const plain = formatLegend(entries, PLAIN);
        const rich = formatLegend(entries, RICH);
        expect(plain).toBe("  + y = pass    x n = fail    - s = skip");
        expect(rich).toContain("\u001B[32m✓\u001B[0m \u001B[1my\u001B[0m = pass");
        expect(rich).toContain("\u001B[31m×\u001B[0m \u001B[1mn\u001B[0m = fail");
        expect(rich).toContain("\u001B[33m•\u001B[0m \u001B[1ms\u001B[0m = skip");
    });
});

describe("formatProgress", () => {
    it("formats bullet progress lines", () => {
        const plain = formatProgress("Launching `server`...", PLAIN);
        const rich = formatProgress("Launching `server`...", RICH);
        expect(plain).toBe("  - Launching `server`...");
        expect(rich).toBe("  \u001B[33m•\u001B[0m Launching \u001B[34m`server`\u001B[0m...");
    });
});

describe("formatPrompt", () => {
    it("formats numbered prompts", () => {
        const plain = formatPrompt(0, "Run `mise doctor`?", PLAIN);
        const rich = formatPrompt(1, "Run `mise doctor`?", RICH);
        expect(plain).toBe("  1. Run `mise doctor`?  > ");
        expect(rich).toContain("\u001B[33m2.\u001B[0m Run \u001B[34m`mise doctor`\u001B[0m?  \u001B[33m›\u001B[0m ");
    });
});

describe("formatReport", () => {
    it("formats authentication output in plain mode", () => {
        const output = formatReport(
            {
                nextSteps: [
                    {
                        command: "mise run doctor",
                        kind: "command",
                    },
                ],
                sections: AUTH_SECTIONS,
                title: "Authentication setup",
            },
            PLAIN,
        );

        const expected = [
            "Authentication setup",
            "",
            "Session ----",
            "",
            "  + 1Password           Signed in",
            "",
            "SSH key ----",
            "",
            "  + Key                 Created `provision-personal` in `Personal`",
            "                        Add the public key to target hosts.",
            "",
            "GitHub ----",
            "",
            "  + Account             Signed in",
            "  + Git signing         Configured",
            "",
            "SSH agent ----",
            "",
            "  + Agent               Running",
            "  + Keys                One key loaded",
            "",
            "Next steps ----",
            "",
            "  1. `mise run doctor`",
            "",
        ].join("\n");

        expect(output).toBe(expected);
    });

    it("formats doctor output in plain mode", () => {
        const output = formatReport(
            {
                nextSteps: [
                    {
                        command: "mise run setup-authentication",
                        kind: "command",
                    },
                    {
                        command: "mise run doctor",
                        kind: "command",
                    },
                ],
                sections: DOCTOR_SECTIONS,
                title: "Doctor",
            },
            PLAIN,
        );

        const expected = [
            "Doctor",
            "",
            "System ----",
            "",
            "  + OS                  Ubuntu 24.04",
            "  * Updates             Three packages are available",
            "",
            "Authentication ----",
            "",
            "  + 1Password           Signed in",
            "  x GitHub              Not signed in",
            "                        Git over HTTPS cannot authenticate.",
            "",
            "Next steps ----",
            "",
            "  1. `mise run setup-authentication`",
            "  2. `mise run doctor`",
            "",
        ].join("\n");

        expect(output).toBe(expected);
    });

    it("formats ordered lists with code blocks", () => {
        const output = formatReport(
            {
                nextSteps: [
                    {
                        kind: "text",
                        text: "Sign in to 1Password.",
                    },
                    {
                        kind: "text",
                        text: "Enable CLI integration.",
                    },
                    {
                        kind: "code",
                        lines: ['export PATH="$HOME/.local/bin:$PATH"', "cd ~/.dotfiles"],
                    },
                ],
                title: "Bootstrap",
            },
            PLAIN,
        );

        const expected = [
            "Bootstrap",
            "",
            "Next steps ----",
            "",
            "  1. Sign in to 1Password.",
            "  2. Enable CLI integration.",
            "  3. ```",
            '     export PATH="$HOME/.local/bin:$PATH"',
            "     cd ~/.dotfiles",
            "     ```",
            "",
        ].join("\n");

        expect(output).toBe(expected);
    });

    it("formats unordered lists", () => {
        const output = formatReport(
            {
                sections: [
                    {
                        lists: [
                            {
                                items: [
                                    {
                                        kind: "text",
                                        text: "First item.",
                                    },
                                    {
                                        kind: "text",
                                        text: "Second item.",
                                    },
                                ],
                            },
                        ],
                        title: "Notes",
                    },
                ],
                title: "Report",
            },
            PLAIN,
        );

        const expected = ["Report", "", "Notes ----", "", "  - First item.", "  - Second item.", ""].join("\n");
        expect(output).toBe(expected);
    });

    it("uses Unicode glyphs and ANSI styles in rich mode", () => {
        const output = formatReport(
            {
                sections: [
                    {
                        rows: [
                            {
                                label: "OS",
                                status: "pass",
                                value: "Ubuntu 24.04",
                            },
                        ],
                        title: "System",
                    },
                ],
                title: "Doctor",
            },
            RICH,
        );

        expect(output).toContain("\u001B[1;32mDoctor\u001B[0m");
        expect(output).toContain("\u001B[1;32mSystem\u001B[0m \u001B[2m────\u001B[0m");
        expect(output).toContain("\u001B[32m✓\u001B[0m");
        expect(output).toContain("\u001B[1mOS");
    });

    it("styles rows, values, and details in rich mode", () => {
        const output = formatReport(
            {
                sections: DOCTOR_SECTIONS,
                title: "Doctor",
            },
            RICH,
        );

        expect(output).toContain("\u001B[1;32mAuthentication\u001B[0m \u001B[2m────\u001B[0m");
        expect(output).toContain("\u001B[1mOS");
        expect(output).toContain("\u001B[33m*\u001B[0m");
        expect(output).toContain("\u001B[33mThree packages are available\u001B[0m");
        expect(output).toContain("\u001B[31m×\u001B[0m");
        expect(output).toContain("\u001B[31mNot signed in\u001B[0m");
        expect(output).toContain("\u001B[2mGit over HTTPS cannot authenticate.\u001B[0m");
    });

    it("highlights inline code in rich mode", () => {
        const output = formatReport(
            {
                sections: AUTH_SECTIONS,
                title: "Authentication setup",
            },
            RICH,
        );

        expect(output).toContain("Created \u001B[34m`provision-personal`\u001B[0m in \u001B[34m`Personal`\u001B[0m");
        expect(output).toContain("\u001B[2mAdd the public key to target hosts.\u001B[0m");
    });

    it("styles list markers, commands, and code blocks in rich mode", () => {
        const output = formatReport(
            {
                nextSteps: [
                    {
                        command: "mise run doctor",
                        kind: "command",
                    },
                    {
                        kind: "text",
                        text: "Edit `~/.dotfiles`.",
                    },
                    {
                        kind: "code",
                        lines: ["mise run setup-authentication"],
                    },
                ],
                title: "Bootstrap",
            },
            RICH,
        );

        expect(output).toContain("\u001B[1;32mNext steps\u001B[0m \u001B[2m────\u001B[0m");
        expect(output).toContain("\u001B[33m1.\u001B[0m \u001B[34m`mise run doctor`\u001B[0m");
        expect(output).toContain("\u001B[33m2.\u001B[0m Edit \u001B[34m`~/.dotfiles`\u001B[0m.");
        expect(output).toContain("\u001B[33m3.\u001B[0m \u001B[2m```\u001B[0m");
        expect(output).toContain("\u001B[34mmise run setup-authentication\u001B[0m");
    });

    it("keeps bold and dim while removing color", () => {
        const output = formatReport(
            {
                sections: [
                    {
                        rows: [
                            {
                                details: ["Details."],
                                label: "OS",
                                status: "pass",
                                value: "Ubuntu 24.04",
                            },
                        ],
                        title: "System",
                    },
                ],
                title: "Doctor",
            },
            ANSI_ONLY,
        );

        expect(output).toContain("\u001B[1mDoctor\u001B[0m");
        expect(output).toContain("\u001B[1mSystem\u001B[0m \u001B[2m────\u001B[0m");
        expect(output).toContain("  ✓ ");
        expect(output).toContain("\u001B[2mDetails.\u001B[0m");
        expect(output).not.toContain("\u001B[31m");
        expect(output).not.toContain("\u001B[32m");
        expect(output).not.toContain("\u001B[33m");
        expect(output).not.toContain("\u001B[34m");
        expect(output).not.toContain("\u001B[35m");
        expect(output).not.toContain("\u001B[36m");
        expect(output).not.toContain("\u001B[91m");
    });

    it("formats clean doctor output", () => {
        const output = formatReport({ title: "Doctor" }, PLAIN);
        expect(output).toBe("Doctor\n");
    });

    it("formats reports without a title", () => {
        const output = formatReport(
            {
                sections: [
                    {
                        rows: [
                            {
                                label: "OS",
                                status: "pass",
                                value: "Ubuntu 24.04",
                            },
                        ],
                        title: "System",
                    },
                ],
            },
            PLAIN,
        );

        const expected = ["System ----", "", "  + OS                  Ubuntu 24.04", ""].join("\n");
        expect(output).toBe(expected);
    });
});

describe("formatErrorReport", () => {
    it("formats errors in plain mode", () => {
        const output = formatErrorReport(
            {
                detail: "Choose `desktop` or `server`.",
                message: "Unknown profile: `laptop`",
                nextSteps: [
                    {
                        command: "./bootstrap.sh desktop",
                        kind: "command",
                    },
                ],
            },
            PLAIN,
        );

        const expected = [
            "Error ----",
            "",
            "  x Unknown profile: `laptop`",
            "    Choose `desktop` or `server`.",
            "",
            "Next steps ----",
            "",
            "  1. `./bootstrap.sh desktop`",
            "",
        ].join("\n");

        expect(output).toBe(expected);
    });

    it("uses Unicode and color in rich mode", () => {
        const output = formatErrorReport(
            {
                detail: "Choose `desktop` or `server`.",
                message: "Unknown profile: `laptop`",
                nextSteps: [
                    {
                        command: "./bootstrap.sh desktop",
                        kind: "command",
                    },
                ],
            },
            RICH,
        );

        expect(output).toContain("\u001B[1;31mError\u001B[0m \u001B[2m────\u001B[0m");
        expect(output).toContain("\u001B[31m×\u001B[0m");
        expect(output).toContain("\u001B[1;31mUnknown profile: \u001B[0m\u001B[34m`laptop`\u001B[0m");

        expect(output).toContain(
            "\u001B[2mChoose \u001B[0m\u001B[34m`desktop`\u001B[0m\u001B[2m or \u001B[0m\u001B[34m`server`\u001B[0m\u001B[2m.\u001B[0m",
        );

        expect(output).toContain("\u001B[1;32mNext steps\u001B[0m \u001B[2m────\u001B[0m");
        expect(output).toContain("\u001B[33m1.\u001B[0m \u001B[34m`./bootstrap.sh desktop`\u001B[0m");
    });
});
