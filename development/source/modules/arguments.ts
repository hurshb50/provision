const ARGUMENT_OFFSET = 2;
const HELP_FLAGS = new Set(["--help", "-h"]);

/**
 * Reads command-line arguments without runtime prefixes.
 *
 * @returns Arguments passed to the script.
 *
 * @example
 * const commandArguments = readCommandArguments();
 */
function readCommandArguments(): Array<string> {
    return process.argv.slice(ARGUMENT_OFFSET);
}

/**
 * Checks whether any argument requests help.
 *
 * @param commandArguments - Command-line arguments.
 *
 * @returns True when help was requested.
 *
 * @example
 * const help = wantsHelp(["--help"]);
 */
function wantsHelp(commandArguments: Array<string>): boolean {
    const help = commandArguments.some((argument) => HELP_FLAGS.has(argument));

    return help;
}

export { readCommandArguments, wantsHelp };
