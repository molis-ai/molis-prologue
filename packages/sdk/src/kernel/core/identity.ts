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

function invalid(field: string): Error {
  const error = new Error(`Invalid ${field}`) as Error & { code: string };
  error.code = "RUNTIME_OPTIONS_INVALID";
  return error;
}
