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

/**
 * 一份引用。
 *
 * **钉死 源 + 版本 + 块。** 那一版被撤掉之后，拿它去打包必须在
 * 出网前失败——不能拿旧块继续装。
 */
export interface SourceCitation {
  readonly sourceRef: ExactRef<"source">;
  readonly revision: number;
  readonly chunkIds: readonly string[];
}

const APP_ID = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const APP_VERSION = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

/**
 * 插件、场景包、技能共用的**身份**：一个非空 `id`（推荐 UUID）。
 *
 * 没有版本号、没有反向域名命名空间：同名 `name` 可以重复展示，认人只认
 * `id`。升级 = 换一个新 `id`；同一个 `id` 重装就是同一个包回来了。
 * 三处共用这一条，免得各写各的又悄悄分岔。
 */
export function isPackageIdentity(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * 一个包**从哪来**。插件、场景包、技能共用这一个形状。
 *
 * - `inline`：App 随应用带着、在进程里直接交进来的（官方样例包也是这一档）。
 * - `directory`：相对某个已授权根的本机目录。
 * - `git`：一个仓库的分支、标签或提交（`ref`）；取包的那一层自己守 Git 安全参数。
 *
 * 来源**只是出处**，不分信任档：哪一档都过同一道门、同一本工具目录。
 */
export type PackageSource =
  | { readonly kind: "inline" }
  | { readonly kind: "directory"; readonly path: string }
  | {
      readonly kind: "git";
      readonly repository: string;
      /** 分支、标签或提交。 */
      readonly ref: string;
      /** 包在仓库里的哪个子目录。不给就是仓库根。 */
      readonly subdirectory?: string;
    };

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

/** Wire identifiers can be emitted in a public receipt. Never use them for free text. */
export function isWireIdentifier(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

export function validateExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  if (typeof input !== "object" || input === null) {
    throw invalid("ref");
  }
  const value = input as Record<string, unknown>;
  if (value.kind !== kind || !isWireIdentifier(value.id)) {
    throw invalid("ref");
  }
  if (typeof value.revision !== "number" || !Number.isInteger(value.revision) || value.revision < 1) {
    throw invalid("ref");
  }
  return { kind, id: value.id, revision: value.revision };
}

export function mintRef<K extends string>(kind: K, id: string, revision = 1): ExactRef<K> {
  if (!isWireIdentifier(id)) {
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
