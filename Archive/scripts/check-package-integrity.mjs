#!/usr/bin/env node
/**
 * Closed, read-only package-integrity gate for ITEM-01 / CTR-ITEM-01-003.
 *
 * The scanner intentionally has no package-manager, network, extraction, or
 * environment override path. It consumes one external gzip/USTAR file and
 * returns only stable, redacted findings.
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import { dirname, isAbsolute, parse as parsePath, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

/**
 * @typedef {"input" | "package-truth" | "dependency-policy" | "vendor-ledger" | "gzip" | "tar" | "package-manifest" | "scan" | "input-window"} CauseRef
 * @typedef {{ tarballPath: string, dependencyPolicyPath: string, vendorRegistryPath: string }} InspectInput
 * @typedef {{ path: string, dev: bigint, ino: bigint, mode: bigint, size: bigint, mtimeNs: bigint, ctimeNs: bigint, leaf: boolean }} PathSnapshot
 * @typedef {{ path: string, causeRef: CauseRef, maximumBytes: number, components: readonly PathSnapshot[], leaf: PathSnapshot, bytes: Buffer, digest: string }} InputRecord
 * @typedef {{ path: string, dev: bigint, ino: bigint, mode: bigint, size: bigint, mtimeNs: bigint, ctimeNs: bigint, leaf: false }} RootSnapshot
 * @typedef {{ root: string, rootState: RootSnapshot, packageTruth: InputRecord, policy: InputRecord, vendor: InputRecord, tarball: InputRecord }} InputState
 * @typedef {{ path: string, size: number, typeByte: number }} ParsedTarHeader
 * @typedef {{ type: "file" | "dir", bytes: Buffer }} MaterializedEntry
 * @typedef {Map<string, MaterializedEntry>} MaterializedEntries
 * @typedef {{ path?: string, size?: number, mtime?: true }} PaxOverrides
 * @typedef {null | boolean | string | number | readonly unknown[] | Record<string, unknown>} JsonValue
 * @typedef {{ ruleId: string, relativeRef: string, contentDigest: string }} PackageFinding
 * @typedef {{ schemaVersion: 1, tarballDigest: string, passed: boolean, truncated: boolean, findings: readonly PackageFinding[] }} PackageReport
 */

const TAR_BLOCK_BYTES = 512;
const MAX_COMPRESSED_BYTES = 67_174_400;
const MAX_TAR_BYTES = 67_108_864;
const MAX_TAR_HEADERS = 10_000;
const MAX_FINDINGS = 200;
const MAX_PACKAGE_MANIFEST_BYTES = 1_048_576;
const POLICY_TEXT = "{\n  \"schemaVersion\": 1,\n  \"allowedDependencies\": {\n    \"@tauri-apps/api\": \"2.11.1\"\n  }\n}\n";
const POLICY_BYTES = Buffer.from(POLICY_TEXT, "utf8");
const POLICY_SHA = "c30409b37a2c472606d364ed67e71559437b42813f1c70cef9fd0cd6a752d504";
const VENDOR_SHA = "a3925142b691113c2f6cc33859218e76a5de348eb7106490697e2bdddab792ef";
const VENDOR_BYTES = 3552;
const MODULE_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT_LITERAL = resolve(MODULE_DIRECTORY, "..");
const PACKAGE_TRUTH_RELATIVE = "packages/sdk/package.json";
const POLICY_RELATIVE = "packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json";
const VENDOR_RELATIVE = "docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md";
const STRICT_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const EXPECTED_INPUT_KEYS = ["dependencyPolicyPath", "tarballPath", "vendorRegistryPath"];
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const FORBIDDEN_SEGMENTS = new Set(["test", "tests", "__tests__", "fixture", "fixtures", "coverage", "node_modules", ".git"]);
const LOCKFILE_BASENAMES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock", "cargo.lock", "npm-shrinkwrap.json"]);
const SECRET_PEM_HEADERS = [
  "-----BEGIN PRIVATE KEY-----",
  "-----BEGIN RSA PRIVATE KEY-----",
  "-----BEGIN EC PRIVATE KEY-----",
  "-----BEGIN DSA PRIVATE KEY-----",
  "-----BEGIN OPENSSH PRIVATE KEY-----",
];
const GZIP_CRC_TABLE = makeCrcTable();
/** @type {WeakMap<Error, CauseRef>} */
const ISSUED_ERRORS = new WeakMap();

export class IntegrityError extends Error {
  /** @param {unknown} causeRef */
  constructor(causeRef) {
    super("SCANNER_UNAVAILABLE");
    Object.defineProperty(this, "name", { configurable: true, enumerable: false, value: "IntegrityError", writable: true });
    Object.defineProperty(this, "stack", { configurable: true, enumerable: false, value: "IntegrityError: SCANNER_UNAVAILABLE", writable: true });
    Object.defineProperty(this, "code", { configurable: true, enumerable: true, value: "SCANNER_UNAVAILABLE", writable: false });
    Object.defineProperty(this, "causeRef", { configurable: true, enumerable: true, value: normalizeCauseRef(causeRef), writable: false });
    Object.defineProperty(this, "retryable", { configurable: true, enumerable: true, value: false, writable: false });
  }
}

/** @param {unknown} causeRef @returns {IntegrityError} */
function issueInternalError(causeRef) {
  const normalized = normalizeCauseRef(causeRef);
  const error = new IntegrityError(normalized);
  ISSUED_ERRORS.set(error, normalized);
  return error;
}

/** @param {unknown} error @param {CauseRef} fallback @returns {CauseRef} */
function internalErrorCause(error, fallback) {
  if ((typeof error === "object" && error !== null) || typeof error === "function") {
    const issuedCause = ISSUED_ERRORS.get(/** @type {Error} */ (error));
    if (issuedCause !== undefined) {
      return issuedCause;
    }
  }
  return fallback;
}

/** @param {unknown} error @param {CauseRef} fallback @returns {IntegrityError} */
function reissueInternalError(error, fallback) {
  return issueInternalError(internalErrorCause(error, fallback));
}

/** @param {unknown} input @returns {Promise<Readonly<PackageReport>>} */
export async function inspectPackage(input) {
  try {
    const normalizedInput = validateInspectInput(input);
    const state = await loadInputState(normalizedInput);
    const archive = assertSingleGzipMember(state.tarball.bytes);
    const entries = parseTarArchive(archive);
    const packageTruth = assertCurrentPackageTruth(state.packageTruth.bytes);
    const policy = validateDependencyPolicy(state.policy.bytes);
    const approvedVendorRefs = parseApprovedVendorRows(state.vendor.bytes);
    const first = buildCanonicalReport(entries, state.tarball.digest, packageTruth, policy, approvedVendorRefs);
    const second = buildCanonicalReport(entries, state.tarball.digest, packageTruth, policy, approvedVendorRefs);
    if (canonicalJson(first) !== canonicalJson(second)) {
      unavailable("scan");
    }
    await verifyInputWindow(state);
    return deepFreeze(copyReport(first));
  } catch (error) {
    throw new IntegrityError(internalErrorCause(error, "scan"));
  }
}

/** @param {unknown} value @returns {CauseRef} */
function normalizeCauseRef(value) {
  /** @type {Set<CauseRef>} */
  const allowed = new Set(["input", "package-truth", "dependency-policy", "vendor-ledger", "gzip", "tar", "package-manifest", "scan", "input-window"]);
  return typeof value === "string" && allowed.has(/** @type {CauseRef} */ (value)) ? /** @type {CauseRef} */ (value) : "scan";
}

/** @param {unknown} causeRef @returns {never} */
function unavailable(causeRef) {
  throw issueInternalError(causeRef);
}

/** @param {string | NodeJS.ArrayBufferView} value @returns {string} */
function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

/** @param {string | NodeJS.ArrayBufferView} value @returns {string} */
function sha256Ref(value) {
  return "sha256:" + sha256Hex(value);
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainDataObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** @param {unknown} input @returns {Readonly<InspectInput>} */
function validateInspectInput(input) {
  try {
    if (!isPlainDataObject(input)) {
      unavailable("input");
    }
    const firstKeys = Reflect.ownKeys(input);
    if (firstKeys.length !== EXPECTED_INPUT_KEYS.length || firstKeys.some((key) => typeof key !== "string")) {
      unavailable("input");
    }
    const sortedKeys = firstKeys.slice().sort();
    if (sortedKeys.some((key, index) => key !== EXPECTED_INPUT_KEYS[index])) {
      unavailable("input");
    }
    const descriptors = Object.getOwnPropertyDescriptors(input);
    /** @type {Record<string, string>} */
    const result = Object.create(null);
    for (const key of EXPECTED_INPUT_KEYS) {
      const descriptor = descriptors[key];
      if (!descriptor || descriptor.enumerable !== true || !Object.hasOwn(descriptor, "value") || Object.hasOwn(descriptor, "get") || Object.hasOwn(descriptor, "set")) {
        unavailable("input");
      }
      if (typeof descriptor.value !== "string" || descriptor.value.length === 0) {
        unavailable("input");
      }
      result[key] = descriptor.value;
    }
    const finalKeys = Reflect.ownKeys(input);
    if (finalKeys.length !== firstKeys.length || finalKeys.some((key, index) => key !== firstKeys[index])) {
      unavailable("input");
    }
    return Object.freeze(/** @type {InspectInput} */ (result));
  } catch (error) {
    throw reissueInternalError(error, "input");
  }
}

/** @param {Readonly<InspectInput>} input @returns {Promise<Readonly<InputState>>} */
async function loadInputState(input) {
  const rootState = await guarded("input", async () => {
    const realRoot = await fs.realpath(REPOSITORY_ROOT_LITERAL);
    if (realRoot !== REPOSITORY_ROOT_LITERAL) {
      unavailable("input");
    }
    const rootStat = await fs.lstat(realRoot, { bigint: true });
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      unavailable("input");
    }
    return Object.freeze({ path: realRoot, dev: rootStat.dev, ino: rootStat.ino, mode: rootStat.mode, size: rootStat.size, mtimeNs: rootStat.mtimeNs, ctimeNs: rootStat.ctimeNs, leaf: false });
  });
  const root = rootState.path;

  const expectedPackage = resolve(root, PACKAGE_TRUTH_RELATIVE);
  const expectedPolicy = resolve(root, POLICY_RELATIVE);
  const expectedVendor = resolve(root, VENDOR_RELATIVE);
  if (input.dependencyPolicyPath !== expectedPolicy || input.vendorRegistryPath !== expectedVendor) {
    unavailable("input");
  }

  const packageTruth = await captureInput(expectedPackage, root, "package-truth", MAX_PACKAGE_MANIFEST_BYTES, true);
  const policy = await captureInput(input.dependencyPolicyPath, root, "dependency-policy", POLICY_BYTES.length, true);
  const vendor = await captureInput(input.vendorRegistryPath, root, "vendor-ledger", VENDOR_BYTES, true);
  const tarball = await captureInput(input.tarballPath, root, "input", MAX_COMPRESSED_BYTES, false);

  /** @type {readonly InputRecord[]} */
  const all = [packageTruth, policy, vendor, tarball];
  for (let left = 0; left < all.length; left += 1) {
    for (let right = left + 1; right < all.length; right += 1) {
      const leftRecord = all[left];
      const rightRecord = all[right];
      if (leftRecord === undefined || rightRecord === undefined || sameIdentity(leftRecord.leaf, rightRecord.leaf)) {
        unavailable("input");
      }
    }
  }

  if (policy.bytes.length !== POLICY_BYTES.length || !policy.bytes.equals(POLICY_BYTES) || sha256Hex(policy.bytes) !== POLICY_SHA) {
    unavailable("dependency-policy");
  }
  if (vendor.bytes.length !== VENDOR_BYTES || sha256Hex(vendor.bytes) !== VENDOR_SHA) {
    unavailable("vendor-ledger");
  }

  return Object.freeze({ root, rootState, packageTruth, policy, vendor, tarball });
}

/**
 * @param {string} candidatePath
 * @param {string} root
 * @param {CauseRef} causeRef
 * @param {number} maximumBytes
 * @param {boolean} mustBeInsideRoot
 * @returns {Promise<Readonly<InputRecord>>}
 */
async function captureInput(candidatePath, root, causeRef, maximumBytes, mustBeInsideRoot) {
  return guarded(causeRef, async () => {
    if (typeof candidatePath !== "string" || candidatePath.length === 0 || candidatePath.includes("\0") || !isAbsolute(candidatePath) || resolve(candidatePath) !== candidatePath) {
      unavailable(causeRef === "input" ? "input" : causeRef);
    }
    if (!mustBeInsideRoot && !candidatePath.endsWith(".tgz")) {
      unavailable("input");
    }
    const realPath = await fs.realpath(candidatePath);
    if (realPath !== candidatePath) {
      unavailable(causeRef === "input" ? "input" : causeRef);
    }
    const insideRoot = isWithin(root, candidatePath);
    if (mustBeInsideRoot ? !insideRoot : insideRoot) {
      unavailable("input");
    }
    const components = await snapshotComponents(candidatePath, causeRef);
    const leaf = components.at(-1);
    if (!leaf || leaf.leaf !== true || leaf.size > BigInt(maximumBytes)) {
      unavailable(causeRef);
    }
    const bytes = await readBoundLeaf(candidatePath, leaf, maximumBytes, causeRef);
    if (BigInt(bytes.length) !== leaf.size) {
      unavailable(causeRef);
    }
    const afterPath = await fs.realpath(candidatePath);
    if (afterPath !== candidatePath) {
      unavailable(causeRef === "input" ? "input" : causeRef);
    }
    const afterComponents = await snapshotComponents(candidatePath, causeRef);
    if (!sameComponentList(afterComponents, components)) {
      unavailable(causeRef);
    }
    return Object.freeze({ path: candidatePath, causeRef, maximumBytes, components, leaf, bytes: Buffer.from(bytes), digest: sha256Ref(bytes) });
  });
}

/** @param {string} root @param {string} candidate @returns {boolean} */
function isWithin(root, candidate) {
  const pathRelative = relative(root, candidate);
  return pathRelative === "" || (!pathRelative.startsWith(".." + sep) && pathRelative !== ".." && !isAbsolute(pathRelative));
}

/** @param {string} candidatePath @param {CauseRef} causeRef @returns {Promise<readonly Readonly<PathSnapshot>[]>} */
async function snapshotComponents(candidatePath, causeRef) {
  const parsed = parsePath(candidatePath);
  const segments = candidatePath.slice(parsed.root.length).split(sep).filter(Boolean);
  /** @type {Readonly<PathSnapshot>[]} */
  const paths = [];
  let current = parsed.root;
  if (segments.length === 0) {
    unavailable(causeRef);
  }
  const filesystemRoot = await fs.lstat(parsed.root, { bigint: true });
  if (filesystemRoot.isSymbolicLink() || !filesystemRoot.isDirectory()) {
    unavailable(causeRef);
  }
  paths.push(Object.freeze({ path: parsed.root, dev: filesystemRoot.dev, ino: filesystemRoot.ino, mode: filesystemRoot.mode, size: filesystemRoot.size, mtimeNs: filesystemRoot.mtimeNs, ctimeNs: filesystemRoot.ctimeNs, leaf: false }));
  for (let index = 0; index < segments.length; index += 1) {
    current = current === parsed.root ? current + segments[index] : current + sep + segments[index];
    const stat = await fs.lstat(current, { bigint: true });
    if (stat.isSymbolicLink()) {
      unavailable(causeRef);
    }
    const leaf = index === segments.length - 1;
    if (leaf ? !stat.isFile() : !stat.isDirectory()) {
      unavailable(causeRef);
    }
    paths.push(Object.freeze({ path: current, dev: stat.dev, ino: stat.ino, mode: stat.mode, size: stat.size, mtimeNs: stat.mtimeNs, ctimeNs: stat.ctimeNs, leaf }));
  }
  return Object.freeze(paths);
}

/** @param {PathSnapshot} left @param {PathSnapshot} right @returns {boolean} */
function sameIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}

/** @param {PathSnapshot} left @param {PathSnapshot} right @returns {boolean} */
function sameComponent(left, right) {
  if (left.path !== right.path || left.leaf !== right.leaf) {
    return false;
  }
  if (left.leaf === true) {
    return left.dev === right.dev
      && left.ino === right.ino
      && left.mode === right.mode
      && left.size === right.size
      && left.mtimeNs === right.mtimeNs
      && left.ctimeNs === right.ctimeNs;
  }
  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode;
}

/** @param {readonly Readonly<PathSnapshot>[]} left @param {readonly Readonly<PathSnapshot>[]} right @returns {boolean} */
function sameComponentList(left, right) {
  return left.length === right.length && left.every((entry, index) => {
    const previous = right[index];
    return previous !== undefined && sameComponent(entry, previous);
  });
}

/** @param {PathSnapshot} leaf @param {{ isFile: () => boolean, isSymbolicLink: () => boolean, dev: bigint, ino: bigint, mode: bigint, size: bigint, mtimeNs: bigint, ctimeNs: bigint }} stat @returns {boolean} */
function sameLeafStat(leaf, stat) {
  return leaf.leaf === true
    && stat.isFile() === true
    && stat.isSymbolicLink() === false
    && leaf.dev === stat.dev
    && leaf.ino === stat.ino
    && leaf.mode === stat.mode
    && leaf.size === stat.size
    && leaf.mtimeNs === stat.mtimeNs
    && leaf.ctimeNs === stat.ctimeNs;
}

/**
 * @param {string} candidatePath
 * @param {PathSnapshot} capturedLeaf
 * @param {number} maximumBytes
 * @param {CauseRef} causeRef
 * @returns {Promise<Buffer>}
 */
async function readBoundLeaf(candidatePath, capturedLeaf, maximumBytes, causeRef) {
  let handle;
  try {
    handle = await fs.open(candidatePath, "r");
    const pre = await handle.stat({ bigint: true });
    if (!sameLeafStat(capturedLeaf, pre) || pre.size > BigInt(maximumBytes) || pre.size > BigInt(Number.MAX_SAFE_INTEGER)) {
      unavailable(causeRef);
    }
    const declared = Number(pre.size);
    const bytes = Buffer.alloc(declared);
    let offset = 0;
    while (offset < declared) {
      const result = await handle.read(bytes, offset, declared - offset, offset);
      if (!Number.isInteger(result.bytesRead) || result.bytesRead <= 0) {
        unavailable(causeRef);
      }
      offset += result.bytesRead;
      if (offset > declared) {
        unavailable(causeRef);
      }
    }
    const probe = Buffer.alloc(1);
    const eof = await handle.read(probe, 0, 1, declared);
    if (eof.bytesRead !== 0) {
      unavailable(causeRef);
    }
    const post = await handle.stat({ bigint: true });
    if (!sameLeafStat(capturedLeaf, post)) {
      unavailable(causeRef);
    }
    const toClose = handle;
    handle = undefined;
    await toClose.close();
    return bytes;
  } catch (error) {
    if (handle !== undefined) {
      try {
        await handle.close();
      } catch (closeError) {
        throw reissueInternalError(closeError, causeRef);
      }
    }
    throw reissueInternalError(error, causeRef);
  }
}

/**
 * @template T
 * @param {CauseRef} causeRef
 * @param {() => Promise<T>} action
 * @returns {Promise<T>}
 */
async function guarded(causeRef, action) {
  try {
    return await action();
  } catch (error) {
    throw reissueInternalError(error, causeRef);
  }
}

/** @param {Readonly<InputState>} state @returns {Promise<void>} */
async function verifyInputWindow(state) {
  await guarded("input-window", async () => {
    const rootNow = await fs.realpath(REPOSITORY_ROOT_LITERAL);
    if (rootNow !== state.root) {
      unavailable("input-window");
    }
    const rootStat = await fs.lstat(rootNow, { bigint: true });
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      unavailable("input-window");
    }
    const rootNowSnapshot = Object.freeze({
      path: rootNow,
      dev: rootStat.dev,
      ino: rootStat.ino,
      mode: rootStat.mode,
      size: rootStat.size,
      mtimeNs: rootStat.mtimeNs,
      ctimeNs: rootStat.ctimeNs,
      leaf: false,
    });
    if (!sameComponent(rootNowSnapshot, state.rootState)) {
      unavailable("input-window");
    }
    const records = [state.packageTruth, state.policy, state.vendor, state.tarball];
    for (const record of records) {
      const laterReal = await fs.realpath(record.path);
      if (laterReal !== record.path) {
        unavailable("input-window");
      }
      const later = await snapshotComponents(record.path, "input-window");
      if (!sameComponentList(later, record.components)) {
        unavailable("input-window");
      }
      const bytes = await readBoundLeaf(record.path, record.leaf, record.maximumBytes, "input-window");
      if (!bytes.equals(record.bytes) || sha256Ref(bytes) !== record.digest) {
        unavailable("input-window");
      }
      const afterReal = await fs.realpath(record.path);
      if (afterReal !== record.path) {
        unavailable("input-window");
      }
      const afterRead = await snapshotComponents(record.path, "input-window");
      if (!sameComponentList(afterRead, record.components)) {
        unavailable("input-window");
      }
    }
  });
}

/** @param {Buffer} input @returns {Buffer} */
function assertSingleGzipMember(input) {
  try {
    if (!Buffer.isBuffer(input) || input.length < 18) {
      unavailable("gzip");
    }
    if (input[0] !== 0x1f || input[1] !== 0x8b || input[2] !== 8 || input[3] !== 0) {
      unavailable("gzip");
    }
    const mtime = input.readUInt32LE(4);
    if (mtime !== 0 || ![0, 2, 4].includes(input[8] ?? -1) || ![0, 3, 255].includes(input[9] ?? -1)) {
      unavailable("gzip");
    }
    const envelope = input.subarray(10);
    const inflated = /** @type {{ buffer: Buffer, engine: { bytesWritten: number } }} */ (
      /** @type {unknown} */ (inflateRawSync(envelope, { info: true, maxOutputLength: MAX_TAR_BYTES }))
    );
    if (!inflated || !Buffer.isBuffer(inflated.buffer) || !inflated.engine || !Number.isSafeInteger(inflated.engine.bytesWritten)) {
      unavailable("gzip");
    }
    const consumed = inflated.engine.bytesWritten;
    const trailerOffset = 10 + consumed;
    if (consumed <= 0 || trailerOffset + 8 !== input.length) {
      unavailable("gzip");
    }
    const expectedCrc = input.readUInt32LE(trailerOffset);
    const expectedSize = input.readUInt32LE(trailerOffset + 4);
    if (crc32(inflated.buffer) !== expectedCrc || (inflated.buffer.length >>> 0) !== expectedSize || inflated.buffer.length > MAX_TAR_BYTES || inflated.buffer.length % TAR_BLOCK_BYTES !== 0) {
      unavailable("gzip");
    }
    return Buffer.from(inflated.buffer);
  } catch (error) {
    throw reissueInternalError(error, "gzip");
  }
}

/** @returns {Uint32Array} */
function makeCrcTable() {
  const table = new Uint32Array(256);
  for (let value = 0; value < 256; value += 1) {
    let current = value;
    for (let bit = 0; bit < 8; bit += 1) {
      current = (current >>> 1) ^ ((current & 1) === 1 ? 0xedb88320 : 0);
    }
    table[value] = current >>> 0;
  }
  return table;
}

/** @param {Buffer} bytes @returns {number} */
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = (GZIP_CRC_TABLE[(crc ^ (bytes[index] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** @param {Buffer} bytes @returns {MaterializedEntries} */
function parseTarArchive(bytes) {
  try {
    /** @type {MaterializedEntries} */
    const entries = new Map();
    /** @type {Set<string>} */
    const paxCarriers = new Set();
    /** @type {Readonly<PaxOverrides> | null} */
    let pendingPax = null;
    let cursor = 0;
    let headers = 0;
    while (cursor < bytes.length) {
      const block = bytes.subarray(cursor, cursor + TAR_BLOCK_BYTES);
      if (isZeroBlock(block)) {
        if (cursor + TAR_BLOCK_BYTES >= bytes.length || !isZeroBlock(bytes.subarray(cursor + TAR_BLOCK_BYTES, cursor + (TAR_BLOCK_BYTES * 2)))) {
          unavailable("tar");
        }
        for (let tail = cursor; tail < bytes.length; tail += TAR_BLOCK_BYTES) {
          if (!isZeroBlock(bytes.subarray(tail, tail + TAR_BLOCK_BYTES))) {
            unavailable("tar");
          }
        }
        if (pendingPax) {
          unavailable("tar");
        }
        if (entries.get("package/package.json")?.type !== "file") {
          unavailable("tar");
        }
        return entries;
      }
      headers += 1;
      if (headers > MAX_TAR_HEADERS) {
        unavailable("tar");
      }
      const header = validateTarHeader(block);
      const normalizedType = validateTarType(header);
      cursor += TAR_BLOCK_BYTES;
      const padded = paddedSize(header.size);
      if (header.size > bytes.length - cursor || padded > bytes.length - cursor) {
        unavailable("tar");
      }
      const body = bytes.subarray(cursor, cursor + header.size);
      for (let padding = cursor + header.size; padding < cursor + padded; padding += 1) {
        if (bytes[padding] !== 0) {
          unavailable("tar");
        }
      }
      cursor += padded;

      if (normalizedType === "pax") {
        if (pendingPax) {
          unavailable("tar");
        }
        validatePaxCarrier(header.path);
        if (paxCarriers.has(header.path)) {
          unavailable("tar");
        }
        paxCarriers.add(header.path);
        pendingPax = applyLocalPax(body);
        continue;
      }

      let resolvedPath = header.path;
      if (pendingPax) {
        if (pendingPax.path !== undefined) {
          resolvedPath = pendingPax.path;
        }
        if (pendingPax.size !== undefined && pendingPax.size !== header.size) {
          unavailable("tar");
        }
        pendingPax = null;
      }
      const normalizedPath = validateResolvedPath(resolvedPath, normalizedType);
      assertNoDuplicateEntry(entries, normalizedPath, normalizedType);
      if (normalizedType === "file") {
        entries.set(normalizedPath, Object.freeze({ type: "file", bytes: Buffer.from(body) }));
      } else {
        entries.set(normalizedPath, Object.freeze({ type: "dir", bytes: Buffer.alloc(0) }));
      }
    }
    unavailable("tar");
  } catch (error) {
    throw reissueInternalError(error, "tar");
  }
}

/** @param {Buffer} block @returns {boolean} */
function isZeroBlock(block) {
  if (block.length !== TAR_BLOCK_BYTES) {
    return false;
  }
  for (let index = 0; index < block.length; index += 1) {
    if (block[index] !== 0) {
      return false;
    }
  }
  return true;
}

/** @param {number} size @returns {number} */
function paddedSize(size) {
  if (!Number.isSafeInteger(size) || size < 0) {
    unavailable("tar");
  }
  return Math.ceil(size / TAR_BLOCK_BYTES) * TAR_BLOCK_BYTES;
}

/** @param {Buffer} header @returns {Readonly<ParsedTarHeader>} */
function validateTarHeader(header) {
  if (header.length !== TAR_BLOCK_BYTES || header.toString("ascii", 257, 263) !== "ustar\0" || header.toString("ascii", 263, 265) !== "00") {
    unavailable("tar");
  }
  const checksum = readTarOctal(header, 148, 8, false);
  let actualChecksum = 0;
  for (let offset = 0; offset < TAR_BLOCK_BYTES; offset += 1) {
    actualChecksum += offset >= 148 && offset < 156 ? 32 : (header[offset] ?? 0);
  }
  if (checksum !== actualChecksum) {
    unavailable("tar");
  }
  const size = readTarOctal(header, 124, 12, false);
  readTarOctal(header, 100, 8, false);
  readTarOctal(header, 108, 8, false);
  readTarOctal(header, 116, 8, false);
  readTarOctal(header, 136, 12, false);
  if (readTarOctal(header, 329, 8, true) !== 0 || readTarOctal(header, 337, 8, true) !== 0 || !allZero(header.subarray(157, 257))) {
    unavailable("tar");
  }
  const name = readTarText(header, 0, 100);
  const prefix = readTarText(header, 345, 155);
  if (name.length === 0) {
    unavailable("tar");
  }
  const path = prefix.length === 0 ? name : prefix + "/" + name;
  return Object.freeze({ path, size, typeByte: header[156] ?? 0 });
}

/** @param {ParsedTarHeader} header @returns {"file" | "dir" | "pax"} */
function validateTarType(header) {
  if (header.typeByte === 0 || header.typeByte === 48) {
    return "file";
  }
  if (header.typeByte === 53) {
    if (header.size !== 0) {
      unavailable("tar");
    }
    return "dir";
  }
  if (header.typeByte === 120) {
    return "pax";
  }
  unavailable("tar");
}

/** @param {Buffer} header @param {number} offset @param {number} length @param {boolean} allowEmpty @returns {number} */
function readTarOctal(header, offset, length, allowEmpty) {
  let cursor = offset;
  const end = offset + length;
  if ((header[cursor] ?? 0) & 0x80) {
    unavailable("tar");
  }
  while (cursor < end && header[cursor] === 32) {
    cursor += 1;
  }
  const digitStart = cursor;
  while (cursor < end && (header[cursor] ?? -1) >= 48 && (header[cursor] ?? -1) <= 55) {
    cursor += 1;
  }
  const digitEnd = cursor;
  while (cursor < end) {
    if (header[cursor] !== 0 && header[cursor] !== 32) {
      unavailable("tar");
    }
    cursor += 1;
  }
  if (digitStart === digitEnd) {
    if (allowEmpty) {
      return 0;
    }
    unavailable("tar");
  }
  let value = 0;
  for (let index = digitStart; index < digitEnd; index += 1) {
    value = (value * 8) + ((header[index] ?? 0) - 48);
    if (!Number.isSafeInteger(value)) {
      unavailable("tar");
    }
  }
  return value;
}

/** @param {Buffer} header @param {number} offset @param {number} length @returns {string} */
function readTarText(header, offset, length) {
  let end = offset;
  const boundary = offset + length;
  while (end < boundary && header[end] !== 0) {
    end += 1;
  }
  for (let index = end; index < boundary; index += 1) {
    if (header[index] !== 0) {
      unavailable("tar");
    }
  }
  return decodeStrictText(header.subarray(offset, end), "tar");
}

/** @param {Buffer} bytes @returns {boolean} */
function allZero(bytes) {
  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] !== 0) {
      return false;
    }
  }
  return true;
}

/** @param {string} path @returns {void} */
function validatePaxCarrier(path) {
  const safe = validateUnscopedArchivePath(path, false);
  const parts = safe.split("/");
  if (parts.length !== 2 || parts[0] !== "PaxHeader" || (parts[1]?.length ?? 0) === 0) {
    unavailable("tar");
  }
}

/** @param {string} path @param {"file" | "dir"} type @returns {string} */
function validateResolvedPath(path, type) {
  const isDirectory = type === "dir";
  const checked = validateUnscopedArchivePath(path, isDirectory);
  const normalized = isDirectory ? checked.slice(0, -1) : checked;
  if (normalized !== "package" && !normalized.startsWith("package/")) {
    unavailable("tar");
  }
  if (normalized === "package" && !isDirectory) {
    unavailable("tar");
  }
  return normalized;
}

/** @param {string} path @param {boolean} isDirectory @returns {string} */
function validateUnscopedArchivePath(path, isDirectory) {
  if (typeof path !== "string" || path.length === 0 || path.includes("\0") || path !== path.normalize("NFC") || Buffer.byteLength(path, "utf8") > 4096) {
    unavailable("tar");
  }
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path) || path.includes("\\") || /[\u0000-\u001f\u007f]/.test(path)) {
    unavailable("tar");
  }
  if (isDirectory) {
    if (!path.endsWith("/") || path.endsWith("//")) {
      unavailable("tar");
    }
  } else if (path.endsWith("/")) {
    unavailable("tar");
  }
  const body = isDirectory ? path.slice(0, -1) : path;
  const pieces = body.split("/");
  if (pieces.length < 1 || pieces.length > 64) {
    unavailable("tar");
  }
  for (const piece of pieces) {
    if (piece.length === 0 || Buffer.byteLength(piece, "utf8") > 255 || piece === "." || piece === ".." || /^[\t ]|[\t ]$/.test(piece)) {
      unavailable("tar");
    }
  }
  return path;
}

/** @param {Buffer} payload @returns {Readonly<PaxOverrides>} */
function applyLocalPax(payload) {
  /** @type {PaxOverrides} */
  const values = Object.create(null);
  let cursor = 0;
  while (cursor < payload.length) {
    let space = cursor;
    while (space < payload.length && payload[space] !== 32) {
      if ((payload[space] ?? -1) < 48 || (payload[space] ?? -1) > 57) {
        unavailable("tar");
      }
      space += 1;
    }
    if (space === cursor || space === payload.length || payload[cursor] === 48 && space > cursor + 1) {
      unavailable("tar");
    }
    const lengthText = payload.subarray(cursor, space).toString("ascii");
    const recordLength = Number(lengthText);
    if (!Number.isSafeInteger(recordLength) || recordLength <= 0 || cursor + recordLength > payload.length || payload[cursor + recordLength - 1] !== 10) {
      unavailable("tar");
    }
    const assignment = payload.subarray(space + 1, cursor + recordLength - 1);
    if (assignment.includes(0) || assignment.includes(13)) {
      unavailable("tar");
    }
    const assignmentText = decodeStrictText(assignment, "tar");
    const equals = assignmentText.indexOf("=");
    if (equals <= 0) {
      unavailable("tar");
    }
    const key = assignmentText.slice(0, equals);
    const value = assignmentText.slice(equals + 1);
    if (!["path", "size", "mtime"].includes(key) || Object.hasOwn(values, key)) {
      unavailable("tar");
    }
    if (key === "path") {
      validateUnscopedArchivePath(value, value.endsWith("/"));
      values.path = value;
    } else if (key === "size") {
      if (!/^(0|[1-9][0-9]*)$/.test(value)) {
        unavailable("tar");
      }
      const numeric = Number(value);
      if (!Number.isSafeInteger(numeric)) {
        unavailable("tar");
      }
      values.size = numeric;
    } else if (!/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value)) {
      unavailable("tar");
    } else {
      values.mtime = true;
    }
    cursor += recordLength;
  }
  if (cursor !== payload.length || Object.keys(values).length === 0) {
    unavailable("tar");
  }
  return Object.freeze(values);
}

/** @param {MaterializedEntries} entries @param {string} normalizedPath @param {"file" | "dir"} type @returns {void} */
function assertNoDuplicateEntry(entries, normalizedPath, type) {
  const existing = entries.get(normalizedPath);
  if (existing || normalizedPath === "package" && type !== "dir") {
    unavailable("tar");
  }
  const pieces = normalizedPath.split("/");
  for (let index = 1; index < pieces.length; index += 1) {
    const ancestor = entries.get(pieces.slice(0, index).join("/"));
    if (ancestor && ancestor.type !== "dir") {
      unavailable("tar");
    }
  }
  if (type !== "dir") {
    const prefix = normalizedPath + "/";
    for (const path of entries.keys()) {
      if (path.startsWith(prefix)) {
        unavailable("tar");
      }
    }
  }
}

/** @param {Buffer} bytes @param {CauseRef} causeRef @returns {string} */
function decodeStrictText(bytes, causeRef) {
  try {
    const text = STRICT_DECODER.decode(bytes);
    if (text.includes("\0") || text.includes("\r") || text.startsWith("\ufeff")) {
      unavailable(causeRef);
    }
    return text;
  } catch (error) {
    throw reissueInternalError(error, causeRef);
  }
}

/** @param {Buffer} bytes @param {CauseRef} causeRef @returns {JsonValue} */
function parseStrictJson(bytes, causeRef) {
  const text = decodeStrictText(bytes, causeRef);
  let cursor = 0;
  /** @returns {void} */
  const skipWhitespace = () => {
    while (cursor < text.length && (text[cursor] === " " || text[cursor] === "\t" || text[cursor] === "\n")) {
      cursor += 1;
    }
  };
  /** @returns {string} */
  const parseString = () => {
    const start = cursor;
    cursor += 1;
    while (cursor < text.length) {
      const code = text.charCodeAt(cursor);
      if (code === 34) {
        cursor += 1;
        try {
          return /** @type {string} */ (JSON.parse(text.slice(start, cursor)));
        } catch {
          unavailable(causeRef);
        }
      }
      if (code < 0x20) {
        unavailable(causeRef);
      }
      if (code === 92) {
        cursor += 1;
        if (cursor >= text.length) {
          unavailable(causeRef);
        }
        const escaped = text[cursor];
        if (escaped === "u") {
          for (let index = 1; index <= 4; index += 1) {
            if (!/[0-9A-Fa-f]/.test(text[cursor + index] || "")) {
              unavailable(causeRef);
            }
          }
          cursor += 4;
        } else if (escaped === undefined || !["\"", "\\", "/", "b", "f", "n", "r", "t"].includes(escaped)) {
          unavailable(causeRef);
        }
      }
      cursor += 1;
    }
    unavailable(causeRef);
  };
  /** @returns {JsonValue} */
  const parseValue = () => {
    skipWhitespace();
    const token = text[cursor];
    if (token === "\"") {
      return parseString();
    }
    if (token === "{") {
      cursor += 1;
      /** @type {{ [key: string]: JsonValue }} */
      const object = Object.create(null);
      skipWhitespace();
      if (text[cursor] === "}") {
        cursor += 1;
        return object;
      }
      while (true) {
        skipWhitespace();
        if (text[cursor] !== "\"") {
          unavailable(causeRef);
        }
        const key = parseString();
        if (Object.hasOwn(object, key)) {
          unavailable(causeRef);
        }
        skipWhitespace();
        if (text[cursor] !== ":") {
          unavailable(causeRef);
        }
        cursor += 1;
        const value = parseValue();
        Object.defineProperty(object, key, { configurable: false, enumerable: true, value, writable: false });
        skipWhitespace();
        if (text[cursor] === "}") {
          cursor += 1;
          return object;
        }
        if (text[cursor] !== ",") {
          unavailable(causeRef);
        }
        cursor += 1;
      }
    }
    if (token === "[") {
      cursor += 1;
      /** @type {JsonValue[]} */
      const array = [];
      skipWhitespace();
      if (text[cursor] === "]") {
        cursor += 1;
        return array;
      }
      while (true) {
        array.push(parseValue());
        skipWhitespace();
        if (text[cursor] === "]") {
          cursor += 1;
          return array;
        }
        if (text[cursor] !== ",") {
          unavailable(causeRef);
        }
        cursor += 1;
      }
    }
    if (text.startsWith("true", cursor)) {
      cursor += 4;
      return true;
    }
    if (text.startsWith("false", cursor)) {
      cursor += 5;
      return false;
    }
    if (text.startsWith("null", cursor)) {
      cursor += 4;
      return null;
    }
    const numberMatch = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(text.slice(cursor));
    if (!numberMatch) {
      unavailable(causeRef);
    }
    cursor += numberMatch[0].length;
    const number = Number(numberMatch[0]);
    if (!Number.isFinite(number) || Object.is(number, -0)) {
      unavailable(causeRef);
    }
    return number;
  };
  const value = parseValue();
  skipWhitespace();
  if (cursor !== text.length) {
    unavailable(causeRef);
  }
  return value;
}

/** @param {JsonValue} value @returns {string} */
function canonicalJson(value) {
  if (value === null) {
    return "null";
  }
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Object.is(value, -0)) {
      unavailable("scan");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(/** @type {JsonValue} */ (item))).join(",") + "]";
  }
  if (isPlainDataObject(value)) {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(/** @type {JsonValue} */ (value[key]))).join(",") + "}";
  }
  unavailable("scan");
}

/** @param {Buffer} packageBytes @returns {string} */
function assertCurrentPackageTruth(packageBytes) {
  const truth = parseStrictJson(packageBytes, "package-truth");
  if (!isPlainDataObject(truth)) {
    unavailable("package-truth");
  }
  return canonicalJson(truth);
}

/** @param {Buffer} policyBytes @returns {Readonly<Record<string, string>>} */
function validateDependencyPolicy(policyBytes) {
  if (policyBytes.length !== POLICY_BYTES.length || !policyBytes.equals(POLICY_BYTES) || sha256Hex(policyBytes) !== POLICY_SHA) {
    unavailable("dependency-policy");
  }
  const policy = parseStrictJson(policyBytes, "dependency-policy");
  if (!isPlainDataObject(policy) || Object.keys(policy).sort().join("\0") !== "allowedDependencies\0schemaVersion" || policy.schemaVersion !== 1 || !isPlainDataObject(policy.allowedDependencies)) {
    unavailable("dependency-policy");
  }
  const names = Object.keys(policy.allowedDependencies);
  if (names.length === 0 || names.join("\0") !== names.slice().sort().join("\0")) {
    unavailable("dependency-policy");
  }
  for (const name of names) {
    if (!isNormalizedPackageName(name) || typeof policy.allowedDependencies[name] !== "string" || !isExactSemver(policy.allowedDependencies[name])) {
      unavailable("dependency-policy");
    }
  }
  /** @type {Record<string, string>} */
  const result = Object.create(null);
  for (const name of names) {
    result[name] = /** @type {string} */ (policy.allowedDependencies[name]);
  }
  return Object.freeze(result);
}

/** @param {Buffer} vendorBytes @returns {ReadonlySet<string>} */
function parseApprovedVendorRows(vendorBytes) {
  if (vendorBytes.length !== VENDOR_BYTES || sha256Hex(vendorBytes) !== VENDOR_SHA) {
    unavailable("vendor-ledger");
  }
  const text = decodeStrictText(vendorBytes, "vendor-ledger");
  const lines = text.split("\n");
  const heading = "## Approved vendored entries";
  const indexes = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index] === heading) {
      indexes.push(index);
    }
  }
  if (indexes.length !== 1) {
    unavailable("vendor-ledger");
  }
  const headingIndex = indexes[0];
  if (headingIndex === undefined) {
    unavailable("vendor-ledger");
  }
  const start = headingIndex + 1;
  let end = lines.length;
  for (let index = start; index < lines.length; index += 1) {
    if (lines[index]?.startsWith("## ")) {
      end = index;
      break;
    }
  }
  const body = lines.slice(start, end);
  if (body.length === 3 && body[0] === "" && body[1] === "None." && body[2] === "") {
    return Object.freeze(new Set());
  }
  const header = "| Prologue destination | Source repository | Revision | Source path | License | Modifications | Notices | Test evidence | Approval |";
  const separator = "|---|---|---|---|---|---|---|---|---|";
  if (body.length < 5 || body[0] !== "" || body[1] !== header || body[2] !== separator || body[body.length - 1] !== "") {
    unavailable("vendor-ledger");
  }
  const approved = new Set();
  let previous = "";
  for (let index = 3; index < body.length - 1; index += 1) {
    const line = body[index];
    if (line === undefined) {
      unavailable("vendor-ledger");
    }
    if (!line.startsWith("|") || !line.endsWith("|") || line.includes("\\|")) {
      unavailable("vendor-ledger");
    }
    const cells = line.slice(1, -1).split("|");
    if (cells.length !== 9) {
      unavailable("vendor-ledger");
    }
    const destinationCell = cells[0];
    if (destinationCell === undefined) {
      unavailable("vendor-ledger");
    }
    const destination = destinationCell.trim();
    const match = /^\`packages\/sdk\/([^\`]+)\`$/.exec(destination);
    if (!match) {
      unavailable("vendor-ledger");
    }
    const capturedReference = match?.[1];
    if (capturedReference === undefined) {
      unavailable("vendor-ledger");
    }
    let reference;
    try {
      reference = validateUnscopedArchivePath(capturedReference, false);
    } catch {
      unavailable("vendor-ledger");
    }
    if (!reference) {
      unavailable("vendor-ledger");
    }
    if (previous !== "" && !(previous < reference) || approved.has(reference)) {
      unavailable("vendor-ledger");
    }
    for (let cell = 1; cell < cells.length; cell += 1) {
      const value = cells[cell];
      if (value === undefined) {
        unavailable("vendor-ledger");
      }
      const trimmed = value.trim();
      if (trimmed.length === 0 || /[\`<>\u0000-\u001f\u007f]/.test(trimmed)) {
        unavailable("vendor-ledger");
      }
    }
    approved.add(reference);
    previous = reference;
  }
  return Object.freeze(approved);
}

/** @param {unknown} name @returns {name is string} */
function isNormalizedPackageName(name) {
  if (typeof name !== "string" || name.length < 1 || name.length > 214 || name !== name.toLowerCase() || /[^a-z0-9@._/-]/.test(name)) {
    return false;
  }
  const pieces = name.startsWith("@") ? name.slice(1).split("/") : [name];
  if (name.startsWith("@") && pieces.length !== 2 || !name.startsWith("@") && pieces.length !== 1) {
    return false;
  }
  return pieces.every((piece) => /^[a-z0-9][a-z0-9._-]*$/.test(piece));
}

/** @param {unknown} version @returns {version is string} */
function isExactSemver(version) {
  if (typeof version !== "string") {
    return false;
  }
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(version);
  if (!match) {
    return false;
  }
  if (match[4]) {
    return match[4].split(".").every((identifier) => !/^[0-9]+$/.test(identifier) || identifier === "0" || !identifier.startsWith("0"));
  }
  return true;
}

/**
 * @param {MaterializedEntries} entries
 * @param {string} tarballDigest
 * @param {string} packageTruth
 * @param {Readonly<Record<string, string>>} policy
 * @param {ReadonlySet<string>} approvedVendorRefs
 * @returns {Readonly<PackageReport>}
 */
function buildCanonicalReport(entries, tarballDigest, packageTruth, policy, approvedVendorRefs) {
  const complete = collectAllFindings(entries, packageTruth, policy, approvedVendorRefs);
  const bounded = finalizeBoundedFindings(complete);
  return Object.freeze({
    schemaVersion: 1,
    tarballDigest,
    passed: complete.length === 0 && bounded.truncated === false,
    truncated: bounded.truncated,
    findings: bounded.findings,
  });
}

/**
 * @param {MaterializedEntries} entries
 * @param {string} packageTruth
 * @param {Readonly<Record<string, string>>} policy
 * @param {ReadonlySet<string>} approvedVendorRefs
 * @returns {Readonly<PackageFinding>[]}
 */
function collectAllFindings(entries, packageTruth, policy, approvedVendorRefs) {
  /** @type {Readonly<PackageFinding>[]} */
  const findings = [];
  const manifest = entries.get("package/package.json");
  if (!manifest || manifest.type !== "file") {
    unavailable("package-manifest");
  }
  const packageManifest = parseStrictJson(manifest.bytes, "package-manifest");
  if (!isPlainDataObject(packageManifest)) {
    unavailable("package-manifest");
  }
  const manifestDigest = sha256Ref(manifest.bytes);
  if (canonicalJson(packageManifest) !== packageTruth) {
    findings.push(makeFinding("PACKAGE_CONTENT_FORBIDDEN", "package.json", manifestDigest));
  }
  let invalidDependency = false;
  for (const field of DEPENDENCY_FIELDS) {
    const dependencies = packageManifest[field];
    if (dependencies === undefined) {
      continue;
    }
    if (!isPlainDataObject(dependencies)) {
      invalidDependency = true;
      continue;
    }
    for (const name of Object.keys(dependencies)) {
      const version = dependencies[name];
      if (!isNormalizedPackageName(name) || typeof version !== "string" || !isExactSemver(version) || policy[name] !== version) {
        invalidDependency = true;
      }
    }
  }
  if (invalidDependency) {
    findings.push(makeFinding("FORBIDDEN_DEPENDENCY", "package.json", manifestDigest));
  }
  for (const [archivePath, entry] of entries) {
    if (entry.type !== "file") {
      continue;
    }
    const reference = archivePath.slice("package/".length);
    const digest = sha256Ref(entry.bytes);
    if (asciiIncludes(entry.bytes, "@adeptify/", false)) {
      findings.push(makeFinding("FORBIDDEN_DEPENDENCY", reference, digest));
    }
    if (isUnregisteredVendor(reference, entry.bytes, approvedVendorRefs)) {
      findings.push(makeFinding("UNREGISTERED_VENDOR", reference, digest));
    }
    if (hasSecret(entry.bytes)) {
      findings.push(makeFinding("SECRET_DETECTED", reference, digest));
    }
    if (isForbiddenPackageContent(reference, entry.bytes)) {
      findings.push(makeFinding("PACKAGE_CONTENT_FORBIDDEN", reference, digest));
    }
  }
  return findings;
}

/** @param {string} ruleId @param {string} relativeRef @param {string} contentDigest @returns {Readonly<PackageFinding>} */
function makeFinding(ruleId, relativeRef, contentDigest) {
  return Object.freeze({ ruleId, relativeRef, contentDigest });
}

/** @param {string} reference @param {Buffer} bytes @param {ReadonlySet<string>} approvedVendorRefs @returns {boolean} */
function isUnregisteredVendor(reference, bytes, approvedVendorRefs) {
  const segments = reference.split("/");
  if (approvedVendorRefs.has(reference)) {
    return false;
  }
  return ["vendor", "third_party", "third-party"].includes(segments[0] ?? "")
    || asciiIncludes(bytes, "copied from", true)
    || asciiIncludes(bytes, "vendor-in:", true)
    || asciiIncludes(bytes, "source:", true);
}

/** @param {Buffer} bytes @returns {boolean} */
function hasSecret(bytes) {
  for (let index = 0; index < bytes.length; index += 1) {
    if (hasAsciiAt(bytes, index, "sk-", false) && hasSafeRun(bytes, index + 3, 20)) {
      return true;
    }
    if (hasAsciiAt(bytes, index, "AKIA", false) && hasUpperDigitRun(bytes, index + 4, 16)) {
      return true;
    }
    for (const header of SECRET_PEM_HEADERS) {
      if (hasAsciiAt(bytes, index, header, false)) {
        return true;
      }
    }
    for (const label of ["api_key", "secret", "token"]) {
      if (hasAsciiAt(bytes, index, label, true)
        && !isAsciiIdentifierByte(bytes[index - 1])
        && !isAsciiIdentifierByte(bytes[index + label.length])
        && hasSecretAssignment(bytes, index + label.length)) {
        return true;
      }
    }
  }
  return false;
}

/** @param {Buffer} bytes @param {number} cursor @returns {boolean} */
function hasSecretAssignment(bytes, cursor) {
  let index = cursor;
  while (index < bytes.length && isAsciiWhitespace(bytes[index])) {
    index += 1;
  }
  if (bytes[index] !== 58 && bytes[index] !== 61) {
    return false;
  }
  index += 1;
  while (index < bytes.length && isAsciiWhitespace(bytes[index])) {
    index += 1;
  }
  if (bytes[index] === 34 || bytes[index] === 39) {
    index += 1;
  }
  return hasSafeRun(bytes, index, 20);
}

/** @param {Buffer} bytes @param {number} start @param {number} minimum @returns {boolean} */
function hasSafeRun(bytes, start, minimum) {
  let length = 0;
  while (start + length < bytes.length && isSafeTokenByte(bytes[start + length])) {
    length += 1;
  }
  return length >= minimum;
}

/** @param {Buffer} bytes @param {number} start @param {number} minimum @returns {boolean} */
function hasUpperDigitRun(bytes, start, minimum) {
  let length = 0;
  while (start + length < bytes.length) {
    const byte = bytes[start + length];
    if (byte === undefined || !(byte >= 48 && byte <= 57 || byte >= 65 && byte <= 90)) {
      break;
    }
    length += 1;
  }
  return length >= minimum;
}

/** @param {number | undefined} byte @returns {boolean} */
function isSafeTokenByte(byte) {
  return byte !== undefined && (byte >= 48 && byte <= 57 || byte >= 65 && byte <= 90 || byte >= 97 && byte <= 122 || byte === 45 || byte === 95);
}

/** @param {number | undefined} byte @returns {boolean} */
function isAsciiWhitespace(byte) {
  return byte === 9 || byte === 10 || byte === 13 || byte === 32;
}

/** @param {number | undefined} byte @returns {boolean} */
function isAsciiIdentifierByte(byte) {
  return byte !== undefined && (byte >= 48 && byte <= 57
    || byte >= 65 && byte <= 90
    || byte >= 97 && byte <= 122
    || byte === 36
    || byte === 95);
}

/** @param {Buffer} bytes @param {string} needle @param {boolean} insensitive @returns {boolean} */
function asciiIncludes(bytes, needle, insensitive) {
  for (let offset = 0; offset + needle.length <= bytes.length; offset += 1) {
    if (hasAsciiAt(bytes, offset, needle, insensitive)) {
      return true;
    }
  }
  return false;
}

/** @param {Buffer} bytes @param {number} offset @param {string} needle @param {boolean} insensitive @returns {boolean} */
function hasAsciiAt(bytes, offset, needle, insensitive) {
  if (offset + needle.length > bytes.length) {
    return false;
  }
  for (let index = 0; index < needle.length; index += 1) {
    const actual = bytes[offset + index];
    if (actual === undefined) {
      return false;
    }
    const expected = needle.charCodeAt(index);
    if (insensitive) {
      const lowered = actual >= 65 && actual <= 90 ? actual + 32 : actual;
      const wanted = expected >= 65 && expected <= 90 ? expected + 32 : expected;
      if (lowered !== wanted) {
        return false;
      }
    } else if (actual !== expected) {
      return false;
    }
  }
  return true;
}

/** @param {string} reference @param {Buffer} bytes @returns {boolean} */
function isForbiddenPackageContent(reference, bytes) {
  const pieces = reference.split("/");
  if (pieces.some((piece) => FORBIDDEN_SEGMENTS.has(piece))) {
    return true;
  }
  const basename = pieces[pieces.length - 1];
  if (basename === undefined) {
    return true;
  }
  if (LOCKFILE_BASENAMES.has(basename.toLowerCase()) || basename.startsWith(".env") || basename.endsWith(".tsbuildinfo") || basename.endsWith(".map") || basename.endsWith(".tsx") || basename.endsWith(".vue") || basename.endsWith(".svelte") || basename.endsWith(".ts") && !basename.endsWith(".d.ts")) {
    return true;
  }
  return asciiIncludes(bytes, "product-ui-route", true) || asciiIncludes(bytes, "Nexus Quiet Shell", false);
}

/** @param {readonly PackageFinding[]} findings @returns {Readonly<{ truncated: boolean, findings: readonly Readonly<PackageFinding>[] }>} */
function finalizeBoundedFindings(findings) {
  /** @type {Map<string, PackageFinding>} */
  const unique = new Map();
  for (const finding of findings) {
    unique.set(finding.ruleId + "\0" + finding.relativeRef + "\0" + finding.contentDigest, finding);
  }
  const ordered = [...unique.values()].sort((left, right) => compareTuple(left, right));
  const truncated = ordered.length > MAX_FINDINGS;
  const retained = ordered.slice(0, MAX_FINDINGS).map((finding) => Object.freeze({ ruleId: finding.ruleId, relativeRef: finding.relativeRef, contentDigest: finding.contentDigest }));
  return Object.freeze({ truncated, findings: Object.freeze(retained) });
}

/** @param {PackageFinding} left @param {PackageFinding} right @returns {number} */
function compareTuple(left, right) {
  for (const key of /** @type {const} */ (["ruleId", "relativeRef", "contentDigest"])) {
    if (left[key] < right[key]) {
      return -1;
    }
    if (left[key] > right[key]) {
      return 1;
    }
  }
  return 0;
}

/** @param {PackageReport} report @returns {PackageReport} */
function copyReport(report) {
  return {
    schemaVersion: report.schemaVersion,
    tarballDigest: report.tarballDigest,
    passed: report.passed,
    truncated: report.truncated,
    findings: report.findings.map((finding) => ({
      ruleId: finding.ruleId,
      relativeRef: finding.relativeRef,
      contentDigest: finding.contentDigest,
    })),
  };
}

/** @template T @param {T} value @returns {Readonly<T>} */
function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    const record = /** @type {Record<PropertyKey, unknown>} */ (value);
    for (const key of Reflect.ownKeys(value)) {
      deepFreeze(record[key]);
    }
    Object.freeze(value);
  }
  return value;
}

/** @param {readonly string[]} argv @returns {Readonly<{ tarballPath: string, json: boolean }> | null} */
function validateCliArguments(argv) {
  if (argv.length !== 2 && argv.length !== 3) {
    return null;
  }
  if (argv[0] !== "--tarball" || typeof argv[1] !== "string" || argv[1].length === 0 || argv[1].includes("\0") || !isAbsolute(argv[1]) || resolve(argv[1]) !== argv[1]) {
    return null;
  }
  if (argv.length === 3 && argv[2] !== "--json") {
    return null;
  }
  return Object.freeze({ tarballPath: argv[1], json: argv.length === 3 });
}

async function runCli() {
  const parsed = validateCliArguments(process.argv.slice(2));
  if (!parsed) {
    await writeCli(process.stderr, "SCANNER_UNAVAILABLE\n", 2);
    return;
  }
  try {
    const root = REPOSITORY_ROOT_LITERAL;
    const report = await inspectPackage({
      tarballPath: parsed.tarballPath,
      dependencyPolicyPath: resolve(root, POLICY_RELATIVE),
      vendorRegistryPath: resolve(root, VENDOR_RELATIVE),
    });
    const output = parsed.json ? canonicalJson(report) + "\n" : report.passed ? "PACKAGE_INTEGRITY_VALID\n" : "PACKAGE_INTEGRITY_DENIED\n";
    await writeCli(parsed.json ? process.stdout : report.passed ? process.stdout : process.stderr, output, report.passed ? 0 : 1);
  } catch {
    await writeCli(process.stderr, "SCANNER_UNAVAILABLE\n", 2);
  }
}

/** @param {NodeJS.WritableStream} stream @param {string} message @param {number} exitCode @returns {Promise<void>} */
async function writeCli(stream, message, exitCode) {
  const written = await new Promise((resolveWrite) => {
    let settled = false;
    /** @param {boolean} success */
    const settle = (success) => {
      if (!settled) {
        settled = true;
        resolveWrite(success);
      }
    };
    const onError = () => settle(false);
    try {
      stream.once("error", onError);
      stream.write(message, (error) => {
        if (error === undefined || error === null) {
          stream.removeListener("error", onError);
          settle(true);
        } else {
          settle(false);
        }
      });
    } catch {
      stream.removeListener("error", onError);
      settle(false);
    }
  });
  process.exitCode = written ? exitCode : 2;
}

const mainPath = process.argv[1];
if (typeof mainPath === "string" && pathToFileURL(resolve(mainPath)).href === import.meta.url) {
  void runCli();
}
