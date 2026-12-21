import { describe, expect, it } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isSocket, isSymlink, pathExists } from "../../../../provisioning/source/modules/files.ts";

const TEMPORARY_DIRECTORY = tmpdir();
const TEMPORARY_PREFIX = join(TEMPORARY_DIRECTORY, "provision-files-");

const REMOVE_OPTIONS = {
    force: true,
    recursive: true,
};

describe("files", () => {
    it("checks whether paths exist", async () => {
        const root = await mkdtemp(TEMPORARY_PREFIX);
        const file = join(root, "file.txt");
        const missing = join(root, "missing.txt");

        try {
            await writeFile(file, "data");
            const existing = await pathExists(file);
            const absent = await pathExists(missing);
            expect(existing).toBe(true);
            expect(absent).toBe(false);
        } finally {
            await rm(root, REMOVE_OPTIONS);
        }
    });

    it("detects symbolic links", async () => {
        const root = await mkdtemp(TEMPORARY_PREFIX);
        const file = join(root, "file.txt");
        const link = join(root, "link.txt");

        try {
            await writeFile(file, "data");
            await symlink(file, link);
            const linked = await isSymlink(link);
            const regular = await isSymlink(file);
            expect(linked).toBe(true);
            expect(regular).toBe(false);
        } finally {
            await rm(root, REMOVE_OPTIONS);
        }
    });

    it("detects unix sockets", async () => {
        const root = await mkdtemp(TEMPORARY_PREFIX);
        const file = join(root, "file.txt");
        const socketPath = join(root, "test.sock");

        const listener = Bun.listen({
            socket: {
                data(socket) {
                    socket.end();
                },
            },
            unix: socketPath,
        });

        try {
            await writeFile(file, "data");
            const socket = await isSocket(socketPath);
            const regular = await isSocket(file);
            expect(socket).toBe(true);
            expect(regular).toBe(false);
        } finally {
            listener.stop();
            await rm(root, REMOVE_OPTIONS);
        }
    });
});
