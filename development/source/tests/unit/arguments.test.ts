import { describe, expect, it } from "bun:test";

import { wantsHelp } from "../../modules/arguments.ts";

describe("wantsHelp", () => {
    it.each(["-h", "--help"])("detects %s", (flag) => {
        const help = wantsHelp([flag]);
        expect(help).toBe(true);
    });

    it("ignores other arguments", () => {
        const help = wantsHelp(["op://Personal/GitHub/token"]);
        expect(help).toBe(false);
    });

    it("detects help after positional arguments", () => {
        const help = wantsHelp(["op://Personal/GitHub/token", "--help"]);
        expect(help).toBe(true);
    });
});
