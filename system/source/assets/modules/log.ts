/**
 * Writes a line to standard error.
 *
 * @param message - Text to write.
 *
 * @example
 * writeStderr("failed");
 */
function writeStderr(message: string): void {
    process.stderr.write(`${message}\n`);
}

/**
 * Writes a line to standard output.
 *
 * @param message - Text to write.
 *
 * @example
 * writeStdout("done");
 */
function writeStdout(message: string): void {
    process.stdout.write(`${message}\n`);
}

export { writeStderr, writeStdout };
