const UNCOLLAPSED_WIDTH = 240;

/**
 * Applies one preference.
 *
 * @param options - Section, key, and value.
 *
 * @returns Whether the preference changed.
 *
 * @example
 * const changed = applyPreference({ key: "enabled", section: {}, value: true });
 */
function applyPreference(options: PreferenceOptions): boolean {
    const matches = options.section[options.key] === options.value;
    const differs = !matches;

    if (differs) {
        options.section[options.key] = options.value;

        return true;
    }

    return false;
}

/**
 * Checks whether a value is a plain object.
 *
 * @param value - Value to inspect.
 *
 * @returns Whether the value is a plain object.
 *
 * @example
 * const object = isRecord({});
 */
function isRecord(value: unknown): value is Record<string, unknown> {
    const object = typeof value === "object";
    const present = value !== null;
    const plain = !Array.isArray(value);

    return object && present && plain;
}

/**
 * Merges required Brave preferences into existing preferences.
 *
 * @param current - Existing preferences, or null.
 *
 * @returns Updated preferences and whether they changed.
 *
 * @example
 * const result = mergeBravePreferences(null);
 */
function mergeBravePreferences(current: null | Record<string, unknown>): PreferencesResult {
    const base = current ?? {};
    const settings: Record<string, unknown> = { ...base };
    let changed = current === null;

    const brave = readSection({
        key: "brave",
        settings,
    });

    const tabs = readSection({
        key: "tabs",
        settings: brave,
    });

    const tabSearch = readSection({
        key: "tab_search",
        settings,
    });

    const verticalTabs = readSection({
        key: "vertical_tabs",
        settings,
    });

    const enabledChanged = applyPreference({
        key: "vertical_tabs_enabled",
        section: tabs,
        value: true,
    });

    const toggleChanged = applyPreference({
        key: "vertical_tabs_show_toggle_button",
        section: tabs,
        value: false,
    });

    const collapsedChanged = applyPreference({
        key: "collapsed_state",
        section: verticalTabs,
        value: false,
    });

    const widthChanged = applyPreference({
        key: "uncollapsed_width",
        section: verticalTabs,
        value: UNCOLLAPSED_WIDTH,
    });

    const addressBarChanged = applyPreference({
        key: "location_bar_is_wide",
        section: brave,
        value: true,
    });

    const sidePanelChanged = applyPreference({
        key: "show_side_panel_button",
        section: brave,
        value: false,
    });

    const tabSearchChanged = applyPreference({
        key: "pinned_to_tabstrip",
        section: tabSearch,
        value: false,
    });

    const tabChanges = [enabledChanged, toggleChanged, collapsedChanged, widthChanged, sidePanelChanged];
    const hasTabChanges = tabChanges.includes(true);
    changed ||= hasTabChanges || addressBarChanged || tabSearchChanged;
    brave.tabs = tabs;
    settings.brave = brave;
    settings.tab_search = tabSearch;
    settings.vertical_tabs = verticalTabs;

    return {
        changed,
        settings,
    };
}

/**
 * Reads a nested settings section.
 *
 * @param options - Settings and section key.
 *
 * @returns Copied section.
 *
 * @example
 * const section = readSection({ key: "brave", settings: {} });
 */
function readSection(options: SectionOptions): Record<string, unknown> {
    const value = options.settings[options.key];
    const valid = isRecord(value);
    const invalid = !valid;

    if (invalid) {
        return {};
    }

    return { ...value };
}

interface PreferenceOptions {
    /** Preference key. */
    key: string;
    /** Section to update. */
    section: Record<string, unknown>;
    /** Required value. */
    value: unknown;
}

interface PreferencesResult {
    /** Whether preferences changed. */
    changed: boolean;
    /** Merged preferences. */
    settings: Record<string, unknown>;
}

interface SectionOptions {
    /** Section key. */
    key: string;
    /** Settings object. */
    settings: Record<string, unknown>;
}

export { isRecord, mergeBravePreferences };
