import { isDeepStrictEqual } from "node:util";

const ABOUT_BLANK = "about:blank";
const ADDRESS_BAR_OMNIBOX_DROPDOWN_SIZE = 6;
const AUTO_HIDE_CLOSE_DELAY = 100;
const BLANK_PAGE_LINK = 2;
const CUSTOM_THEME_ID = "3e4ad10d-abaf-4548-bcdd-845c881706a6";
const CUSTOM_THEME_NAME = "Gruvbox Material (Yellow)";
const CUSTOM_THEME_URL = "https://themes.vivaldi.net/themes/q2Vv9j4nJKL/status.json";
const PAGE_NAVIGATION_OFF = 2;
const PANEL_WIDTH = 400;
const RESTORE_ON_STARTUP_OPEN_URLS = 4;
const START_PAGE_TITLES_NEVER = 2;
const TAB_BAR_WIDTH = 250;
const THEME_ALPHA = 0.95;
const THEME_BLUR = 10;
const THEME_CONTRAST = 2;
const THEME_RADIUS = 12;

const CUSTOM_THEME: Record<string, unknown> = {
    accentFromPage: false,
    accentOnWindow: false,
    accentSaturationLimit: 1,
    alpha: THEME_ALPHA,
    backgroundImage: "",
    backgroundPosition: "stretch",
    blur: THEME_BLUR,
    colorAccentBg: "#504945",
    colorBg: "#282828",
    colorFg: "#ddc6a4",
    colorHighlightBg: "#d8a460",
    colorPosition: "",
    colorWindowBg: "",
    contrast: THEME_CONTRAST,
    dimBlurred: true,
    engineVersion: 1,
    id: CUSTOM_THEME_ID,
    name: CUSTOM_THEME_NAME,
    preferSystemAccent: false,
    radius: THEME_RADIUS,
    simpleScrollbar: true,
    transparencyTabBar: false,
    transparencyTabs: true,
    url: CUSTOM_THEME_URL,
    version: 1,
};

const REQUIRED_PREFERENCES: Record<string, unknown> = {
    homepage: ABOUT_BLANK,
    homepage_is_newtabpage: false,
    session: {
        restore_on_startup: RESTORE_ON_STARTUP_OPEN_URLS,
        startup_urls: [ABOUT_BLANK],
    },
    vivaldi: {
        address_bar: {
            autocomplete: {
                enabled: false,
            },
            omnibox: {
                dropdown_size: ADDRESS_BAR_OMNIBOX_DROPDOWN_SIZE,
                enabled: true,
                search_history_enable: false,
                show_nicknames: false,
                show_typed_history: false,
                show_typed_history_button: true,
                show_vivaldi_calculator: false,
            },
            position: 0,
            search: {
                always_show_dropdown_badge: false,
                direct_match_boosted: false,
                direct_match_enabled: false,
            },
            show_blocker_warning: false,
            show_full_url: true,
            visible: true,
        },
        auto_hide: {
            address_bar: false,
            bookmarks_bar: false,
            enabled: true,
            panel: true,
            show_introduction: false,
            status_bar: false,
            tab_bar: true,
        },
        biscuit: {
            auto_hide_close_delay: AUTO_HIDE_CLOSE_DELAY,
        },
        bookmarks: {
            bar: {
                visible: false,
            },
            confirm_opening: false,
            fetch_page_metadata: false,
            open_in_new_tab: true,
            single_click_opens: true,
        },
        menu: {
            display: 0,
            icon_type: 1,
        },
        panels: {
            as_overlay: {
                auto_close: false,
                enabled: false,
            },
            position: 1,
            show_close_button: true,
            show_folder_badge: false,
            show_toggle: false,
            translate: {
                redirect: false,
            },
            window_defaults: {
                barVisible: true,
                contentVisible: false,
                selectedPanel: "PanelBookmarks",
                width: PANEL_WIDTH,
            },
        },
        quick_commands: {
            limit_results: false,
            show_bookmarks: false,
            show_calculator: false,
            show_closed_tabs: false,
            show_extensions: false,
            show_history: false,
            show_notes: false,
            show_page_actions: false,
            show_reading_list: false,
            show_synced_tabs: false,
        },
        settings: {
            in_tab: true,
        },
        startpage: {
            navigation: PAGE_NAVIGATION_OFF,
            navigation_shorcuts: false,
            speed_dial: {
                add_button_visible: false,
                allow_dnd: false,
                controls_visible: false,
                delete_visible: false,
                favicon_visible: false,
                order: [],
                titles_visible: START_PAGE_TITLES_NEVER,
            },
        },
        status_bar: {
            display: 1,
            minimized: 0,
        },
        tabs: {
            at_edge: false,
            bar: {
                expand_on_hover: false,
                position: 1,
                width: TAB_BAR_WIDTH,
            },
            counter_detection: false,
            cycle_by_recent_order: false,
            new_page: {
                link: BLANK_PAGE_LINK,
            },
            tooltip: false,
            unread: false,
            visible: true,
            visual_switch: {
                enable: true,
            },
        },
        theme: {
            schedule: {
                o_s: {
                    dark: CUSTOM_THEME_ID,
                    light: "Vivaldi1",
                },
            },
            use_animation: true,
        },
        themes: {
            user: [CUSTOM_THEME],
        },
        toolbars: {
            navigation: ["TilingToggle", "Extensions", "AddressField", "PanelBookmarks", "PanelDownloads"],
            panel: ["PanelMail", "PanelContacts", "PanelCalendar", "PanelTasks", "PanelFeeds"],
            tabbar_after: ["NewTab", "FlexibleSpacer", "PanelDownloads"],
        },
        webpages: {
            smooth_scrolling: {
                enabled: false,
            },
            tab_focuses_links: true,
        },
        workspaces: {
            enabled: false,
        },
    },
};

/**
 * Checks whether a value is a plain object.
 *
 * @param value - Value to inspect.
 *
 * @returns Whether the value is a plain object.
 *
 * @example
 * const record = isRecord({});
 */
function isRecord(value: unknown): value is Record<string, unknown> {
    const object = typeof value === "object";
    const present = value !== null;
    const plain = !Array.isArray(value);

    return object && present && plain;
}

/**
 * Merges required record values into a current value.
 *
 * @param current - Existing value.
 * @param required - Required record.
 *
 * @returns Merged record and whether it changed.
 *
 * @example
 * const result = mergeRecord({}, { enabled: true });
 */
function mergeRecord(current: unknown, required: Record<string, unknown>): MergeResult {
    const currentRecord = isRecord(current);
    const base = currentRecord ? current : {};
    const settings: Record<string, unknown> = { ...base };
    let changed = !currentRecord;

    for (const [key, requiredValue] of Object.entries(required)) {
        const currentValue = settings[key];
        const merged = mergeValue(currentValue, requiredValue);
        settings[key] = merged.changed ? merged.value : currentValue;
        changed ||= merged.changed;
    }

    return {
        changed,
        value: settings,
    };
}

/**
 * Merges required values into a current value.
 *
 * @param current - Existing value.
 * @param required - Required value.
 *
 * @returns Merged value and whether it changed.
 *
 * @example
 * const result = mergeValue({}, { enabled: true });
 */
function mergeValue(current: unknown, required: unknown): MergeResult {
    const requiredRecord = isRecord(required);

    if (requiredRecord) {
        return mergeRecord(current, required);
    }

    const changed = !isDeepStrictEqual(current, required);
    const value = changed ? required : current;

    return {
        changed,
        value,
    };
}

/**
 * Merges required Vivaldi preferences into existing preferences.
 *
 * @param current - Existing preferences, or null.
 *
 * @returns Updated preferences and whether they changed.
 *
 * @example
 * const result = mergeVivaldiPreferences(null);
 */
function mergeVivaldiPreferences(current: null | Record<string, unknown>): PreferencesResult {
    const base = current ?? {};
    const merged = mergeValue(base, REQUIRED_PREFERENCES);
    const value = merged.value;
    const valid = isRecord(value);

    if (valid) {
        return {
            changed: merged.changed,
            settings: value,
        };
    }

    return {
        changed: merged.changed,
        settings: base,
    };
}

interface MergeResult {
    /** Whether the value changed. */
    changed: boolean;
    /** Merged value. */
    value: unknown;
}

interface PreferencesResult {
    /** Whether preferences changed. */
    changed: boolean;
    /** Merged preferences. */
    settings: Record<string, unknown>;
}

export { isRecord, mergeVivaldiPreferences };
