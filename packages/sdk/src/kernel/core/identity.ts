export interface AppIdentity {
  readonly appId: string;
  readonly appVersion: string;
}

export interface OwnerScope {
  readonly appId: string;
  readonly ownerSubjectId: string;
}

export interface RuntimeIdentity {
  readonly app: AppIdentity;
  readonly ownerSubjectId: string;
  readonly runtimeInstanceId: string;
}

export interface ExactRef<K extends string> {
  readonly kind: K;
  readonly id: string;
  readonly revision: number;
}

const APP_ID = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const APP_VERSION = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

/**
 * 一个**包一样的名字**：`acme.notes`、`prologue.coding`、`acme.desk`。
 *
 * App 身份、插件清单、场景包**共用这一条**。三处各写一份的话它们会
 * 悄悄分岔——本来就分岔过一次：两份抄出去的正则不认 `:` 分隔，也不认
 * semver 的 `+build`，于是同一个字符串在 App 身份上合法、在插件 id 上
 * 不合法，而没有任何地方说过这是两套规矩。
 */
export function isPackageId(value: string): boolean {
  return APP_ID.test(value);
}

/** 一个语义化版本。**和上面那条同理，只有这一份。** */
export function isSemanticVersion(value: string): boolean {
  return APP_VERSION.test(value);
}

export function validateAppIdentity(input: unknown): AppIdentity {
  if (typeof input !== "object" || input === null) {
    throw invalid("app");
  }
  const value = input as Record<string, unknown>;
  if (typeof value.appId !== "string" || !APP_ID.test(value.appId)) {
    throw invalid("appId");
  }
  if (typeof value.appVersion !== "string" || !APP_VERSION.test(value.appVersion)) {
    throw invalid("appVersion");
  }
  return { appId: value.appId, appVersion: value.appVersion };
}

export function validateExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  if (typeof input !== "object" || input === null) {
    throw invalid("ref");
  }
  const value = input as Record<string, unknown>;
  if (value.kind !== kind || typeof value.id !== "string" || !ID.test(value.id)) {
    throw invalid("ref");
  }
  if (typeof value.revision !== "number" || !Number.isInteger(value.revision) || value.revision < 1) {
    throw invalid("ref");
  }
  return { kind, id: value.id, revision: value.revision };
}

export function mintRef<K extends string>(kind: K, id: string, revision = 1): ExactRef<K> {
  if (!ID.test(id)) {
    throw invalid("ref");
  }
  return { kind, id, revision };
}

/**
 * 「名字 + 版本」拼成的键：`id@version`。
 *
 * 引用的 id 和登记表的键都用这个格式（`mintRef("character", versionedKey(id, version))`）。
 * 它在四个模块里各写过一份；一旦各写各的，改一处忘一处，引用就对不上了。
 */
export function versionedKey(id: string, version: number): string {
  return `${id}@${version}`;
}

function invalid(field: string): Error {
  const error = new Error(`Invalid ${field}`) as Error & { code: string };
  error.code = "RUNTIME_OPTIONS_INVALID";
  return error;
}
