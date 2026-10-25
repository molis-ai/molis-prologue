import { constants, closeSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync, type BigIntStats } from "node:fs";
import { isAbsolute } from "node:path";
import { createPrologueError, isPrologueError, type PrologueErrorCode } from "../../kernel/core/index.js";

export interface InspectionDirectory {
  readonly path: string;
  readonly identity: BigIntStats | undefined;
}

export function storageChanged(): never {
  throw createPrologueError("STORAGE_CONFLICT", "The store changed during verification.");
}

export function rootDirectory(root: string, allowMissing = false): InspectionDirectory {
  try {
    if (!isAbsolute(root)) throw new Error();
    const held = directoryIdentity(root);
    if (held.identity === undefined) {
      if (!allowMissing) throw new Error();
      return held;
    }
    const canonical = directoryIdentity(realpathSync(root));
    if (held.identity.dev !== canonical.identity?.dev || held.identity.ino !== canonical.identity.ino) storageChanged();
    return canonical;
  } catch (error) {
    if (isPrologueError(error)) throw error;
    throw createPrologueError("STORAGE_UNAVAILABLE", "Verification requires a safe absolute directory location.");
  }
}

export function directoryIdentity(path: string): InspectionDirectory {
  const identity = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (identity !== undefined && !identity.isDirectory()) throw new Error();
  return { path, identity };
}

function sameInode(a: BigIntStats, b: BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.mode === b.mode && a.nlink === b.nlink;
}

function sameFile(a: BigIntStats, b: BigIntStats | undefined): boolean {
  return b !== undefined && b.isFile() && sameInode(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

export function assertDirectories(directories: readonly InspectionDirectory[]): void {
  try {
    for (const held of directories) {
      const now = lstatSync(held.path, { bigint: true, throwIfNoEntry: false });
      if (held.identity === undefined ? now !== undefined : now === undefined || !now.isDirectory() || !sameInode(held.identity, now)) storageChanged();
    }
  } catch { storageChanged(); }
}

export function assertFileIdentity(path: string, identity: BigIntStats): void {
  try { if (!sameFile(identity, lstatSync(path, { bigint: true, throwIfNoEntry: false }))) storageChanged(); }
  catch { storageChanged(); }
}

/** Read only the checked inode, never a replacement symlink or a blocking special file. */
export function readInspectionFile(path: string, directories: readonly InspectionDirectory[], invalidCode: PrologueErrorCode,
  missingCode: PrologueErrorCode, expected?: BigIntStats): { bytes: Buffer; identity: BigIntStats } {
  assertDirectories(directories);
  let before: BigIntStats;
  try {
    const info = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (expected !== undefined && !sameFile(expected, info)) storageChanged();
    if (info === undefined) throw createPrologueError(missingCode, "A required inspection file is unavailable.");
    if (!info.isFile() || info.nlink !== 1n) throw new Error();
    before = info;
  } catch (error) {
    if (isPrologueError(error)) throw error;
    throw createPrologueError(invalidCode, "An inspection file is not a safe regular file.");
  }
  let fd: number | undefined, bytes: Buffer | undefined;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    if (!sameFile(before, fstatSync(fd, { bigint: true }))) storageChanged();
    assertDirectories(directories);
    bytes = readFileSync(fd);
    if (!sameFile(before, fstatSync(fd, { bigint: true }))) storageChanged();
    assertFileIdentity(path, before);
    assertDirectories(directories);
    return { bytes, identity: before };
  } catch (error) {
    bytes?.fill(0);
    if (isPrologueError(error)) throw error;
    assertFileIdentity(path, before);
    assertDirectories(directories);
    throw createPrologueError(invalidCode, "An inspection file could not be read safely.");
  } finally { if (fd !== undefined) closeSync(fd); }
}
