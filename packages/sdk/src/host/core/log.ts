import { createPrologueError } from "../../kernel/core/index.js";
import { windowsFileSegment } from "./workspace-path.js";

/** Name and optional application quota, frozen when a handle is opened. */
export function logPolicy({name, maxRecordBytes}: { readonly name: string; readonly maxRecordBytes?: number }) {
  if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(name) || !windowsFileSegment(`${name}.log`)) {
    throw createPrologueError("STORAGE_KEY_INVALID", "A log name must be one safe file segment.");
  }
  if (maxRecordBytes !== undefined && (!Number.isSafeInteger(maxRecordBytes) || maxRecordBytes < 0)) {
    throw createPrologueError("STORAGE_KEY_INVALID", "The record quota must be a nonnegative integer.");
  }
  return (bytes: Uint8Array): void => {
    if (maxRecordBytes !== undefined && bytes.byteLength > maxRecordBytes) {
      throw createPrologueError("STORAGE_QUOTA_EXCEEDED", "The log record exceeds the requested quota.");
    }
  };
}