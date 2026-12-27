import { describe, expect, it } from "bun:test";

import { mergeVivaldiPreferences } from "../../../../system/source/assets/modules/vivaldi-settings.ts";

const EXISTING_TAB_WIDTH = 300;

describe("vivaldi-settings", () => {
    it("adds layout and theme preferences when missing", () => {
        const result = mergeVivaldiPreferences(null);
        expect(result.changed).toBe(true);

        expect(result.settings).toMatchObject({
            homepage: "about:blank",
            homepage_is_newtabpage: false,
            session: {
                restore_on_startup: 4,
                startup_urls: ["about:blank"],
            },
            vivaldi: {
                address_bar: {
                    show_full_url: true,
                },
                auto_hide: {
                    enabled: true,
                    tab_bar: true,
                },
                settings: {
                    in_tab: true,
                },
                status_bar: {
                    display: 1,
                },
                tabs: {
                    bar: {
                        position: 1,
                        width: 250,
                    },
                },
                theme: {
                    schedule: {
                        o_s: {
                            dark: "3e4ad10d-abaf-4548-bcdd-845c881706a6",
                            light: "Vivaldi1",
                        },
                    },
                },
                themes: {
                    user: [
                        {
                            colorBg: "#282828",
                            colorHighlightBg: "#d8a460",
                            name: "Gruvbox Material (Yellow)",
                        },
                    ],
                },
            },
        });
    });

    it("preserves existing preferences", () => {
        const current = {
            other: "keep",
            vivaldi: {
                auto_hide: {
                    enabled: false,
                    other: true,
                },
                tabs: {
                    bar: {
                        other: "value",
                        width: EXISTING_TAB_WIDTH,
                    },
                    other: true,
                },
            },
        };

        const result = mergeVivaldiPreferences(current);
        expect(result.changed).toBe(true);
        expect(result.settings.other).toBe("keep");

        expect(result.settings).toMatchObject({
            vivaldi: {
                auto_hide: {
                    enabled: true,
                    other: true,
                },
                tabs: {
                    bar: {
                        other: "value",
                        width: 250,
                    },
                    other: true,
                },
            },
        });
    });

    it("reports unchanged preferences", () => {
        const initial = mergeVivaldiPreferences(null);
        const result = mergeVivaldiPreferences(initial.settings);
        expect(result.changed).toBe(false);
    });
});
