import { fingerprintText } from "../../kernel/core/index.js";

/**
 * 元数据只放指纹**摘要**，不放工具参数原文。
 *
 * `fingerprintText` 不是密码学哈希（见 `kernel/core/fingerprint.ts`），
 * 这里只用它做「元数据有没有被换掉」的廉价核对，不作为安全身份。
 */
export function fingerprintDigestOf(inputFingerprint: string): string {
  return fingerprintText(inputFingerprint);
}

/** 新记录读 `fingerprintDigest`；旧记录还可能是明文 `fingerprint`，只读一次。 */
export function matchesStoredFingerprint(
  meta: Readonly<Record<string, unknown>>,
  inputFingerprint: string | undefined,
): boolean {
  if (inputFingerprint === undefined) {
    return false;
  }
  return meta.fingerprintDigest === fingerprintText(inputFingerprint)
    || meta.fingerprint === inputFingerprint;
}
