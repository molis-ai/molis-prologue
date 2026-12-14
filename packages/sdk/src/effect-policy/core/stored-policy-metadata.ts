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

interface OriginGroup {
  readonly session: string;
  readonly run?: string;
  readonly ids: Set<string>;
}

/** Addresses only. Each immutable Session/Run pair owns one set, shared by both lookups.
 * Rebuild on hydration, extend after commit, forget only after confirmed removal. */
export class PolicyOrigins {
  private readonly sessions = new Map<string, Map<string | undefined, OriginGroup>>();
  private readonly locations = new Map<string, OriginGroup>();

  add(id: string, origin: { readonly session?: string; readonly run?: string } | undefined): void {
    if (origin?.session === undefined) return;
    const { session, run } = origin;
    let runs = this.sessions.get(session);
    if (!runs) this.sessions.set(session, runs = new Map());
    let group = runs.get(run);
    if (!group) {
      group = { session, ...(run !== undefined && { run }), ids: new Set() };
      runs.set(run, group);
    }
    group.ids.add(id);
    this.locations.set(id, group);
  }

  ids(session: string, run?: string): readonly string[] {
    const runs = this.sessions.get(session);
    if (!runs) return [];
    return run === undefined ? [...runs.values()].flatMap(group => [...group.ids]) : [...(runs.get(run)?.ids ?? [])];
  }

  origin(id: string): { session: string; run?: string } | undefined {
    const group = this.locations.get(id);
    if (!group) return undefined;
    return { session: group.session, ...(group.run !== undefined && { run: group.run }) };
  }

  forget(id: string): void {
    const group = this.locations.get(id);
    if (!group) return;
    this.locations.delete(id);
    group.ids.delete(id);
    if (group.ids.size) return;
    const runs = this.sessions.get(group.session)!;
    runs.delete(group.run);
    if (!runs.size) this.sessions.delete(group.session);
  }
}
