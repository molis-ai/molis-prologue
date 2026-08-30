import type { FreezeExactInput, FrozenResourceReceipt } from "../../admin/core/index.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import { sha256Hex } from "../../kernel/sha256.js";
import type { AgentExecutorSelectionV1 } from "../core/application/default-executor-resolver.js";
import type { AgentMergedResolutionV1 } from "../core/application/resolution-merge.js";
import {
  createAgentResolutionError,
  type AgentResolutionError,
  type ReceiptKindBundleV1,
} from "../core/domain/resolution-receipt.js";

const UTF8 = new TextEncoder();
const FREEZE_KEY_PREFIX = "prologue-agent-start-freeze-key-v1\0";

export const FREEZE_KIND_ORDER = Object.freeze([
  "character",
  "skill",
  "tool",
  "mcp-server",
  "artifact",
  "context-source",
] as const);

export type FreezeKindV1 = (typeof FREEZE_KIND_ORDER)[number];

export type SnapshotInspectResultV1 =
  | Readonly<{ status: "ok"; fingerprint: `sha256:${string}` }>
  | Readonly<{ status: "not-found" }>
  | Readonly<{ status: "stale" }>
  | Readonly<{ status: "disabled" }>;

export interface ResolutionSnapshotLookupV1 {
  inspect(ref: ExactRef<string>): Promise<SnapshotInspectResultV1>;
}

export interface KindFreezeServiceV1 {
  freeze(input: FreezeExactInput<string>): Promise<FrozenResourceReceipt<string, unknown>>;
}

export type FreezeByKindV1 = Readonly<Partial<Record<FreezeKindV1, KindFreezeServiceV1>>>;

export type FreezeCapabilitiesResultV1 =
  | Readonly<{ status: "ok"; bundles: Readonly<Partial<Record<FreezeKindV1, ReceiptKindBundleV1>>> }>
  | Readonly<{ status: "rejected"; error: AgentResolutionError }>;

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function deriveFreezeIdempotencyKey(input: Readonly<{
  owner: OwnerScope;
  kind: FreezeKindV1;
  startIdempotencyKey: string;
}>): string {
  const ownerNamespaceDigest = deriveOwnerNamespaceDigest(input.owner);
  const prefix = UTF8.encode(FREEZE_KEY_PREFIX);
  const ownerBytes = UTF8.encode(ownerNamespaceDigest);
  const kindBytes = UTF8.encode(input.kind);
  const keyBytes = UTF8.encode(input.startIdempotencyKey);
  const combined = new Uint8Array(
    prefix.byteLength + ownerBytes.byteLength + 1 + kindBytes.byteLength + 1 + keyBytes.byteLength,
  );
  let offset = 0;
  combined.set(prefix, offset);
  offset += prefix.byteLength;
  combined.set(ownerBytes, offset);
  offset += ownerBytes.byteLength;
  combined[offset] = 0;
  offset += 1;
  combined.set(kindBytes, offset);
  offset += kindBytes.byteLength;
  combined[offset] = 0;
  offset += 1;
  combined.set(keyBytes, offset);
  return sha256Hex(combined);
}

export function collectFreezeRefs(
  merged: Extract<AgentMergedResolutionV1, { status: "merged" }>,
  executor: AgentExecutorSelectionV1,
): Readonly<Record<FreezeKindV1, readonly ExactRef<string>[]>> {
  const characters: ExactRef<"character">[] = [];
  if (executor.kind === "character") {
    characters.push(copyRef(executor.ref));
  }
  for (const ref of merged.collaboratorCharacterRefs) {
    characters.push(copyRef(ref));
  }
  return Object.freeze({
    character: Object.freeze(characters),
    skill: merged.skillRefs,
    tool: merged.toolRefs,
    "mcp-server": merged.mcpServerRefs,
    artifact: merged.artifactRefs,
    "context-source": merged.contextSourceRefs,
  });
}

function lookupReason(status: "not-found" | "stale" | "disabled"): "ref_not_found" | "ref_stale" | "ref_disabled" {
  if (status === "not-found") return "ref_not_found";
  if (status === "disabled") return "ref_disabled";
  return "ref_stale";
}

function readAdminCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const code = Reflect.get(error, "code");
  return typeof code === "string" ? code : null;
}

function mapAdminThrow(error: unknown, field: string): AgentResolutionError {
  const code = readAdminCode(error);
  if (code === "REF_STALE" || code === "FINGERPRINT_MISMATCH" || code === "RESOURCE_TOMBSTONED" || code === "IDEMPOTENCY_CONFLICT") {
    return createAgentResolutionError({ code: "REF_STALE", reasonCode: "ref_stale", field });
  }
  if (code === "RESOURCE_DISABLED") {
    return createAgentResolutionError({ code: "REF_STALE", reasonCode: "ref_disabled", field });
  }
  if (code === "ADMIN_INPUT_INVALID") {
    return createAgentResolutionError({
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/freeze",
    });
  }
  return createAgentResolutionError({
    code: "AGENT_INPUT_INVALID",
    reasonCode: "invalid_shape",
    field: "/freeze",
  });
}

export async function freezeEffectiveCapabilities(input: Readonly<{
  owner: OwnerScope;
  sessionRef: ExactRef<"session">;
  startIdempotencyKey: string;
  capabilityContextDigest: `sha256:${string}`;
  executor: AgentExecutorSelectionV1;
  merged: Extract<AgentMergedResolutionV1, { status: "merged" }>;
  snapshots: ResolutionSnapshotLookupV1;
  freezeByKind: FreezeByKindV1;
}>): Promise<FreezeCapabilitiesResultV1> {
  const refsByKind = collectFreezeRefs(input.merged, input.executor);
  const bundles: Partial<Record<FreezeKindV1, ReceiptKindBundleV1>> = {};
  for (const kind of FREEZE_KIND_ORDER) {
    const refs = refsByKind[kind];
    if (refs.length === 0) continue;
    const service = input.freezeByKind[kind];
    if (service === undefined) {
      return Object.freeze({
        status: "rejected",
        error: createAgentResolutionError({
          code: "CAPABILITY_UNAVAILABLE",
          reasonCode: "capability_unavailable",
          field: "/ports",
          capability: kind === "mcp-server" ? "mcp" : kind === "context-source" ? "artifact" : kind,
        }),
      });
    }
    const inspectKind = async (): Promise<
      | { status: "ok"; resources: Array<Readonly<{ ref: ExactRef<string>; expectedFingerprint: `sha256:${string}` }>> }
      | { status: "rejected"; error: AgentResolutionError }
    > => {
      const collected: Array<Readonly<{ ref: ExactRef<string>; expectedFingerprint: `sha256:${string}` }>> = [];
      for (const ref of refs) {
        const inspected = await input.snapshots.inspect(ref);
        if (inspected.status !== "ok") {
          return {
            status: "rejected",
            error: createAgentResolutionError({
              code: "REF_STALE",
              reasonCode: lookupReason(inspected.status),
              field: "/input",
              capability: kind === "mcp-server" ? "mcp" : kind,
              refKind: ref.kind,
              refId: ref.id,
              refRevision: ref.revision,
            }),
          };
        }
        collected.push(Object.freeze({
          ref: copyRef(ref),
          expectedFingerprint: inspected.fingerprint,
        }));
      }
      return { status: "ok", resources: collected };
    };
    const passA = await inspectKind();
    if (passA.status === "rejected") {
      return Object.freeze({ status: "rejected", error: passA.error });
    }
    const passB = await inspectKind();
    if (passB.status === "rejected") {
      return Object.freeze({ status: "rejected", error: passB.error });
    }
    for (let index = 0; index < passA.resources.length; index += 1) {
      const first = passA.resources[index];
      const second = passB.resources[index];
      if (
        first === undefined ||
        second === undefined ||
        first.expectedFingerprint !== second.expectedFingerprint ||
        first.ref.kind !== second.ref.kind ||
        first.ref.id !== second.ref.id ||
        first.ref.revision !== second.ref.revision
      ) {
        const changed = second ?? first;
        return Object.freeze({
          status: "rejected",
          error: createAgentResolutionError(changed === undefined
            ? {
                code: "REF_STALE",
                reasonCode: "ref_stale",
                field: "/input",
                capability: kind === "mcp-server" ? "mcp" : kind,
              }
            : {
                code: "REF_STALE",
                reasonCode: "ref_stale",
                field: "/input",
                capability: kind === "mcp-server" ? "mcp" : kind,
                refKind: changed.ref.kind,
                refId: changed.ref.id,
                refRevision: changed.ref.revision,
              }),
        });
      }
    }
    const resources = passB.resources;
    const freezeInput: FreezeExactInput<string> = Object.freeze({
      sessionRef: copyRef(input.sessionRef),
      resources: Object.freeze(resources),
      capabilityContextDigest: input.capabilityContextDigest,
      idempotencyKey: deriveFreezeIdempotencyKey({
        owner: input.owner,
        kind,
        startIdempotencyKey: input.startIdempotencyKey,
      }),
    });
    try {
      const receipt = await service.freeze(freezeInput);
      bundles[kind] = Object.freeze({
        bundleRef: copyRef(receipt.bundleRef),
        receiptDigest: receipt.receiptDigest,
      });
    } catch (error) {
      return Object.freeze({
        status: "rejected",
        error: mapAdminThrow(error, "/freeze"),
      });
    }
  }
  return Object.freeze({
    status: "ok",
    bundles: Object.freeze(bundles),
  });
}
