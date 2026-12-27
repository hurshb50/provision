import { writeErrorReport } from "../../../system/source/assets/modules/terminal.ts";

const EXIT_FAILURE = 1;
const TEXT_ENCODER = new TextEncoder();

/**
 * Converts an unknown thrown value to text.
 *
 * @param error - Thrown value.
 *
 * @returns Error message.
 *
 * @example
 * const message = errorMessage(new Error("failed"));
 */
function errorMessage(error: unknown): string {
    const isError = error instanceof Error;

    if (isError) {
        return error.message;
    }

    return String(error);
}

/**
 * Executes a resolved command.
 *
 * @param options - Resolved command options.
 *
 * @returns Command result.
 *
 * @example
 * const result = await executeCommand(options);
 */
async function executeCommand(options: ExecuteOptions): Promise<CommandResult> {
    if (options.interactive) {
        return runInteractive(options.commandArguments, options.environment);
    }

    const input = options.stdin;
    const hasInput = input !== undefined;
    const stdin = hasInput ? TEXT_ENCODER.encode(input) : "ignore";

    return runCaptured(options.commandArguments, options.environment, stdin);
}

/**
 * Builds a failure result.
 *
 * @param message - Error message.
 *
 * @returns Failure result.
 *
 * @example
 * const result = failureResult("failed");
 */
function failureResult(message: string): CommandResult {
    return {
        exitCode: EXIT_FAILURE,
        stderr: message,
        stdout: "",
    };
}

/**
 * Exits when a required command is unavailable.
 *
 * @param commands - Commands that must exist on `PATH`.
 *
 * @example
 * requireCommands(["op", "gh"]);
 */
function requireCommands(commands: Array<string>): void {
    const missing = commands.filter((command) => Bun.which(command) === null);
    const hasMissing = missing.length > 0;

    if (hasMissing) {
        const names = missing.map((command) => `\`${command}\``).join(", ");

        writeErrorReport({
            detail: "Install the missing tools and ensure they are on your `PATH`.",
            message: `Missing required commands: ${names}`,
        });

        process.exit(EXIT_FAILURE);
    }
}

/**
 * Runs a command and captures its streams.
 *
 * @param commandArguments - Command and arguments.
 * @param environment - Environment.
 * @param stdin - Standard input bytes.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runCaptured(["cat"], process.env, "hello");
 */
async function runCaptured(
    commandArguments: Array<string>,
    environment: Record<string, string | undefined>,
    stdin: "ignore" | Uint8Array,
): Promise<CommandResult> {
    const childProcess = Bun.spawn(commandArguments, {
        env: environment,
        stderr: "pipe",
        stdin,
        stdout: "pipe",
    });

    const stdoutResponse = new Response(childProcess.stdout);
    const stderrResponse = new Response(childProcess.stderr);
    const stdoutPromise = stdoutResponse.text();
    const stderrPromise = stderrResponse.text();
    const [exitCode, stdout, stderr] = await Promise.all([childProcess.exited, stdoutPromise, stderrPromise]);

    return {
        exitCode,
        stderr,
        stdout,
    };
}

/**
 * Runs a command and captures its output.
 *
 * @param options - Arguments, environment, and optional standard input.
 *
 * @returns Exit code, standard output, and standard error.
 *
 * @example
 * const result = await runCommand({ commandArguments: ["true"] });
 */
async function runCommand(options: CommandOptions): Promise<CommandResult> {
    const environment = options.environment ?? process.env;
    const command = options.commandArguments[0];
    const missingCommand = command === undefined;

    if (missingCommand) {
        return failureResult("No command provided.");
    }

    const path = environment.PATH;
    const hasPath = path !== undefined;
    const whichOptions = hasPath ? { PATH: path } : {};
    const executable = Bun.which(command, whichOptions) ?? command;
    const commandArguments = [executable, ...options.commandArguments.slice(1)];
    const interactive = options.interactive === true;

    try {
        return await executeCommand({
            commandArguments,
            environment,
            interactive,
            stdin: options.stdin,
        });
    } catch (error) {
        const message = errorMessage(error);

        return failureResult(message);
    }
}

/**
 * Runs a command with inherited terminal streams.
 *
 * @param commandArguments - Command and arguments.
 * @param environment - Environment.
 *
 * @returns Command result.
 *
 * @example
 * const result = await runInteractive(["true"], process.env);
 */
async function runInteractive(
    commandArguments: Array<string>,
    environment: Record<string, string | undefined>,
): Promise<CommandResult> {
    const childProcess = Bun.spawn(commandArguments, {
        env: environment,
        stderr: "inherit",
        stdin: "inherit",
        stdout: "inherit",
    });

    const exitCode = await childProcess.exited;

    return {
        exitCode,
        stderr: "",
        stdout: "",
    };
}

/**
 * Runs a command and exits when it fails.
 *
 * @param options - Arguments, environment, and optional standard input.
 *
 * @example
 * await runOrExit({ commandArguments: ["true"] });
 */
async function runOrExit(options: CommandOptions): Promise<void> {
    const result = await runCommand(options);
    const succeeded = result.exitCode === 0;

    if (succeeded) {
        return;
    }

    const message = result.stderr.trim();
    const hasMessage = message !== "";
    const reportMessage = hasMessage ? message : "Command failed.";
    writeErrorReport({ message: reportMessage });
    process.exit(EXIT_FAILURE);
}

interface CommandOptions {
    /** Arguments to execute. */
    commandArguments: Array<string>;
    /** Optional environment overrides. */
    environment?: Record<string, string | undefined>;
    /** Whether to inherit terminal input and output. */
    interactive?: boolean;
    /** Optional standard input. */
    stdin?: string;
}

interface CommandResult {
    /** Process exit code. */
    exitCode: number;
    /** Standard error output. */
    stderr: string;
    /** Standard output. */
    stdout: string;
}

interface ExecuteOptions {
    /** Resolved command and arguments. */
    commandArguments: Array<string>;
    /** Resolved environment. */
    environment: Record<string, string | undefined>;
    /** Whether to inherit terminal streams. */
    interactive: boolean;
    /** Optional standard input. */
    stdin: string | undefined;
}

export { requireCommands, runCommand, runOrExit };
