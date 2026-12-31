const DECIMAL_RADIX = 10;
const DESKTOP_PROFILE = "desktop";
const DISK_DEVICE_TYPE = "disk";
const DISK_SELECTION_OFFSET = 1;
const ESP_FILESYSTEM_LABEL = "boot";
const ESP_PARTITION_NAME = "ESP";
const ESP_PARTITION_NUMBER = 1;
const ESP_PARTITION_SIZE = "+1G";
const ESP_PARTITION_TYPE = "EF00";
const ROOT_FILESYSTEM_LABEL = "nixos";
const ROOT_PARTITION_NAME = "nixos";
const ROOT_PARTITION_NUMBER = 2;
const ROOT_PARTITION_TYPE = "8300";
const SERVER_PROFILE = "server";
const PROFILE_SET = new Set([DESKTOP_PROFILE, SERVER_PROFILE]);
const TRAILING_DIGIT_PATTERN = /\d$/u;

/**
 * Converts a JSON value into a record.
 *
 * @param value - Parsed JSON value.
 *
 * @returns Record value or an empty object.
 *
 * @example
 * const record = asRecord(value);
 */
function asRecord(value: unknown): Record<string, unknown> {
    const record = isRecord(value);

    if (record) {
        return value;
    }

    return {};
}

/**
 * Builds filesystem formatting commands for a disk.
 *
 * @param diskPath - Disk device path.
 *
 * @returns Commands that format the ESP and root partitions.
 *
 * @example
 * const commands = formatCommandArguments("/dev/sda");
 */
function formatCommandArguments(diskPath: string): Array<Array<string>> {
    const paths = partitionPaths(diskPath);

    return [
        ["mkfs.fat", "-F", "32", "-n", ESP_FILESYSTEM_LABEL, paths.esp],
        ["mkfs.ext4", "-F", "-L", ROOT_FILESYSTEM_LABEL, paths.root],
    ];
}

/**
 * Checks whether a value is a supported profile.
 *
 * @param value - Candidate profile name.
 *
 * @returns True when the value is a profile.
 *
 * @example
 * const valid = isProfile("desktop");
 */
function isProfile(value: string): value is Profile {
    return PROFILE_SET.has(value);
}

/**
 * Checks whether a value is a plain record.
 *
 * @param value - Value to inspect.
 *
 * @returns True when the value is a plain object.
 *
 * @example
 * const record = isRecord(value);
 */
function isRecord(value: unknown): value is Record<string, unknown> {
    const object = typeof value === "object";
    const present = value !== null;
    const notArray = !Array.isArray(value);

    return object && present && notArray;
}

/**
 * Parses `lsblk` JSON output into disk entries.
 *
 * @param text - JSON output from `lsblk`.
 *
 * @returns Disk entries reported by `lsblk`.
 *
 * @example
 * const disks = parseBlockDevices(text);
 */
function parseBlockDevices(text: string): Array<Disk> {
    const parsed = parseJson(text);
    const record = asRecord(parsed);
    const devices = record.blockdevices;
    const array = Array.isArray(devices);
    const list = array ? devices : [];
    const disks = list.flatMap((device: unknown) => toDisks(device));

    return disks;
}

/**
 * Parses a one-based disk selection.
 *
 * @param options - Available disks and raw input.
 *
 * @returns Selected disk, or undefined when the input is invalid.
 *
 * @example
 * const disk = parseDiskChoice({ disks, input: "1" });
 */
function parseDiskChoice(options: DiskSelectionOptions): Disk | undefined {
    const input = options.input.trim();
    const number = Number.parseInt(input, DECIMAL_RADIX);
    const canonical = String(number) === input;
    const index = number - DISK_SELECTION_OFFSET;
    const inRange = index >= 0 && index < options.disks.length;
    const valid = canonical && inRange;
    const invalid = !valid;

    if (invalid) {
        return undefined;
    }

    return options.disks[index];
}

/**
 * Parses JSON text.
 *
 * @param text - JSON text.
 *
 * @returns Parsed value, or undefined.
 *
 * @example
 * const value = parseJson("{}");
 */
function parseJson(text: string): unknown {
    try {
        const parsed: unknown = JSON.parse(text);

        return parsed;
    } catch {
        return undefined;
    }
}

/**
 * Builds `sgdisk` commands for the target disk.
 *
 * @param diskPath - Disk device path.
 *
 * @returns Commands that wipe and partition the disk.
 *
 * @example
 * const commands = partitionCommandArguments("/dev/sda");
 */
function partitionCommandArguments(diskPath: string): Array<Array<string>> {
    return [
        ["sgdisk", "--zap-all", diskPath],
        [
            "sgdisk",
            `--new=${ESP_PARTITION_NUMBER}:0:${ESP_PARTITION_SIZE}`,
            `--typecode=${ESP_PARTITION_NUMBER}:${ESP_PARTITION_TYPE}`,
            `--change-name=${ESP_PARTITION_NUMBER}:${ESP_PARTITION_NAME}`,
            diskPath,
        ],
        [
            "sgdisk",
            `--new=${ROOT_PARTITION_NUMBER}:0:0`,
            `--typecode=${ROOT_PARTITION_NUMBER}:${ROOT_PARTITION_TYPE}`,
            `--change-name=${ROOT_PARTITION_NUMBER}:${ROOT_PARTITION_NAME}`,
            diskPath,
        ],
    ];
}

/**
 * Builds a partition device path.
 *
 * @param diskPath - Disk device path.
 * @param partitionNumber - Partition number.
 *
 * @returns Partition device path.
 *
 * @example
 * const path = partitionPath("/dev/nvme0n1", 1);
 */
function partitionPath(diskPath: string, partitionNumber: number): string {
    const endsWithDigit = TRAILING_DIGIT_PATTERN.test(diskPath);

    if (endsWithDigit) {
        return `${diskPath}p${partitionNumber}`;
    }

    return `${diskPath}${partitionNumber}`;
}

/**
 * Builds the ESP and root partition paths.
 *
 * @param diskPath - Disk device path.
 *
 * @returns Partition device paths.
 *
 * @example
 * const paths = partitionPaths("/dev/sda");
 */
function partitionPaths(diskPath: string): PartitionPaths {
    return {
        esp: partitionPath(diskPath, ESP_PARTITION_NUMBER),
        root: partitionPath(diskPath, ROOT_PARTITION_NUMBER),
    };
}

/**
 * Reads a string field from a record.
 *
 * @param record - Source record.
 * @param key - Field name.
 *
 * @returns Field value, or an empty string.
 *
 * @example
 * const name = stringField(record, "name");
 */
function stringField(record: Record<string, unknown>, key: string): string {
    const value = record[key];
    const isString = typeof value === "string";

    if (isString) {
        return value;
    }

    return "";
}

/**
 * Converts an `lsblk` device entry into disk entries.
 *
 * @param value - Device record.
 *
 * @returns Disk entry, or an empty list for non-disk devices.
 *
 * @example
 * const disks = toDisks(device);
 */
function toDisks(value: unknown): Array<Disk> {
    const record = asRecord(value);
    const name = stringField(record, "name");
    const type = stringField(record, "type");
    const isDisk = type === DISK_DEVICE_TYPE;
    const named = name !== "";
    const valid = isDisk && named;
    const invalid = !valid;

    if (invalid) {
        return [];
    }

    return [
        {
            model: stringField(record, "model").trim(),
            path: `/dev/${name}`,
            size: stringField(record, "size"),
            transport: stringField(record, "tran").trim(),
        },
    ];
}

interface Disk {
    /** Device model. */
    model: string;
    /** Device path under `/dev`. */
    path: string;
    /** Human-readable size. */
    size: string;
    /** Device transport, when reported. */
    transport: string;
}

interface DiskSelectionOptions {
    /** Available disks. */
    disks: Array<Disk>;
    /** Raw user input. */
    input: string;
}

interface PartitionPaths {
    /** EFI system partition path. */
    esp: string;
    /** Root filesystem partition path. */
    root: string;
}

type Profile = "desktop" | "server";

export {
    formatCommandArguments,
    isProfile,
    parseBlockDevices,
    parseDiskChoice,
    partitionCommandArguments,
    partitionPath,
    partitionPaths,
};
export type { Disk, Profile };
