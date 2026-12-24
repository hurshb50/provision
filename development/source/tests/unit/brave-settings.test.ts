import { describe, expect, it } from "bun:test";

import { mergeBravePreferences } from "../../../../system/source/assets/modules/brave-settings.ts";

describe("brave-settings", () => {
    it("adds toolbar preferences when missing", () => {
        const result = mergeBravePreferences(null);
        expect(result.changed).toBe(true);

        expect(result.settings).toMatchObject({
            brave: {
                location_bar_is_wide: true,
                show_side_panel_button: false,
                tabs: {
                    vertical_tabs_enabled: true,
                    vertical_tabs_show_toggle_button: false,
                },
            },
            tab_search: {
                pinned_to_tabstrip: false,
            },
            vertical_tabs: {
                collapsed_state: false,
                uncollapsed_width: 240,
            },
        });
    });

    it("preserves existing preferences", () => {
        const current = {
            brave: {
                location_bar_is_wide: false,
                other: true,
                show_side_panel_button: true,
                tabs: {
                    other: "value",
                    vertical_tabs_enabled: false,
                },
            },
            other: "keep",
            tab_search: {
                other: true,
                pinned_to_tabstrip: true,
            },
            vertical_tabs: {
                other: 1,
                uncollapsed_width: 300,
            },
        };

        const result = mergeBravePreferences(current);
        expect(result.changed).toBe(true);
        expect(result.settings.other).toBe("keep");

        expect(result.settings).toMatchObject({
            brave: {
                location_bar_is_wide: true,
                other: true,
                show_side_panel_button: false,
                tabs: {
                    other: "value",
                    vertical_tabs_enabled: true,
                    vertical_tabs_show_toggle_button: false,
                },
            },
            tab_search: {
                other: true,
                pinned_to_tabstrip: false,
            },
            vertical_tabs: {
                collapsed_state: false,
                other: 1,
                uncollapsed_width: 240,
            },
        });
    });

    it("reports unchanged preferences", () => {
        const current = {
            brave: {
                location_bar_is_wide: true,
                show_side_panel_button: false,
                tabs: {
                    vertical_tabs_enabled: true,
                    vertical_tabs_show_toggle_button: false,
                },
            },
            tab_search: {
                pinned_to_tabstrip: false,
            },
            vertical_tabs: {
                collapsed_state: false,
                uncollapsed_width: 240,
            },
        };

        const result = mergeBravePreferences(current);
        expect(result.changed).toBe(false);
    });
});
