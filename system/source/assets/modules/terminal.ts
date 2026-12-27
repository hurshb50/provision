import { writeStdout } from "./log.ts";

const ANSI_BOLD = 1;
const ANSI_BLUE = 34;
const ANSI_DIM = 2;
const ANSI_GREEN = 32;
const ANSI_RED = 31;
const ANSI_RESET = "\u001B[0m";
const ANSI_YELLOW = 33;
const INLINE_CODE_PATTERN = /(`[^`]+`)/u;
const LABEL_WIDTH = 18;
const VALUE_INDENT = 24;
const UTF8_PATTERN = /utf-?8/iu;

const GLYPHS = {
    ascii: {
        bullet: "-",
        fail: "x",
        pass: "+",
        prompt: ">",
        rule: "----",
        warn: "*",
    },
    unicode: {
        bullet: "•",
        fail: "×",
        pass: "✓",
        prompt: "›",
        rule: "────",
        warn: "*",
    },
} as const;

const STATUS_COLORS: Record<Status, number> = {
    fail: ANSI_RED,
    pass: ANSI_GREEN,
    warn: ANSI_YELLOW,
};

/**
 * Applies ANSI styles when enabled.
 *
 * @param text - Text to style.
 * @param codes - ANSI SGR codes.
 * @param capabilities - Output capabilities.
 *
 * @returns Styled or plain text.
 *
 * @example
 * const text = applyStyle("Done", [1], { ansi: true, color: true, unicode: true });
 */
function applyStyle(text: string, codes: Array<number>, capabilities: Capabilities): string {
    const enabled = capabilities.ansi && codes.length > 0;
    const disabled = !enabled;

    if (disabled) {
        return text;
    }

    const codeText = codes.join(";");

    return `\u001B[${codeText}m${text}${ANSI_RESET}`;
}

/**
 * Adds a color code when color output is enabled.
 *
 * @param codes - Base ANSI SGR codes.
 * @param color - ANSI color code.
 * @param capabilities - Output capabilities.
 *
 * @returns ANSI SGR codes with optional color.
 *
 * @example
 * const codes = colorCodes([1], 34, capabilities);
 */
function colorCodes(codes: Array<number>, color: number, capabilities: Capabilities): Array<number> {
    const disabled = !capabilities.color;

    if (disabled) {
        return codes;
    }

    return [...codes, color];
}

/**
 * Detects ANSI, color, and Unicode support for a stream.
 *
 * @param stream - Output stream or stream-like object.
 * @param environment - Environment variables.
 *
 * @returns Output capabilities.
 *
 * @example
 * const capabilities = detectCapabilities(process.stdout, process.env);
 */
function detectCapabilities(
    stream: StreamLike,
    environment: Record<string, string | undefined> = process.env,
): Capabilities {
    const term = environment.TERM ?? "";
    const dumb = term === "dumb";
    const tty = stream.isTTY === true;
    const ansi = tty && !dumb;
    const noColorValue = environment.NO_COLOR ?? "";
    const noColor = noColorValue !== "";
    const color = ansi && !noColor;
    const utf8 = isUtf8Locale(environment);
    const unicode = ansi && term !== "linux" && utf8;

    return {
        ansi,
        color,
        unicode,
    };
}

/**
 * Formats an error report.
 *
 * @param report - Error report content.
 * @param capabilities - Output capabilities.
 *
 * @returns Formatted error report.
 *
 * @example
 * const text = formatErrorReport({ message: "Unknown profile" }, capabilities);
 */
function formatErrorReport(report: ErrorReport, capabilities: Capabilities): string {
    const glyph = glyphFor("fail", capabilities);
    const coloredGlyph = paintGlyph(glyph, "fail", capabilities);
    const messageCodes = colorCodes([ANSI_BOLD], ANSI_RED, capabilities);
    const message = styleText(report.message, messageCodes, capabilities);
    const lines = [`  ${coloredGlyph} ${message}`];
    const detail = report.detail;
    const hasDetail = detail !== undefined;

    if (hasDetail) {
        const styled = styleText(detail, [ANSI_DIM], capabilities);
        lines.push(`    ${styled}`);
    }

    const heading = formatSectionHeading("Error", capabilities, ANSI_RED);
    const lineText = lines.join("\n");
    const blocks = [`${heading}\n\n${lineText}`];
    const nextSteps = report.nextSteps;
    const hasNextSteps = nextSteps !== undefined;

    if (hasNextSteps) {
        const listLines = formatList(
            {
                items: nextSteps,
                ordered: true,
            },
            capabilities,
        );

        const nextHeading = formatSectionHeading("Next steps", capabilities, ANSI_GREEN);
        const listText = listLines.join("\n");
        blocks.push(`${nextHeading}\n\n${listText}`);
    }

    return `${blocks.join("\n\n")}\n`;
}

/**
 * Formats a one-line legend of prompt options.
 *
 * @param entries - Legend entries.
 * @param capabilities - Output capabilities.
 *
 * @returns Formatted legend line.
 *
 * @example
 * const legend = formatLegend([{ key: "y", label: "pass" }], capabilities);
 */
function formatLegend(entries: Array<LegendEntry>, capabilities: Capabilities): string {
    const parts: Array<string> = [];

    for (const entry of entries) {
        const status = entry.status;
        const glyphName = status ?? "bullet";
        const glyph = glyphFor(glyphName, capabilities);
        const tone = status ?? "warn";
        const colored = paintGlyph(glyph, tone, capabilities);
        const key = applyStyle(entry.key, [ANSI_BOLD], capabilities);
        parts.push(`${colored} ${key} = ${entry.label}`);
    }

    return `  ${parts.join("    ")}`;
}

/**
 * Formats a list of items.
 *
 * @param list - List definition.
 * @param capabilities - Output capabilities.
 *
 * @returns Rendered list lines.
 *
 * @example
 * const lines = formatList({ items: [{ kind: "text", text: "Done." }] }, capabilities);
 */
function formatList(list: List, capabilities: Capabilities): Array<string> {
    const lines: Array<string> = [];

    for (const [index, item] of list.items.entries()) {
        const marker = listIndicator(list.ordered === true, index, capabilities);
        const indent = `  ${marker}`;
        const itemLines = formatListItem(item, indent, capabilities);
        lines.push(...itemLines);
    }

    return lines;
}

/**
 * Formats one list item.
 *
 * @param item - List item.
 * @param indent - Marker and indentation prefix.
 * @param capabilities - Output capabilities.
 *
 * @returns Rendered lines.
 *
 * @example
 * const lines = formatListItem({ kind: "text", text: "Done." }, "  1. ", capabilities);
 */
function formatListItem(item: ListItem, indent: string, capabilities: Capabilities): Array<string> {
    const command = item.kind === "command";

    if (command) {
        const text = styleText(`\`${item.command}\``, [], capabilities);
        return [`${indent}${text}`];
    }

    const text = item.kind === "text";

    if (text) {
        const styled = styleText(item.text, [], capabilities);
        return [`${indent}${styled}`];
    }

    const continuation = " ".repeat(indent.length);
    const fence = applyStyle("```", [ANSI_DIM], capabilities);
    const codeCodes = colorCodes([], ANSI_BLUE, capabilities);
    const codeLines: Array<string> = [];

    for (const line of item.lines) {
        const styled = applyStyle(line, codeCodes, capabilities);
        codeLines.push(`${continuation}${styled}`);
    }

    return [`${indent}${fence}`, ...codeLines, `${continuation}${fence}`];
}

/**
 * Formats a progress line with a bullet marker.
 *
 * @param message - Progress message.
 * @param capabilities - Output capabilities.
 *
 * @returns Formatted progress line.
 *
 * @example
 * const line = formatProgress("Launching server...", capabilities);
 */
function formatProgress(message: string, capabilities: Capabilities): string {
    const codes = colorCodes([], ANSI_YELLOW, capabilities);
    const glyph = glyphFor("bullet", capabilities);
    const marker = applyStyle(glyph, codes, capabilities);
    const styled = styleText(message, [], capabilities);

    return `  ${marker} ${styled}`;
}

/**
 * Formats an interactive prompt with a numbered marker.
 *
 * @param index - Zero-based prompt index.
 * @param text - Prompt text.
 * @param capabilities - Output capabilities.
 *
 * @returns Formatted prompt text.
 *
 * @example
 * const prompt = formatPrompt(0, "Continue?", capabilities);
 */
function formatPrompt(index: number, text: string, capabilities: Capabilities): string {
    const marker = listIndicator(true, index, capabilities);
    const styled = styleText(text, [], capabilities);
    const input = formatPromptMarker(capabilities);

    return `  ${marker}${styled}  ${input}`;
}

/**
 * Formats the inline marker for prompt input.
 *
 * @param capabilities - Output capabilities.
 *
 * @returns Formatted prompt marker.
 *
 * @example
 * const marker = formatPromptMarker(capabilities);
 */
function formatPromptMarker(capabilities: Capabilities): string {
    const codes = colorCodes([], ANSI_YELLOW, capabilities);
    const glyph = glyphFor("prompt", capabilities);
    const marker = applyStyle(glyph, codes, capabilities);

    return `${marker} `;
}

/**
 * Formats a report.
 *
 * @param report - Report content.
 * @param capabilities - Output capabilities.
 *
 * @returns Formatted report.
 *
 * @example
 * const text = formatReport({ title: "Doctor" }, capabilities);
 */
function formatReport(report: Report, capabilities: Capabilities): string {
    const blocks: Array<string> = [];
    const title = report.title;
    const hasTitle = title !== undefined;

    if (hasTitle) {
        const formatted = formatTitle(title, capabilities);
        blocks.push(formatted);
    }

    const sections = report.sections ?? [];

    for (const section of sections) {
        const sectionText = formatSection(section, capabilities);
        blocks.push(sectionText);
    }

    const nextSteps = report.nextSteps;
    const hasNextSteps = nextSteps !== undefined;

    if (hasNextSteps) {
        const listLines = formatList(
            {
                items: nextSteps,
                ordered: true,
            },
            capabilities,
        );

        const nextHeading = formatSectionHeading("Next steps", capabilities, ANSI_GREEN);
        const listText = listLines.join("\n");
        blocks.push(`${nextHeading}\n\n${listText}`);
    }

    return `${blocks.join("\n\n")}\n`;
}

/**
 * Formats one status row.
 *
 * @param row - Row content.
 * @param capabilities - Output capabilities.
 *
 * @returns Rendered row lines.
 *
 * @example
 * const lines = formatRow({ label: "Git", status: "pass", value: "Installed" }, capabilities);
 */
function formatRow(row: Row, capabilities: Capabilities): Array<string> {
    const glyph = rowGlyph(row.status, capabilities);
    const padded = row.label.padEnd(LABEL_WIDTH);
    const label = applyStyle(padded, [ANSI_BOLD], capabilities);
    const status = row.status;
    let valueCodes: Array<number> = [];
    const highlighted = status === "warn" || status === "fail";

    if (highlighted) {
        const tone = STATUS_COLORS[status];
        valueCodes = colorCodes([], tone, capabilities);
    }

    const value = styleText(row.value, valueCodes, capabilities);
    const lines = [`  ${glyph} ${label}  ${value}`];
    const details = row.details ?? [];
    const indent = " ".repeat(VALUE_INDENT);

    for (const detail of details) {
        const styled = styleText(detail, [ANSI_DIM], capabilities);
        lines.push(`${indent}${styled}`);
    }

    return lines;
}

/**
 * Formats one section.
 *
 * @param section - Section content.
 * @param capabilities - Output capabilities.
 *
 * @returns Formatted section.
 *
 * @example
 * const text = formatSection({ title: "System" }, capabilities);
 */
function formatSection(section: Section, capabilities: Capabilities): string {
    const lines = [formatSectionHeading(section.title, capabilities, ANSI_GREEN), ""];
    const rows = section.rows ?? [];

    for (const row of rows) {
        const rowLines = formatRow(row, capabilities);
        lines.push(...rowLines);
    }

    const lists = section.lists ?? [];

    for (const list of lists) {
        const listLines = formatList(list, capabilities);
        lines.push(...listLines);
    }

    return lines.join("\n");
}

/**
 * Formats a section heading with its rule.
 *
 * @param title - Section title.
 * @param capabilities - Output capabilities.
 * @param tone - ANSI color code for the heading.
 *
 * @returns Formatted heading line.
 *
 * @example
 * const text = formatSectionHeading("System", capabilities, ANSI_GREEN);
 */
function formatSectionHeading(title: string, capabilities: Capabilities, tone: number): string {
    const headingCodes = colorCodes([ANSI_BOLD], tone, capabilities);
    const heading = applyStyle(title, headingCodes, capabilities);
    const ruleGlyph = glyphFor("rule", capabilities);
    const rule = applyStyle(ruleGlyph, [ANSI_DIM], capabilities);

    return `${heading} ${rule}`;
}

/**
 * Formats a document title.
 *
 * @param title - Document title.
 * @param capabilities - Output capabilities.
 *
 * @returns Formatted title.
 *
 * @example
 * const text = formatTitle("Doctor", capabilities);
 */
function formatTitle(title: string, capabilities: Capabilities): string {
    const codes = colorCodes([ANSI_BOLD], ANSI_GREEN, capabilities);

    return applyStyle(title, codes, capabilities);
}

/**
 * Selects a glyph for a capability set.
 *
 * @param name - Glyph name.
 * @param capabilities - Output capabilities.
 *
 * @returns Selected glyph.
 *
 * @example
 * const glyph = glyphFor("pass", capabilities);
 */
function glyphFor(name: GlyphName, capabilities: Capabilities): string {
    if (capabilities.unicode) {
        return GLYPHS.unicode[name];
    }

    return GLYPHS.ascii[name];
}

/**
 * Checks whether the environment uses a UTF-8 locale.
 *
 * @param environment - Environment variables.
 *
 * @returns Whether the locale is UTF-8.
 *
 * @example
 * const utf8 = isUtf8Locale(process.env);
 */
function isUtf8Locale(environment: Record<string, string | undefined>): boolean {
    const locale = environment.LC_ALL ?? environment.LC_CTYPE ?? environment.LANG ?? "";
    const missing = locale === "";

    if (missing) {
        return true;
    }

    return UTF8_PATTERN.test(locale);
}

/**
 * Formats a list marker.
 *
 * @param ordered - Whether the list is ordered.
 * @param index - Zero-based item index.
 * @param capabilities - Output capabilities.
 *
 * @returns List marker text.
 *
 * @example
 * const marker = listIndicator(true, 0, capabilities);
 */
function listIndicator(ordered: boolean, index: number, capabilities: Capabilities): string {
    const codes = colorCodes([], ANSI_YELLOW, capabilities);

    if (ordered) {
        const marker = `${index + 1}.`;
        const styled = applyStyle(marker, codes, capabilities);
        return `${styled} `;
    }

    const glyph = glyphFor("bullet", capabilities);
    const styled = applyStyle(glyph, codes, capabilities);

    return `${styled} `;
}

/**
 * Paints a glyph with its status color.
 *
 * @param glyph - Glyph text.
 * @param status - Status severity.
 * @param capabilities - Output capabilities.
 *
 * @returns Styled or plain glyph.
 *
 * @example
 * const glyph = paintGlyph("✓", "pass", capabilities);
 */
function paintGlyph(glyph: string, status: Status, capabilities: Capabilities): string {
    const code = STATUS_COLORS[status];
    const plain = !capabilities.color;

    if (plain) {
        return glyph;
    }

    return applyStyle(glyph, [code], capabilities);
}

/**
 * Formats a status glyph for a row.
 *
 * @param status - Optional status severity.
 * @param capabilities - Output capabilities.
 *
 * @returns Styled glyph or a blank cell.
 *
 * @example
 * const glyph = rowGlyph("pass", capabilities);
 */
function rowGlyph(status: Status | undefined, capabilities: Capabilities): string {
    const neutral = status === undefined;

    if (neutral) {
        return " ";
    }

    const glyph = glyphFor(status, capabilities);

    return paintGlyph(glyph, status, capabilities);
}

/**
 * Styles text and highlights inline backtick code spans.
 *
 * @param text - Text to style.
 * @param codes - Base ANSI SGR codes for plain text.
 * @param capabilities - Output capabilities.
 *
 * @returns Styled text.
 *
 * @example
 * const text = styleText("Run `mise doctor`", [1], capabilities);
 */
function styleText(text: string, codes: Array<number>, capabilities: Capabilities): string {
    const plain = !capabilities.color;

    if (plain) {
        return applyStyle(text, codes, capabilities);
    }

    const parts = text.split(INLINE_CODE_PATTERN);
    const lines: Array<string> = [];
    let inCode = false;

    for (const part of parts) {
        const activeCodes = inCode ? [ANSI_BLUE] : codes;
        const visible = part !== "";
        const styled = visible ? applyStyle(part, activeCodes, capabilities) : "";
        lines.push(styled);
        inCode = !inCode;
    }

    return lines.join("");
}

/**
 * Writes an error report to a stream.
 *
 * @param report - Error report content.
 * @param target - Output stream.
 *
 * @example
 * writeErrorReport({ message: "Unknown profile" });
 */
function writeErrorReport(report: ErrorReport, target: "stderr" | "stdout" = "stderr"): void {
    const toStderr = target === "stderr";
    const stream = toStderr ? process.stderr : process.stdout;
    const capabilities = detectCapabilities(stream, process.env);
    const text = formatErrorReport(report, capabilities);
    stream.write(text);
}

/**
 * Writes an informational line to standard output.
 *
 * @param message - Text to write.
 *
 * @example
 * writeInfo("Reading token...");
 */
function writeInfo(message: string): void {
    writeStdout(message);
}

/**
 * Writes a progress line to standard output.
 *
 * @param message - Progress message.
 *
 * @example
 * writeProgress("Launching server...");
 */
function writeProgress(message: string): void {
    const capabilities = detectCapabilities(process.stdout, process.env);
    const text = formatProgress(message, capabilities);
    writeStdout(text);
}

/**
 * Writes a report to a stream.
 *
 * @param report - Report content.
 * @param target - Output stream.
 *
 * @example
 * writeReport({ title: "Doctor" });
 */
function writeReport(report: Report, target: "stderr" | "stdout" = "stdout"): void {
    const toStderr = target === "stderr";
    const stream = toStderr ? process.stderr : process.stdout;
    const capabilities = detectCapabilities(stream, process.env);
    const text = formatReport(report, capabilities);
    stream.write(`\n${text}`);
}

/**
 * Writes a section heading to standard output.
 *
 * @param title - Section title.
 *
 * @example
 * writeSectionHeading("Manual checklist");
 */
function writeSectionHeading(title: string): void {
    const capabilities = detectCapabilities(process.stdout, process.env);
    const text = formatSectionHeading(title, capabilities, ANSI_GREEN);
    writeStdout(`${text}\n`);
}

/**
 * Writes a success line to standard output.
 *
 * @param message - Text to write.
 *
 * @example
 * writeSuccess("Done.");
 */
function writeSuccess(message: string): void {
    const capabilities = detectCapabilities(process.stdout, process.env);
    const codes = colorCodes([], ANSI_GREEN, capabilities);
    const text = styleText(message, codes, capabilities);
    writeStdout(text);
}

/**
 * Writes usage text to standard output.
 *
 * @param usage - Help and usage text.
 *
 * @example
 * writeUsage("Usage: task [options]");
 */
function writeUsage(usage: string): void {
    writeStdout(usage);
}

/**
 * Writes a warning line to standard output.
 *
 * @param message - Text to write.
 *
 * @example
 * writeWarning("Skipped.");
 */
function writeWarning(message: string): void {
    const capabilities = detectCapabilities(process.stdout, process.env);
    const codes = colorCodes([], ANSI_YELLOW, capabilities);
    const text = styleText(message, codes, capabilities);
    writeStdout(text);
}

interface Capabilities {
    /** Whether ANSI styling is allowed. */
    ansi: boolean;
    /** Whether color is allowed. */
    color: boolean;
    /** Whether Unicode glyphs are allowed. */
    unicode: boolean;
}

interface CodeListItem {
    /** List item kind. */
    kind: "code";
    /** Lines inside the code block. */
    lines: Array<string>;
}

interface CommandListItem {
    /** Command shown in backticks. */
    command: string;
    /** List item kind. */
    kind: "command";
}

interface ErrorReport {
    /** Optional detail line. */
    detail?: string;
    /** Error message. */
    message: string;
    /** Optional recovery steps. */
    nextSteps?: Array<ListItem>;
}

interface LegendEntry {
    /** Key accepted from the user. */
    key: string;
    /** Meaning shown for the key. */
    label: string;
    /** Optional status tone for the glyph. */
    status?: Status;
}

interface List {
    /** List items. */
    items: Array<ListItem>;
    /** List item kind. */
    ordered?: boolean;
}

interface Report {
    /** Optional ordered next steps. */
    nextSteps?: Array<ListItem>;
    /** Report sections. */
    sections?: Array<Section>;
    /** Optional report title. */
    title?: string;
}

interface Row {
    /** Optional aligned details. */
    details?: Array<string>;
    /** Row label. */
    label: string;
    /** Optional status severity. */
    status?: Status;
    /** Row value. */
    value: string;
}

interface Section {
    /** Lists rendered in the section. */
    lists?: Array<List>;
    /** Status rows. */
    rows?: Array<Row>;
    /** Section title. */
    title: string;
}

interface StreamLike {
    /** Whether the stream is a terminal. */
    isTTY?: boolean;
}

interface TextListItem {
    /** List item kind. */
    kind: "text";
    /** Item text. */
    text: string;
}

type GlyphName = "bullet" | "fail" | "pass" | "prompt" | "rule" | "warn";

type ListItem = CodeListItem | CommandListItem | TextListItem;

type Status = "fail" | "pass" | "warn";

export {
    detectCapabilities,
    formatErrorReport,
    formatLegend,
    formatProgress,
    formatPrompt,
    formatPromptMarker,
    formatReport,
    writeErrorReport,
    writeInfo,
    writeProgress,
    writeReport,
    writeSectionHeading,
    writeSuccess,
    writeUsage,
    writeWarning,
};
export type { Capabilities, ErrorReport, LegendEntry, List, ListItem, Report, Row, Section, Status };
