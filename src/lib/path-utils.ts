import path from 'node:path';

const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/;
const WSL_MOUNT_PATH = /^\/mnt\/([a-zA-Z])(?:\/|$)/;

export function isWslRuntime(): boolean {
  return process.platform === 'linux' && Boolean(process.env.WSL_DISTRO_NAME);
}

export function isWindowsPath(value: string): boolean {
  return WINDOWS_DRIVE_PATH.test(value.trim());
}

export function isWslMountPath(value: string): boolean {
  return WSL_MOUNT_PATH.test(value.trim());
}

export function isAbsolutePathLike(value: string): boolean {
  const trimmed = value.trim();
  return path.isAbsolute(trimmed) || isWindowsPath(trimmed);
}

export function normalizeWindowsPath(value: string): string {
  return value.trim().replace(/\//g, '\\');
}

export function toNativeFsPath(input: string): string {
  const trimmed = stripWrappingQuotes(input.trim());

  if (isWindowsPath(trimmed)) {
    if (process.platform === 'win32') {
      return path.win32.normalize(trimmed);
    }

    if (!isWslRuntime()) {
      throw new Error(
        `The runtime is not Windows/WSL, so Windows path "${trimmed}" cannot be used here.`,
      );
    }

    return windowsToWslPath(trimmed);
  }

  return path.resolve(trimmed);
}

export function toWindowsPath(input: string): string {
  const trimmed = stripWrappingQuotes(input.trim());

  if (isWindowsPath(trimmed)) {
    return normalizeWindowsPath(trimmed);
  }

  if (isWslMountPath(trimmed)) {
    return wslToWindowsPath(trimmed);
  }

  if (process.platform === 'win32') {
    return path.win32.normalize(path.resolve(trimmed));
  }

  throw new Error(
    `Path "${trimmed}" cannot be converted to a Windows path. Use a Windows path or a /mnt/<drive>/... path.`,
  );
}

export function ensureExtension(value: string, extension: string): string {
  const normalizedExtension = extension.startsWith('.') ? extension : `.${extension}`;
  return value.toLowerCase().endsWith(normalizedExtension.toLowerCase())
    ? value
    : `${value}${normalizedExtension}`;
}

export function resolveInsideRoot(root: string, candidate: string): string {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(root, candidate);

  if (
    resolvedCandidate !== resolvedRoot &&
    !resolvedCandidate.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    throw new Error(`Path "${candidate}" escapes the allowed root "${resolvedRoot}".`);
  }

  return resolvedCandidate;
}

export function toWindowsRelativePath(root: string, filePath: string, dropExtension = false): string {
  const resolvedRoot = path.resolve(root);
  const resolvedFile = path.resolve(filePath);

  if (
    resolvedFile !== resolvedRoot &&
    !resolvedFile.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    throw new Error(`Path "${resolvedFile}" is outside of "${resolvedRoot}".`);
  }

  let relative = path.relative(resolvedRoot, resolvedFile);
  if (dropExtension) {
    relative = relative.slice(0, relative.length - path.extname(relative).length);
  }

  return relative.split(path.sep).join('\\');
}

function stripWrappingQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}

function windowsToWslPath(value: string): string {
  const normalized = normalizeWindowsPath(value);
  const driveLetter = normalized[0].toLowerCase();
  const remainder = normalized.slice(2).replace(/\\/g, '/');
  return `/mnt/${driveLetter}${remainder}`;
}

function wslToWindowsPath(value: string): string {
  const trimmed = value.trim();
  const match = trimmed.match(WSL_MOUNT_PATH);

  if (!match) {
    throw new Error(`"${value}" is not a /mnt/<drive>/... path.`);
  }

  const driveLetter = match[1].toUpperCase();
  const remainder = trimmed.slice(match[0].length - 1).replace(/\//g, '\\');
  return `${driveLetter}:${remainder}`;
}

