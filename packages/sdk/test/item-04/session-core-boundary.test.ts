import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { decodeCanonicalEventRefV1 } from "../../src/session/core/domain/event.js";

type ModuleReference = Readonly<{
  specifier: string | null;
  syntax: "dynamic-import" | "export-from" | "import" | "import-equals" | "require" | "require-alias";
}>;

type ResolvedEdge = ModuleReference & Readonly<{
  fromFile: string;
  resolvedFile: string | null;
}>;

const SDK_SOURCE = fileURLToPath(new URL("../../src/", import.meta.url));
const SESSION_SOURCE = path.join(SDK_SOURCE, "session");
const SESSION_CORE = path.join(SESSION_SOURCE, "core");
const SESSION_CORE_DOMAIN = path.join(SESSION_CORE, "domain");
const SESSION_CORE_INDEX = path.join(SESSION_CORE, "index.ts");
const SESSION_PACKAGE_ENTRY = path.join(SDK_SOURCE, "session-p0.ts");
const SESSION_SERVICE = path.join(SESSION_CORE, "application/session-service.ts");
const SESSION_REPOSITORY_PORT = path.join(SESSION_CORE, "ports/session-repository.ts");
const SESSION_EFFECTS_PORT = path.join(SESSION_CORE, "ports/session-effects.ts");
const ATOMIC_SESSION_REPOSITORY = path.join(SESSION_SOURCE, "adapters/atomic-session-repository.ts");
const RESULT_RESOURCE_BINDINGS_ADAPTER = path.join(SESSION_SOURCE, "adapters/result-resource-bindings.ts");
const AGGREGATE = path.join(SESSION_CORE_DOMAIN, "operation-aggregate.ts");
const OPERATION_CLASSIFICATION = path.join(SESSION_CORE_DOMAIN, "operation-classification.ts");
const OPERATION_REF = path.join(SESSION_CORE_DOMAIN, "operation-ref.ts");
const SESSION_LIFECYCLE = path.join(SESSION_CORE_DOMAIN, "session-lifecycle.ts");
const SESSION_CLASSIFICATION = path.join(SESSION_CORE_DOMAIN, "session-classification.ts");
const EVENT_DOMAIN = path.join(SESSION_CORE_DOMAIN, "event.ts");
const EVENT_JOURNAL = path.join(SESSION_CORE, "application/event-journal.ts");
const EVENT_SUBSCRIPTION = path.join(SESSION_CORE, "application/event-subscription.ts");
const EVENT_JOURNAL_PORT = path.join(SESSION_CORE, "ports/event-journal-store.ts");
const EVENT_WAKE_PORT = path.join(SESSION_CORE, "ports/event-subscription-wake.ts");
const EVENT_JOURNAL_ADAPTER = path.join(SESSION_SOURCE, "adapters/event-journal-store.ts");
const RECOVERY_DOMAIN = path.join(SESSION_CORE_DOMAIN, "recovery.ts");
const RECOVERY_APPLICATION = path.join(SESSION_CORE, "application/recovery-status.ts");
const RECOVERY_PORT = path.join(SESSION_CORE, "ports/recovery-status.ts");
const M2_SESSION_HOST_CAPABILITY_TRUTH_PORT = path.join(
  SESSION_CORE,
  "ports/m2-session-host-capability-truth.ts",
);
const RESULT_RESOURCE_DOMAIN = path.join(SESSION_CORE_DOMAIN, "result-resource.ts");
const RESULT_RESOURCE_CLASSIFICATION = path.join(SESSION_CORE_DOMAIN, "result-resource-classification.ts");
const RESULT_RESOURCE_RETENTION_DOMAIN = path.join(SESSION_CORE_DOMAIN, "result-resource-retention.ts");
const PREPARED_INPUT_WRITE_INTENT = path.join(SESSION_CORE_DOMAIN, "prepared-input-write-intent.ts");
const PREPARED_INPUT_PERSIST_RECORD = path.join(SESSION_CORE_DOMAIN, "prepared-input-persist-record.ts");
const PROMPT_INTENT_RESOURCE = path.join(SESSION_CORE_DOMAIN, "prompt-intent-resource.ts");
const RESULT_RESOURCE_SERVICE = path.join(SESSION_CORE, "application/result-resource-service.ts");
const RESULT_RESOURCE_RETENTION_APPLICATION = path.join(SESSION_CORE, "application/result-resource-retention.ts");
const RESULT_RESOURCE_PREREQUISITES_PORT = path.join(SESSION_CORE, "ports/result-resource-prerequisites.ts");
const RESULT_RESOURCE_USE_PORT = path.join(SESSION_CORE, "ports/result-resource-use.ts");
const RESULT_RESOURCE_STORE_PORT = path.join(SESSION_CORE, "ports/result-resource-store.ts");
const RESULT_RESOURCE_RETENTION_PORT = path.join(SESSION_CORE, "ports/result-resource-retention.ts");
const OPERATION_RESOURCE_USE_ADAPTER = path.join(SESSION_SOURCE, "adapters/operation-resource-use.ts");
const MEMORY_RESULT_RESOURCE = path.join(SESSION_SOURCE, "testing/memory-result-resource.ts");
const OPERATION_PREPARATION = path.join(SESSION_CORE_DOMAIN, "operation-preparation.ts");
const OPERATION_SERVICE = path.join(SESSION_CORE, "application/operation-service.ts");
const OPERATION_EFFECTS_PORT = path.join(SESSION_CORE, "ports/operation-effects.ts");
const OPERATION_RESOURCE_USE_PORT = path.join(SESSION_CORE, "ports/operation-resource-use.ts");
const OPERATION_REPOSITORY = path.join(SESSION_CORE, "ports/operation-repository.ts");
const ATOMIC_OPERATION_REPOSITORY = path.join(SESSION_SOURCE, "adapters/atomic-operation-repository.ts");
const ITEM04_RESULT_RESOURCE_HOST = path.join(SDK_SOURCE, "host/tauri/item04-result-resource.ts");
const MEMORY_SESSION_OPERATION = path.join(SDK_SOURCE, "testing/item-04-memory/session-operation.ts");
const MEMORY_COMPOSITION = path.join(SDK_SOURCE, "testing/session-operation-resource.ts");
const RESOURCE_REFERENCE_TXN = path.join(SDK_SOURCE, "storage/resource-reference-txn.ts");
const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const DIRECTORY_EXTENSION = path.join(SESSION_SOURCE, "extensions/directory");
const DIRECTORY_ENTRY = path.join(DIRECTORY_EXTENSION, "domain/entry.ts");
const DIRECTORY_QUERY = path.join(DIRECTORY_EXTENSION, "domain/query.ts");
const DIRECTORY_CURSOR = path.join(DIRECTORY_EXTENSION, "domain/cursor.ts");
const DIRECTORY_PAGE = path.join(DIRECTORY_EXTENSION, "domain/page.ts");
const DIRECTORY_PURGE_PREVIEW = path.join(DIRECTORY_EXTENSION, "domain/purge-preview.ts");
const DIRECTORY_SOURCE = path.join(DIRECTORY_EXTENSION, "ports/source.ts");
const DIRECTORY_GET = path.join(DIRECTORY_EXTENSION, "application/get.ts");
const DIRECTORY_PAGES = path.join(DIRECTORY_EXTENSION, "application/pages.ts");
const DIRECTORY_TARGETS = Object.freeze([
  DIRECTORY_ENTRY,
  DIRECTORY_QUERY,
  DIRECTORY_CURSOR,
  DIRECTORY_PAGE,
  DIRECTORY_PURGE_PREVIEW,
  DIRECTORY_SOURCE,
  DIRECTORY_GET,
  DIRECTORY_PAGES,
]);
const DIRECTORY_OLD_STEMS = Object.freeze([
  "domain/session-directory-operation-counts",
  "domain/session-directory-last-activity",
  "domain/session-directory-entry",
  "domain/session-directory-p0-filter",
  "domain/session-directory-sort-primary",
  "domain/session-directory-query",
  "domain/session-directory-cursor-logical",
  "domain/session-directory-cursor-window",
  "domain/session-directory-cursor-bind",
  "domain/session-directory-cursor-identity",
  "domain/session-directory-after-cursor",
  "domain/session-directory-cursor-anchor",
  "domain/session-directory-first-page",
  "domain/session-directory-continuation-page",
  "domain/session-directory-page-uniq",
  "domain/session-directory-page-order",
  "domain/session-purge-preview-digest",
  "domain/session-purge-preview-expiry",
  "domain/session-directory-get-entry",
  "application/session-directory-source-entry",
  "application/session-directory-get",
  "application/session-directory-owner-bound-get",
  "application/session-directory-list-first-page",
  "application/session-directory-list-continuation",
  "application/session-directory-list-pages",
  "application/session-directory-archive",
  "application/session-directory-application",
  "application/session-directory-owner-bound-application",
  "ports/session-directory-source",
]);
const DIRECTORY_OLD_SOURCES = DIRECTORY_OLD_STEMS.map((stem) =>
  path.join(SESSION_SOURCE, `${stem}.ts`)
);
const FLAT_DOMAIN_AGGREGATE_CONSUMERS = new Set<string>();
const FLAT_DOMAIN_CLASSIFICATION_CONSUMERS = new Set<string>();
const APPLICATION_PORT_INDEX_CONSUMERS = new Set([
  DIRECTORY_ENTRY,
  DIRECTORY_QUERY,
  DIRECTORY_PURGE_PREVIEW,
  DIRECTORY_SOURCE,
]);
const KERNEL_CORE = path.join(SDK_SOURCE, "kernel/core");
const KERNEL_IDENTITY = path.join(SDK_SOURCE, "kernel/identity.ts");
const KERNEL_SHA256 = path.join(SDK_SOURCE, "kernel/sha256.ts");
const KERNEL_CLOCK = path.join(SDK_SOURCE, "kernel/clock.ts");
const KERNEL_RUNTIME_ERROR = path.join(SDK_SOURCE, "kernel/runtime-error.ts");
const KERNEL_CANONICAL_JSON = path.join(SDK_SOURCE, "kernel/canonical-json.ts");
const KERNEL_CANONICAL_INTEGER = path.join(SDK_SOURCE, "kernel/canonical-integer.ts");
const DIRECT_TESTS = [
  "attempt-state.test.ts",
  "attempt-usage-receipt-digests.test.ts",
  "memory-parity.test.ts",
  "operation-kind.test.ts",
  "operation-ref.test.ts",
  "operation-service.test.ts",
  "operation-state.test.ts",
  "preparation-fail-copy.test.ts",
  "preparation-fail-transition.test.ts",
  "preparation-finalize-proposal.test.ts",
  "preparation-stage-proposal.test.ts",
  "preparation-fail-cas.test.ts",
  "settle-attempt-usage-binding.test.ts",
  "settle-attempt-usage-receipt-get.test.ts",
  "session-domain.test.ts",
  "session-persistence.test.ts",
  "session-state.test.ts",
  "usage-settle-binding.test.ts",
].map((relative) => fileURLToPath(new URL(relative, import.meta.url)));
const EVENT_DIRECT_TESTS = [
  "canonical-event-source-union.test.ts",
  "event-journal.test.ts",
  "event-p0-api.test.ts",
  "event-subscription.test.ts",
  "memory-parity.test.ts",
].map((relative) => fileURLToPath(new URL(relative, import.meta.url)));
const RESULT_RESOURCE_DIRECT_TESTS = [
  "memory-parity.test.ts",
  "operation-dispatch-use.test.ts",
  "prepared-input-persist-record.test.ts",
  "prepared-input-read.test.ts",
  "prepared-input-recover.test.ts",
  "prepared-input-write-intent.test.ts",
  "prepared-input-write.test.ts",
  "prompt-intent-resource.test.ts",
  "resource-gc-purge.test.ts",
  "resource-retention-control-seed.test.ts",
  "result-resource-kind.test.ts",
  "result-resource-p0-api.test.ts",
  "result-resource-purpose.test.ts",
  "result-resource-retention-projection.test.ts",
  "result-resource-use-binding.test.ts",
  "result-resource.test.ts",
].map((relative) => fileURLToPath(new URL(relative, import.meta.url)));
const ITEM05_TEST_SOURCE = fileURLToPath(new URL("../item-05/", import.meta.url));
const ITEM04_TEST_SOURCE = fileURLToPath(new URL("./", import.meta.url));
const DIRECTORY_DIRECT_TESTS = Object.freeze([
  "session-directory-after-cursor.test.ts",
  "session-directory-continuation-page.test.ts",
  "session-directory-cursor-anchor.test.ts",
  "session-directory-cursor-bind.test.ts",
  "session-directory-cursor-identity.test.ts",
  "session-directory-cursor-logical.test.ts",
  "session-directory-cursor-window.test.ts",
  "session-directory-entry.test.ts",
  "session-directory-first-page.test.ts",
  "session-directory-get.test.ts",
  "session-directory-last-activity.test.ts",
  "session-directory-list-continuation.test.ts",
  "session-directory-list-first-page.test.ts",
  "session-directory-list-pages.test.ts",
  "session-directory-operation-counts.test.ts",
  "session-directory-owner-bound-get.test.ts",
  "session-directory-p0-api.test.ts",
  "session-directory-p0-filter.test.ts",
  "session-directory-page-order.test.ts",
  "session-directory-page-uniq.test.ts",
  "session-directory-query.test.ts",
  "session-directory-sort-primary.test.ts",
  "session-directory-source-entry.test.ts",
  "session-directory-source.test.ts",
  "session-purge-preview-digest.test.ts",
  "session-purge-preview-expiry.test.ts",
].map((name) => path.join(ITEM04_TEST_SOURCE, name)).sort());
const DIRECTORY_RETIRED_TESTS = Object.freeze([
  "session-directory-get-entry.test.ts",
  "session-directory-archive.test.ts",
  "session-directory-application.test.ts",
  "session-directory-owner-bound-application.test.ts",
].map((name) => path.join(ITEM04_TEST_SOURCE, name)));
const DIRECTORY_RETIRED_FIXTURES = Object.freeze([
  "session-directory-get-entry.v1.json",
  "session-directory-archive.v1.json",
  "session-directory-application.v1.json",
  "session-directory-owner-bound-application.v1.json",
].map((name) => path.join(ITEM04_TEST_SOURCE, "../fixtures/item-04", name)));
const EXPECTED_OPERATION_ITEM04_TESTS = [
  "attempt-usage-receipt-digests.test.ts",
  "canonical-event-source-union.test.ts",
  "m2-session-recovery.test.ts",
  "memory-parity.test.ts",
  "operation-command-replay-canonicalization.test.ts",
  "operation-dispatch-use.test.ts",
  "operation-p0-api.test.ts",
  "operation-preparation-retry.test.ts",
  "operation-service.test.ts",
  "operation-terminal-replay-evidence.test.ts",
  "preparation-begin-cas.test.ts",
  "preparation-begin-intent.test.ts",
  "preparation-begin-proposal.test.ts",
  "preparation-cancel-signal.test.ts",
  "preparation-deadline-check.test.ts",
  "preparation-deadline-gate.test.ts",
  "preparation-fail-cas.test.ts",
  "preparation-finalize-binding-cas.test.ts",
  "preparation-finalize-binding-object.test.ts",
  "preparation-finalize-cas.test.ts",
  "preparation-finalize-proposal.test.ts",
  "preparation-inspect.test.ts",
  "preparation-live-signal.test.ts",
  "preparation-stage-cas.test.ts",
  "preparation-stage-edge.test.ts",
  "preparation-stage-proposal.test.ts",
  "product-function-builder-fence.test.ts",
  "product-function-dispatch-auth.test.ts",
  "product-function-dispatch-header.test.ts",
  "product-function-dispatch-prepare.test.ts",
  "product-function-dispatch-profile.test.ts",
  "product-function-dispatch-route.test.ts",
  "product-function-execute-intent.test.ts",
  "product-function-prepared-attempt.test.ts",
  "product-function-prepared-request.test.ts",
  "product-function-prompt-persist.test.ts",
  "product-function-run-begin.test.ts",
  "product-function-run-lease.test.ts",
  "result-resource-production-composition.test.ts",
  "settle-attempt-usage-binding.test.ts",
  "settle-attempt-usage-receipt-get.test.ts",
].map((name) => path.join(ITEM04_TEST_SOURCE, name)).sort();
const EXPECTED_OPERATION_ITEM05_TESTS = [
  "prepare-pipeline.test.ts",
  "prepare-product-function-bind-persist.test.ts",
  "prepare-product-function-bind.test.ts",
  "prepare-product-function-binding-project.test.ts",
  "prepare-product-function-gate.test.ts",
  "prepare-product-function-halt.test.ts",
  "prepare-product-function-outcome.test.ts",
  "prepare-product-function-resume.test.ts",
  "prepare-product-function.test.ts",
  "run-function.test.ts",
  "run-product-function-begin.test.ts",
  "run-product-function-fence.test.ts",
  "run-product-function-prepared-attempt-admit.test.ts",
  "run-product-function-prepared-attempt-apply.test.ts",
  "run-product-function-prepared-attempt-attest.test.ts",
  "run-product-function-prepared-attempt-auth.test.ts",
  "run-product-function-prepared-attempt-band.test.ts",
  "run-product-function-prepared-attempt-belay.test.ts",
  "run-product-function-prepared-attempt-bind.test.ts",
  "run-product-function-prepared-attempt-bound.test.ts",
  "run-product-function-prepared-attempt-cast.test.ts",
  "run-product-function-prepared-attempt-cite.test.ts",
  "run-product-function-prepared-attempt-clamp.test.ts",
  "run-product-function-prepared-attempt-cleat.test.ts",
  "run-product-function-prepared-attempt-close.test.ts",
  "run-product-function-prepared-attempt-confirm.test.ts",
  "run-product-function-prepared-attempt-crack.test.ts",
  "run-product-function-prepared-attempt-dock.test.ts",
  "run-product-function-prepared-attempt-drop.test.ts",
  "run-product-function-prepared-attempt-face.test.ts",
  "run-product-function-prepared-attempt-fail.test.ts",
  "run-product-function-prepared-attempt-fold.test.ts",
  "run-product-function-prepared-attempt-fray.test.ts",
  "run-product-function-prepared-attempt-fuse.test.ts",
  "run-product-function-prepared-attempt-grip.test.ts",
  "run-product-function-prepared-attempt-halt.test.ts",
  "run-product-function-prepared-attempt-hem.test.ts",
  "run-product-function-prepared-attempt-hold.test.ts",
  "run-product-function-prepared-attempt-hook.test.ts",
  "run-product-function-prepared-attempt-intent.test.ts",
  "run-product-function-prepared-attempt-knot.test.ts",
  "run-product-function-prepared-attempt-lace.test.ts",
  "run-product-function-prepared-attempt-lock.test.ts",
  "run-product-function-prepared-attempt-look.test.ts",
  "run-product-function-prepared-attempt-loose.test.ts",
  "run-product-function-prepared-attempt-moor.test.ts",
  "run-product-function-prepared-attempt-note.test.ts",
  "run-product-function-prepared-attempt-peek.test.ts",
  "run-product-function-prepared-attempt-peg.test.ts",
  "run-product-function-prepared-attempt-pin.test.ts",
  "run-product-function-prepared-attempt-prep.test.ts",
  "run-product-function-prepared-attempt-prime.test.ts",
  "run-product-function-prepared-attempt-proof.test.ts",
  "run-product-function-prepared-attempt-quit.test.ts",
  "run-product-function-prepared-attempt-read.test.ts",
  "run-product-function-prepared-attempt-ready.test.ts",
  "run-product-function-prepared-attempt-record.test.ts",
  "run-product-function-prepared-attempt-rend.test.ts",
  "run-product-function-prepared-attempt-rip.test.ts",
  "run-product-function-prepared-attempt-rivet.test.ts",
  "run-product-function-prepared-attempt-route.test.ts",
  "run-product-function-prepared-attempt-scan.test.ts",
  "run-product-function-prepared-attempt-seal.test.ts",
  "run-product-function-prepared-attempt-seam.test.ts",
  "run-product-function-prepared-attempt-seat.test.ts",
  "run-product-function-prepared-attempt-seize.test.ts",
  "run-product-function-prepared-attempt-sight.test.ts",
  "run-product-function-prepared-attempt-slash.test.ts",
  "run-product-function-prepared-attempt-slide.test.ts",
  "run-product-function-prepared-attempt-slip.test.ts",
  "run-product-function-prepared-attempt-snag.test.ts",
  "run-product-function-prepared-attempt-snap.test.ts",
  "run-product-function-prepared-attempt-splice.test.ts",
  "run-product-function-prepared-attempt-split.test.ts",
  "run-product-function-prepared-attempt-stamp.test.ts",
  "run-product-function-prepared-attempt-stitch.test.ts",
  "run-product-function-prepared-attempt-stop.test.ts",
  "run-product-function-prepared-attempt-store.test.ts",
  "run-product-function-prepared-attempt-tack.test.ts",
  "run-product-function-prepared-attempt-tear.test.ts",
  "run-product-function-prepared-attempt-tie.test.ts",
  "run-product-function-prepared-attempt-twine.test.ts",
  "run-product-function-prepared-attempt-view.test.ts",
  "run-product-function-prepared-attempt-weld.test.ts",
  "run-product-function-prepared-attempt-wire.test.ts",
  "run-product-function-prepared-attempt-wrap.test.ts",
  "run-product-function-prepared-attempt-yank.test.ts",
  "run-product-function-prompt-assemble.test.ts",
  "run-product-function-prompt-build.test.ts",
  "run-product-function-prompt-encode.test.ts",
  "run-product-function-prompt-fact.test.ts",
  "run-product-function-prompt-handle.test.ts",
  "run-product-function-prompt-package.test.ts",
  "run-product-function-prompt-parse.test.ts",
  "run-product-function-prompt-preflight.test.ts",
  "run-product-function-prompt-receipt.test.ts",
  "run-product-function-prompt-recover.test.ts",
  "run-product-function-prompt-resolve.test.ts",
  "run-product-function-prompt-write.test.ts",
  "run-product-function-prompt.test.ts",
].map((name) => path.join(ITEM05_TEST_SOURCE, name)).sort();
const EXPECTED_OPERATION_DIRECT_TESTS = [
  ...EXPECTED_OPERATION_ITEM04_TESTS,
  ...EXPECTED_OPERATION_ITEM05_TESTS,
].sort();
const OBSERVED_OPERATION_DIRECT_TESTS = [ITEM04_TEST_SOURCE, ITEM05_TEST_SOURCE]
  .flatMap((directory) => readdirSync(directory)
    .filter((name) => name.endsWith(".test.ts"))
    .map((name) => path.join(directory, name)))
  .filter((file) => file !== fileURLToPath(import.meta.url))
  .filter((file) => /session\/(?:core\/application\/operation-service|core\/domain\/operation-preparation|adapters\/atomic-operation-repository)/u
    .test(readFileSync(file, "utf8")))
  .sort();
const ITEM05_RESULT_RESOURCE_TESTS = readdirSync(ITEM05_TEST_SOURCE)
  .filter((name) => name === "run-function.test.ts" ||
    /^run-product-function-(?:prepared-attempt|prompt)-.+\.test\.ts$/u.test(name) &&
      name !== "run-product-function-prompt-build.test.ts" &&
      name !== "run-product-function-prompt-policy.test.ts")
  .map((name) => path.join(ITEM05_TEST_SOURCE, name))
  .sort();
const LEGACY_FILES = [
  "attempt.ts",
  "operation.ts",
  "transitions.ts",
  "operation-ref.ts",
  "operation-kind.ts",
  "attempt-state.ts",
  "usage-settle-binding.ts",
  "session.ts",
  "session-state.ts",
  "session-persistence.ts",
].map((relative) => path.join(SESSION_SOURCE, "domain", relative));
const LEGACY_RESULT_RESOURCE_FILES = [
  path.join(SESSION_SOURCE, "domain/result-resource.ts"),
  path.join(SESSION_SOURCE, "domain/result-resource-retention.ts"),
  path.join(SESSION_SOURCE, "domain/result-resource-kind.ts"),
  path.join(SESSION_SOURCE, "domain/result-resource-purpose.ts"),
  path.join(SESSION_SOURCE, "domain/prepared-input-write-intent.ts"),
  path.join(SESSION_SOURCE, "domain/prepared-input-persist-record.ts"),
  path.join(SESSION_SOURCE, "domain/prompt-intent-resource.ts"),
  path.join(SESSION_SOURCE, "application/resource-service.ts"),
  path.join(SESSION_SOURCE, "application/resource-retention.ts"),
  path.join(SESSION_SOURCE, "ports/resource-prerequisites.ts"),
  path.join(SESSION_SOURCE, "ports/resource-use.ts"),
  path.join(SESSION_SOURCE, "ports/resource-store.ts"),
  path.join(SESSION_SOURCE, "ports/resource-retention.ts"),
  path.join(SDK_SOURCE, "testing/item-04-memory/resource.ts"),
];
const LEGACY_OPERATION_FILES = [
  path.join(SESSION_SOURCE, "application/operation-service.ts"),
  path.join(SESSION_SOURCE, "application/preparation-cancel-signal.ts"),
  path.join(SESSION_SOURCE, "application/preparation-live-signal.ts"),
  path.join(SESSION_SOURCE, "application/product-function-run-lease.ts"),
  path.join(SESSION_SOURCE, "ports/operation-repository.ts"),
  path.join(SESSION_SOURCE, "domain/preparation-begin-intent.ts"),
  path.join(SESSION_SOURCE, "domain/preparation-begin-proposal.ts"),
  path.join(SESSION_SOURCE, "domain/preparation-deadline-gate.ts"),
  path.join(SESSION_SOURCE, "domain/preparation-finalize-proposal.ts"),
  path.join(SESSION_SOURCE, "domain/preparation-stage-edge.ts"),
  path.join(SESSION_SOURCE, "domain/preparation-stage-proposal.ts"),
];
const LEGACY_SESSION_APPLICATION_PORT_FILES = [
  path.join(SESSION_SOURCE, "application/session-service.ts"),
  path.join(SESSION_SOURCE, "ports/session-repository.ts"),
  path.join(SESSION_SOURCE, "ports/session-effects.ts"),
];
const LEGACY_RECOVERY_FILES = [
  path.join(SESSION_SOURCE, "application/recovery-classifier.ts"),
  path.join(SESSION_SOURCE, "application/recovery-status.ts"),
  path.join(SESSION_SOURCE, "ports/recovery-status-source.ts"),
];
const LEGACY_EVENT_FILES = [
  path.join(SESSION_SOURCE, "domain/event.ts"),
  path.join(SESSION_SOURCE, "application/event-journal.ts"),
  path.join(SESSION_SOURCE, "application/event-subscription.ts"),
  path.join(SESSION_SOURCE, "ports/event-journal-store.ts"),
  path.join(SESSION_SOURCE, "ports/event-subscription-wake.ts"),
];
const LEGACY_SUFFIXES = Object.freeze([
  "/session/domain/attempt",
  "/session/domain/operation",
  "/session/domain/transitions",
  "/session/domain/operation-ref",
  "/session/domain/operation-kind",
  "/session/domain/attempt-state",
  "/session/domain/usage-settle-binding",
  "/session/domain/session",
  "/session/domain/session-state",
  "/session/domain/session-persistence",
  "/session/application/session-service",
  "/session/ports/session-repository",
  "/session/ports/session-effects",
  "/session/application/recovery-classifier",
  "/session/application/recovery-status",
  "/session/ports/recovery-status-source",
  "/session/domain/event",
  "/session/application/event-journal",
  "/session/application/event-subscription",
  "/session/ports/event-journal-store",
  "/session/ports/event-subscription-wake",
  "/session/domain/result-resource",
  "/session/domain/result-resource-retention",
  "/session/domain/result-resource-kind",
  "/session/domain/result-resource-purpose",
  "/session/domain/prepared-input-write-intent",
  "/session/domain/prepared-input-persist-record",
  "/session/domain/prompt-intent-resource",
  "/session/application/resource-service",
  "/session/application/resource-retention",
  "/session/ports/resource-prerequisites",
  "/session/ports/resource-use",
  "/session/ports/resource-store",
  "/session/ports/resource-retention",
  "/testing/item-04-memory/resource",
  "/session/application/operation-service",
  "/session/application/preparation-cancel-signal",
  "/session/application/preparation-live-signal",
  "/session/application/product-function-run-lease",
  "/session/ports/operation-repository",
  "/session/domain/preparation-begin-intent",
  "/session/domain/preparation-begin-proposal",
  "/session/domain/preparation-deadline-gate",
  "/session/domain/preparation-finalize-proposal",
  "/session/domain/preparation-stage-edge",
  "/session/domain/preparation-stage-proposal",
]);
const RESOLUTION_OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
};
const SESSION_LIFECYCLE_EXPORTS = Object.freeze([
  "SessionState",
  "SessionPersistence",
  "SessionSnapshot",
  "SessionCoreRecord",
  "CreateSessionCoreInput",
  "SessionKeyDestructionProof",
  "SessionKeyDisposition",
  "SessionStateCommand",
  "TransitionSessionCoreInput",
  "ProjectP0SessionSnapshotInput",
  "SessionDomainErrorCode",
  "SessionDomainResult",
  "createSessionCore",
  "transitionSessionCore",
  "projectP0SessionSnapshot",
] as const);
const SESSION_CLASSIFICATION_EXPORTS = Object.freeze([
  "SessionStateV1",
  "SessionStateValueV1",
  "SessionStateResultV1",
  "classifySessionStateV1",
  "SessionPersistenceV1",
  "SessionPersistenceValueV1",
  "SessionPersistenceResultV1",
  "classifySessionPersistenceV1",
] as const);
const SESSION_SERVICE_EXPORTS = Object.freeze([
  "SessionCreateInput",
  "SessionArchiveInput",
  "SessionMutationReceipt",
  "SessionBeginPurgeInput",
  "SessionFinishPurgeInput",
  "SessionRecoveryInspection",
  "SessionApplicationService",
  "createSessionApplicationService",
] as const);
const SESSION_REPOSITORY_EXPORTS = Object.freeze([
  "SessionCommandKind",
  "SessionCommandStage",
  "SessionStoredRecord",
  "SessionCommandRecord",
  "SessionCreateClaim",
  "SessionStoredEnvelope",
  "SessionCommandEnvelope",
  "SessionRepository",
] as const);
const RECOVERY_DOMAIN_EXPORTS = Object.freeze([
  "RecoveryCapabilityRequestV1",
  "RecoveryInspectionContext",
  "RecoverySourceCoverage",
  "RecoveryOperationFactV1",
  "RecoveryExternalOutcomeV1",
  "RecoveryAttemptFactV1",
  "RecoveryEventSummaryV1",
  "RecoveryResourceSummaryV1",
  "RecoveryOperationObservationV1",
  "RecoveryOperationObservationSeedV1",
  "RecoveryStatusScope",
  "RecoveryCapabilityVerdict",
  "RecoveryCapabilityTruthV1",
  "RecoveryCapabilityTruthSeedV1",
  "RecoveryResourceReadVerdictV1",
  "RecoveryResourceProjectionInputV1",
  "RecoveryDecision",
  "RecoveryHealth",
  "RecoveryReasonCode",
  "RecoveryClassification",
  "RecoveryClassifier",
  "buildRecoveryOperationObservationV1",
  "buildRecoveryCapabilityTruthV1",
  "buildRecoveryResourceProjectionV1",
  "createRecoveryClassifier",
] as const);
const RECOVERY_APPLICATION_EXPORTS = Object.freeze([
  "RecoveryStatusKind",
  "RecoveryStatusItem",
  "RecoveryStatusSnapshot",
  "RecoveryStatusApi",
  "RecoveryStatusWindowSeedV1",
  "buildRecoveryStatusWindowV1",
  "createRecoveryStatusApi",
] as const);
const RECOVERY_PORT_EXPORTS = Object.freeze([
  "RecoveryWindowCountsV1",
  "RecoveryStatusWindowV1",
  "RecoveryStatusSourcePort",
  "RecoveryCapabilityTruthPort",
  "RecoveryStatusClockReadingV1",
  "RecoveryStatusClockPort",
] as const);
const EVENT_DOMAIN_EXPORTS = Object.freeze([
  "CanonicalEventId",
  "EventCursor",
  "EventDigest",
  "SafeEventValue",
  "CanonicalEventSourceV1",
  "CanonicalEventIntentV1",
  "CanonicalEventRecordV1",
  "CanonicalEvent",
  "EventValidationVerdict",
  "CanonicalEventPayloadDescriptor",
  "CanonicalEventPayloadRegistry",
  "decodeCanonicalEventRefV1",
  "validateCanonicalEventIntent",
  "measureCanonicalSafeEventPayloadBytes",
  "materializeCanonicalEvent",
  "encodeCanonicalEvent",
  "decodeCanonicalEvent",
  "attachCanonicalEventCursor",
] as const);
const EVENT_DOMAIN_INDEX_EXPORTS = Object.freeze(
  EVENT_DOMAIN_EXPORTS.filter((name) => name !== "decodeCanonicalEventRefV1"),
);
const EVENT_JOURNAL_EXPORTS = Object.freeze([
  "AppendCanonicalEventInput",
  "CanonicalEventReceipt",
  "ReadCanonicalEventsInput",
  "CanonicalEventPage",
  "CanonicalEventJournalWriter",
  "CanonicalEventPageReader",
  "CanonicalEventJournal",
  "CanonicalEventRecoveryIntentRowV1",
  "CanonicalEventRecoveryInspectionKindV1",
  "CanonicalEventRecoveryInspectionV1",
  "CanonicalEventRecoveryInspectionReaderV1",
  "createCanonicalEventRecoveryInspectionReaderV1",
  "createCanonicalEventJournal",
] as const);
const M2_SESSION_HOST_CAPABILITY_TRUTH_EXPORTS = Object.freeze([
  "M2SessionHostCapabilityV1",
  "M2SessionHostCapabilityTruthV1",
  "M2SessionHostCapabilityTruthPortV1",
] as const);
const EVENT_SUBSCRIPTION_EXPORTS = Object.freeze([
  "DEFAULT_EVENT_SUBSCRIPTION_BUFFER_LIMIT",
  "MAX_EVENT_SUBSCRIPTION_BUFFER_LIMIT",
  "MAX_EVENT_SUBSCRIPTION_PAYLOAD_BYTES",
  "MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_RUNTIME",
  "MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_STREAM",
  "SubscribeCanonicalEventsInput",
  "CanonicalEventSubscription",
  "CanonicalEventSubscriber",
  "CanonicalEventReader",
  "createCanonicalEventSubscriber",
] as const);
const RESULT_RESOURCE_DOMAIN_EXPORTS = Object.freeze([
  "RESULT_RESOURCE_CHUNK_BYTES",
  "RESULT_RESOURCE_INDEX_ENTRIES_PER_PAGE",
  "RESULT_RESOURCE_MAX_RANGE_BYTES",
  "RESULT_RESOURCE_MAX_MANIFEST_BYTES",
  "RESULT_RESOURCE_MAX_LINEAGE_REFS",
  "RESULT_RESOURCE_MAX_LIST_LIMIT",
  "RESULT_RESOURCE_MAX_SOURCE_YIELD_BYTES",
  "RESULT_RESOURCE_MAX_BIND_REFS",
  "RESULT_RESOURCE_USE_GUARD_CANONICAL_LIMITS_V1",
  "ResultResourceUsePurpose",
  "Sha256Digest",
  "ResultResourceKind",
  "ResultResourceRetention",
  "ResultResourceRetentionControlV1",
  "ResultResourcePublishedManifestV1",
  "ResultResourceSnapshot",
  "validateResultResourcePublishedManifest",
  "validateResultResourceRetentionControl",
  "projectResultResourceSnapshot",
  "proposeResultResourceCreate",
  "proposeResultResourceRegeneration",
  "computeResultResourceManifestDigest",
  "computeResultResourceCommandFingerprint",
  "computeResultResourceUseGuardDigest",
  "computeResultResourceBatchGuardDigest",
] as const);
const RESULT_RESOURCE_CLASSIFICATION_EXPORTS = Object.freeze([
  "ResultResourceKindValueV1",
  "ResultResourceKindResultV1",
  "ResultResourceUsePurposeValueV1",
  "ResultResourceUsePurposeResultV1",
  "classifyResultResourceKindV1",
  "classifyResultResourceUsePurposeV1",
  "ResultResourceKind",
  "ResultResourceUsePurpose",
] as const);
const RESULT_RESOURCE_RETENTION_DOMAIN_EXPORTS = Object.freeze([
  "ResultResourceKeyDestructionProof",
  "encodeExactResourceRef",
  "encodeExactSessionRef",
  "computeResultResourceRetentionValueDigest",
  "computeResultResourceSetRetentionFingerprint",
  "computeExplicitReasonBindingDigest",
  "computeExpiredReasonBindingDigest",
  "computeSessionPurgeReasonBindingDigest",
  "computeOrphanReasonBindingDigest",
  "computeResultResourcePurgeFingerprint",
  "computeResultResourceOrphanPurgeFingerprint",
  "computeResultResourceGcScopeDigest",
  "computeResultResourceGcCandidateKey",
  "proposeResultResourceRetentionMutation",
  "acceptResultResourceKeyDestruction",
  "acceptResultResourceCleanup",
] as const);
const PREPARED_INPUT_WRITE_INTENT_EXPORTS = Object.freeze([
  "PreparedInputResourceWriteIntentValueV1",
  "PreparedInputResourceWriteIntentResultV1",
  "compilePreparedInputResourceWriteIntentV1",
] as const);
const PREPARED_INPUT_PERSIST_RECORD_EXPORTS = Object.freeze([
  "PreparedInputResourcePersistRecordValueV1",
  "PreparedInputResourcePersistRecordResultV1",
  "compilePreparedInputResourcePersistRecordV1",
] as const);
const PROMPT_INTENT_RESOURCE_EXPORTS = Object.freeze([
  "PromptIntentResourceWriteIntentValueV1",
  "PromptIntentResourceWriteIntentResultV1",
  "PromptIntentResourcePersistRecordValueV1",
  "PromptIntentResourcePersistRecordResultV1",
  "compilePromptIntentResourceWriteIntentV1",
  "compilePromptIntentResourcePersistRecordV1",
] as const);
const RESULT_RESOURCE_SERVICE_EXPORTS = Object.freeze([
  "ResultResourceCreateInput",
  "ResultResourceRegenerateInput",
  "ResultResourceListInput",
  "ResultResourceReadInput",
  "ResultResourcePage",
  "PreparedInputWriteInput",
  "PreparedInputWriteReceipt",
  "ResultResourceApi",
  "PreparedInputRecoverInput",
  "PreparedInputRecoverReceipt",
  "PreparedInputResourceWriter",
  "PromptIntentWriteInput",
  "PromptIntentWriteReceipt",
  "PromptIntentRecoverInput",
  "PromptIntentRecoverReceipt",
  "PromptIntentResourceWriter",
  "createResultResourceApplicationService",
  "createPreparedInputResourceWriter",
  "createPromptIntentResourceWriter",
  "ResultResourceReadStream",
] as const);
const RESULT_RESOURCE_RETENTION_APPLICATION_EXPORTS = Object.freeze([
  "ResultResourceRetentionMutationReceipt",
  "ResultResourcePurgeReceipt",
  "ResultResourceRetentionApplication",
  "createResultResourceRetentionApplication",
  "ResultResourceGcReceipt",
  "ResultResourceSessionPurgeImpact",
  "ResultResourceSessionPurgePort",
] as const);
const RESULT_RESOURCE_PREREQUISITES_EXPORTS = Object.freeze([
  "ResultResourceReadStream",
  "SessionResourceBinding",
  "AttemptResourceFence",
  "ResultResourceSessionBindingPort",
  "ResultResourceAttemptBindingPort",
  "PreparedAttemptResourceBinding",
  "PreparedAttemptBindingPort",
  "ResultResourceClockPort",
  "ResultResourceValidationReadPort",
] as const);
const RESULT_RESOURCE_USE_EXPORTS = Object.freeze([
  "ResultResourceUseBinding",
  "ResultResourceUseBindingPort",
  "ResourceUsePurposeV1",
  "OperationDispatchResourceUseV1",
] as const);
const RESULT_RESOURCE_STORE_EXPORTS = Object.freeze([
  "ResultResourceStageRef",
  "ResultResourceStoreCapabilities",
  "ResultResourceWriteInspection",
  "ResultResourceStorePort",
] as const);
const RESULT_RESOURCE_RETENTION_PORT_EXPORTS = Object.freeze([
  "resultResourceGcLeaseTokenBrand",
  "ResultResourceGcCursor",
  "ResultResourceOrphanStageRef",
  "ResultResourceGcLeaseToken",
  "ResultResourceGcScope",
  "StoredRetentionMutationReceiptV1",
  "StoredResourcePurgeReceiptV1",
  "RetentionCommandInspection",
  "ResultResourceGcCandidate",
  "ResultResourceRetentionStorePort",
  "ResultResourceDestroyedProof",
  "ResultResourceOrphanDestroyedProof",
  "ResultResourceDestructionInspection",
  "ResultResourceOrphanDestructionInspection",
  "ResultResourcePurgeEffectsPort",
  "ResultResourceGcLeasePort",
  "ResultResourceSessionPurgeImpact",
  "ResultResourceGcReceipt",
  "ResultResourceSessionPurgePort",
  "brandResultResourceGcCursor",
  "brandResultResourceOrphanStageRef",
  "brandResultResourceGcLeaseToken",
] as const);
const OPERATION_PREPARATION_EXPORTS = Object.freeze([
  "ProductFunctionPreparationBeginIntentValueV1",
  "ProductFunctionPreparationBeginIntentResultV1",
  "compileProductFunctionPreparationBeginIntentV1",
  "ProductFunctionPreparationBeginProposalValueV1",
  "ProductFunctionPreparationBeginProposalResultV1",
  "proposeProductFunctionPreparationBeginV1",
  "ProductFunctionPreparationDeadlineOutcomeV1",
  "ProductFunctionPreparationDeadlineValueV1",
  "ProductFunctionPreparationDeadlineResultV1",
  "classifyProductFunctionPreparationDeadlineV1",
  "ProductFunctionPreparationStageV1",
  "ProductFunctionPreparationFactKindV1",
  "ProductFunctionPreparationStageEdgeValueV1",
  "ProductFunctionPreparationStageEdgeResultV1",
  "classifyProductFunctionPreparationStageEdgeV1",
  "ProductFunctionPreparationStageFactV1",
  "ProductFunctionPreparationStageProposalValueV1",
  "ProductFunctionPreparationStageProposalResultV1",
  "proposeProductFunctionPreparationStageV1",
  "ProductFunctionPreparationFinalizeProposalValueV1",
  "ProductFunctionPreparationFinalizeProposalResultV1",
  "proposeProductFunctionPreparationFinalizeV1",
] as const);
const OPERATION_SERVICE_EXPORTS = Object.freeze([
  "ProductFunctionPreparationCancelledSignalReceipt",
  "ProductFunctionPreparationLiveSignalReceipt",
  "projectProductFunctionPreparationCancelledSignal",
  "PrepareOperationInput",
  "PrepareAttemptInput",
  "BeginProductFunctionPreparationInput",
  "CheckProductFunctionPreparationDeadlineInput",
  "ProductFunctionPreparationDeadlineCheckReceipt",
  "ProductFunctionPreparationDeadlineClockReceipt",
  "InspectProductFunctionPreparationInput",
  "ProductFunctionPreparationBindingDigestV1",
  "ProductFunctionPreparedAttemptInspectV1",
  "ProductFunctionPreparedRequestInspectV1",
  "ProductFunctionDispatchPrepareInspectV1",
  "ProductFunctionDispatchRouteInspectV1",
  "ProductFunctionDispatchAuthInspectV1",
  "ProductFunctionDispatchHeaderInspectV1",
  "ProductFunctionDispatchProfileInspectV1",
  "ProductFunctionRunInspectProjectionV1",
  "ProductFunctionPreparationInspectReceipt",
  "RecordProductFunctionPreparationStageInput",
  "FinalizeProductFunctionPreparationInput",
  "FinalizeProductFunctionPreparationBindingInput",
  "FinalizeProductFunctionPreparationBindingObjectInput",
  "BeginProductFunctionRunInput",
  "ReleaseProductFunctionRunLeaseInput",
  "FenceProductFunctionBuilderInvocationInput",
  "RecordProductFunctionPromptInput",
  "RecordProductFunctionPreparedAttemptInput",
  "RecordProductFunctionPreparedRequestInput",
  "RecordProductFunctionDispatchPrepareInput",
  "RecordProductFunctionDispatchRouteInput",
  "RecordProductFunctionDispatchAuthInput",
  "RecordProductFunctionDispatchHeaderInput",
  "RecordProductFunctionDispatchProfileInput",
  "RecordProductFunctionExecuteIntentInput",
  "MarkDispatchedInput",
  "MarkReceivingInput",
  "SettleAttemptOutcome",
  "SettleAttemptInput",
  "MarkAttemptUnknownInput",
  "ReconcileAttemptOutcome",
  "ReconcileAttemptInput",
  "CancelOperationInput",
  "FailOperationValidationInput",
  "FailProductFunctionPreparationInput",
  "FailAttemptPreparationInput",
  "InspectRetryableAttemptFailureInput",
  "RetryableAttemptFailureProjection",
  "RetryOperationInput",
  "OperationMutationDisposition",
  "OperationMutationReceipt",
  "ProductFunctionRunBeginOutcomeV1",
  "ProductFunctionRunBeginReceipt",
  "ProductFunctionRunLeaseReleaseReceipt",
  "OperationListInput",
  "OperationListPage",
  "OperationTerminalProjection",
  "OperationCommandPort",
  "OperationQueryApi",
  "OperationApplicationService",
  "createOperationApplicationService",
] as const);
const OPERATION_REPOSITORY_EXPORTS = Object.freeze([
  "OperationAcceptedClockV1",
  "OperationCommandKindV1",
  "OperationPreparationFinalizeBindingPayloadV1",
  "OperationPreparationStageFactV1",
  "OperationPreparationStagePayloadV1",
  "OperationPreparationBeginTotalPayloadV1",
  "ProductFunctionRunBeginPayloadV1",
  "ProductFunctionPromptPersistPayloadV1",
  "ProductFunctionPreparedAttemptPayloadV1",
  "ProductFunctionPreparedRequestPayloadV1",
  "ProductFunctionDispatchPreparePayloadV1",
  "ProductFunctionDispatchRoutePayloadV1",
  "ProductFunctionDispatchAuthPayloadV1",
  "ProductFunctionDispatchHeaderPayloadV1",
  "ProductFunctionDispatchProfilePayloadV1",
  "ProductFunctionExecuteIntentPayloadV1",
  "ProductFunctionBuilderFencePayloadV1",
  "ProductFunctionBuilderInvocationFactV1",
  "OperationCommandFactPayloadV1",
  "OperationCommandFactV1",
  "OperationStoredRecordV1",
  "OperationStoredEnvelope",
  "OperationRepositoryListInput",
  "OperationRepositoryPage",
  "OperationMutationGuard",
  "OperationRepository",
] as const);

function isInside(file: string, directory: string): boolean {
  const relative = path.relative(directory, file);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

function sourceFiles(directory: string): readonly string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

function parse(file: string, override?: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    override ?? readFileSync(file, "utf8"),
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
}

function sourceNamedExports(file: string, override?: string): readonly string[] {
  const names: string[] = [];
  for (const statement of parse(file, override).statements) {
    if (ts.isVariableStatement(statement) &&
      statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
      }
      continue;
    }
    if (
      !(
        ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement)
      ) ||
      statement.name === undefined ||
      statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) !== true
    ) {
      continue;
    }
    names.push(statement.name.text);
  }
  return names;
}

function sourceAllNamedExports(file: string, override?: string): readonly string[] {
  const names = [...sourceNamedExports(file, override)];
  for (const statement of parse(file, override).statements) {
    if (
      !ts.isExportDeclaration(statement) ||
      !statement.exportClause ||
      !ts.isNamedExports(statement.exportClause)
    ) {
      continue;
    }
    for (const element of statement.exportClause.elements) names.push(element.name.text);
  }
  return names;
}

function resultResourceSessionSecondDecoderSignals(source: string): readonly string[] {
  const sourceFile = parse(RESULT_RESOURCE_BINDINGS_ADAPTER, source);
  const declaration = sourceFile.statements.find((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === "validateSessionEnvelope"
  );
  if (!declaration) return ["validateSessionEnvelope-missing"];
  const functionSource = source.slice(declaration.getStart(sourceFile), declaration.end);
  const marker = "canonicalizeSessionStoredRecordV1(recordValue)";
  const markerOffset = functionSource.indexOf(marker);
  if (markerOffset < 0) return ["canonicalizer-call-missing"];
  const postCanonicalize = functionSource.slice(markerOffset + marker.length);
  const signals: string[] = [];
  if (/\brecordValue\b/u.test(postCanonicalize)) signals.push("raw-record-after-canonicalize");
  for (const field of [
    "schemaVersion",
    "acceptedClock",
    "persistence",
    "createdAtMs",
    "updatedAtMs",
  ] as const) {
    if (postCanonicalize.includes(`"${field}"`)) signals.push(field);
  }
  return signals;
}

function indexNamedExports(target: string, override?: string): readonly string[] {
  const names: string[] = [];
  for (const statement of parse(SESSION_CORE_INDEX, override).statements) {
    if (
      !ts.isExportDeclaration(statement) ||
      !statement.exportClause ||
      !ts.isNamedExports(statement.exportClause) ||
      !statement.moduleSpecifier ||
      !ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      continue;
    }
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      SESSION_CORE_INDEX,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    if (resolved === undefined || path.resolve(resolved) !== target) continue;
    for (const element of statement.exportClause.elements) {
      names.push(element.propertyName === undefined
        ? element.name.text
        : `${element.propertyName.text}:${element.name.text}`);
    }
  }
  return names.sort();
}

function moduleReferences(sourceFile: ts.SourceFile): readonly ModuleReference[] {
  const references: ModuleReference[] = [];
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "import" });
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "export-from" });
    } else if (
      ts.isImportEqualsDeclaration(statement) &&
      ts.isExternalModuleReference(statement.moduleReference) &&
      statement.moduleReference.expression &&
      ts.isStringLiteralLike(statement.moduleReference.expression)
    ) {
      references.push({ specifier: statement.moduleReference.expression.text, syntax: "import-equals" });
    }
  }
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      references.push({
        specifier: node.arguments.length >= 1 && ts.isStringLiteralLike(node.arguments[0]!)
          ? node.arguments[0].text
          : null,
        syntax: "dynamic-import",
      });
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
      references.push({
        specifier: node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0]!)
          ? node.arguments[0].text
          : null,
        syntax: "require",
      });
    } else if (
      ts.isIdentifier(node) && node.text === "require" &&
      !(ts.isCallExpression(node.parent) && node.parent.expression === node)
    ) {
      references.push({ specifier: null, syntax: "require-alias" });
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(sourceFile, visit);
  return references;
}

function resolvedEdges(
  files: readonly string[],
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const edges: ResolvedEdge[] = [];
  for (const fromFile of files) {
    for (const reference of moduleReferences(parse(fromFile, overrides.get(fromFile)))) {
      const resolved = reference.specifier === null
        ? undefined
        : ts.resolveModuleName(
            reference.specifier,
            fromFile,
            RESOLUTION_OPTIONS,
            ts.sys,
          ).resolvedModule?.resolvedFileName;
      edges.push({
        ...reference,
        fromFile,
        resolvedFile: resolved === undefined ? null : path.resolve(resolved),
      });
    }
  }
  return edges;
}

function allowedCoreTarget(file: string): boolean {
  return isInside(file, SESSION_CORE) || isInside(file, KERNEL_CORE) ||
    file === KERNEL_IDENTITY || file === KERNEL_SHA256 ||
    file === KERNEL_CLOCK || file === KERNEL_RUNTIME_ERROR ||
    file === KERNEL_CANONICAL_JSON || file === KERNEL_CANONICAL_INTEGER;
}

function coreDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(SESSION_CORE), overrides).filter((edge) =>
    edge.resolvedFile === null || !allowedCoreTarget(edge.resolvedFile),
  );
}

function isLegacySpecifier(specifier: string | null): boolean {
  if (specifier === null) return false;
  const normalized = specifier.replace(/\\/g, "/").replace(/\.(?:[cm]?js|tsx?)$/, "");
  return LEGACY_SUFFIXES.some((suffix) => normalized.endsWith(suffix)) ||
    DIRECTORY_OLD_STEMS.some((stem) =>
      normalized === stem ||
      normalized.endsWith(`/${stem}`) ||
      normalized.endsWith(`/session/${stem}`)
    ) ||
    /^(?:\.\.\/){2,}(?:domain\/(?:attempt|operation|transitions|operation-ref|operation-kind|attempt-state|usage-settle-binding|session|session-state|session-persistence|event|result-resource|result-resource-retention|result-resource-kind|result-resource-purpose|prepared-input-write-intent|prepared-input-persist-record|prompt-intent-resource)|application\/(?:event-journal|event-subscription|resource-service|resource-retention)|ports\/(?:event-journal-store|event-subscription-wake|resource-prerequisites|resource-use|resource-store|resource-retention))$/.test(normalized);
}

function directoryIncomingEdges(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const targets = new Set<string>(DIRECTORY_TARGETS);
  return resolvedEdges(
    sourceFiles(SDK_SOURCE).filter((file) => !targets.has(file)),
    overrides,
  ).filter((edge) => edge.resolvedFile !== null && targets.has(edge.resolvedFile));
}

function directoryDirectTests(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const targets = new Set<string>(DIRECTORY_TARGETS);
  return sourceFiles(ITEM04_TEST_SOURCE)
    .filter((file) => file !== fileURLToPath(import.meta.url))
    .filter((file) => resolvedEdges([file], overrides).some(
      (edge) => edge.resolvedFile !== null && targets.has(edge.resolvedFile),
    ))
    .sort();
}

function directoryLocalRefParserSignals(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const signals = new Set<string>();
  for (const file of [DIRECTORY_ENTRY, DIRECTORY_SOURCE, DIRECTORY_GET]) {
    function visit(node: ts.Node): void {
      const name =
        (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
        node.name !== undefined && ts.isIdentifier(node.name)
          ? node.name.text
          : undefined;
      if (
        name !== undefined &&
        /(?:readSessionRef|(?:Entry|Source|SourceEntry)(?:RefKeys|IdPattern))$/u.test(name)
      ) {
        signals.add(name);
      }
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, overrides.get(file)), visit);
  }
  return [...signals].sort();
}

function legacyDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges([...new Set([
    ...sourceFiles(SDK_SOURCE),
    ...DIRECT_TESTS,
    ...EVENT_DIRECT_TESTS,
    ...RESULT_RESOURCE_DIRECT_TESTS,
    ...ITEM05_RESULT_RESOURCE_TESTS,
    ...sourceFiles(ITEM04_TEST_SOURCE),
    ...sourceFiles(ITEM05_TEST_SOURCE),
  ])], overrides).filter((edge) => {
    const specifier = edge.specifier;
    return isLegacySpecifier(specifier) ||
    (edge.resolvedFile !== null && [
      ...LEGACY_FILES,
      ...LEGACY_RECOVERY_FILES,
      ...LEGACY_EVENT_FILES,
      ...LEGACY_OPERATION_FILES,
      ...LEGACY_RESULT_RESOURCE_FILES,
    ].includes(edge.resolvedFile)) ||
    (specifier !== null && LEGACY_SESSION_APPLICATION_PORT_FILES.some((legacy) => {
      const candidate = path.resolve(
        path.dirname(edge.fromFile),
        specifier.replace(/\.(?:[cm]?js|tsx?)$/, ".ts"),
      );
      return candidate === legacy;
    }));
  });
}

function deepImportViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const consumers = sourceFiles(SDK_SOURCE).filter((file) => !isInside(file, SESSION_CORE));
  return resolvedEdges(consumers, overrides).filter((edge) =>
    edge.resolvedFile !== null &&
    isInside(edge.resolvedFile, SESSION_CORE_DOMAIN) &&
    !(edge.resolvedFile === AGGREGATE && FLAT_DOMAIN_AGGREGATE_CONSUMERS.has(edge.fromFile)) &&
    !(edge.resolvedFile === SESSION_CLASSIFICATION && FLAT_DOMAIN_CLASSIFICATION_CONSUMERS.has(edge.fromFile)) &&
    !(edge.fromFile === ATOMIC_SESSION_REPOSITORY && edge.resolvedFile === SESSION_LIFECYCLE) &&
    !(edge.fromFile === EVENT_JOURNAL_ADAPTER && edge.resolvedFile === EVENT_DOMAIN) &&
    !(edge.fromFile === ITEM04_RESULT_RESOURCE_HOST && edge.resolvedFile === RESULT_RESOURCE_DOMAIN),
  );
}

function flatDomainCoreIndexViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(path.join(SESSION_SOURCE, "domain")), overrides).filter((edge) =>
    edge.resolvedFile === SESSION_CORE_INDEX,
  );
}

let baseDeclarationLocations: ReadonlyMap<string, readonly string[]> | undefined;

function collectDeclarationLocations(
  overrides: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  const locations = new Map<string, string[]>();
  for (const file of sourceFiles(SESSION_SOURCE)) {
    function visit(node: ts.Node): void {
      const name =
        (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ||
          ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) ||
          ts.isEnumDeclaration(node))
          ? node.name?.text
          : ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
          ? node.name.text
          : undefined;
      if (name !== undefined) locations.set(name, [...(locations.get(name) ?? []), file]);
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, overrides.get(file)), visit);
  }
  return locations;
}

function declarationLocations(
  name: string,
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  if (overrides.size > 0) return collectDeclarationLocations(overrides).get(name) ?? [];
  baseDeclarationLocations ??= collectDeclarationLocations(overrides);
  return baseDeclarationLocations.get(name) ?? [];
}

function literalUnionLocations(
  names: ReadonlySet<string>,
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const locations: string[] = [];
  for (const file of sourceFiles(SESSION_SOURCE)) {
    function visit(node: ts.Node): void {
      if (
        ts.isTypeAliasDeclaration(node) &&
        names.has(node.name.text) &&
        ts.isUnionTypeNode(node.type) &&
        node.type.types.every((member) => ts.isLiteralTypeNode(member) && ts.isStringLiteralLike(member.literal))
      ) {
        locations.push(`${file}#${node.name.text}`);
      }
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, overrides.get(file)), visit);
  }
  return locations;
}

function identifierCallCount(file: string, name: string, override?: string): number {
  let count = 0;
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      if (
        (ts.isIdentifier(expression) && expression.text === name) ||
        (ts.isPropertyAccessExpression(expression) && expression.name.text === name)
      ) {
        count += 1;
      }
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(file, override), visit);
  return count;
}

function localRefParserSignals(override?: string): readonly string[] {
  const signals = new Set<string>();
  function visit(node: ts.Node): void {
    if (
      ((ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
        node.name !== undefined && ts.isIdentifier(node.name) &&
        /(?:readExactDataValues|isOperationId|isRevision|OPERATION_ID_PATTERN|OPERATION_REF_KEYS)/.test(node.name.text))
    ) {
      signals.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(OPERATION_REF, override), visit);
  return [...signals].sort();
}

function multiNodeSccs(overrides: ReadonlyMap<string, string> = new Map()): readonly (readonly string[])[] {
  const files = sourceFiles(SESSION_SOURCE);
  const fileSet = new Set(files);
  const adjacency = new Map(files.map((file) => [
    file,
    resolvedEdges([file], overrides).flatMap((edge) =>
      edge.resolvedFile !== null && fileSet.has(edge.resolvedFile) ? [edge.resolvedFile] : []),
  ]));
  let nextIndex = 0;
  const indexByFile = new Map<string, number>();
  const lowByFile = new Map<string, number>();
  const stack: string[] = [];
  const stacked = new Set<string>();
  const groups: string[][] = [];
  function visit(file: string): void {
    indexByFile.set(file, nextIndex);
    lowByFile.set(file, nextIndex);
    nextIndex += 1;
    stack.push(file);
    stacked.add(file);
    for (const target of adjacency.get(file) ?? []) {
      if (!indexByFile.has(target)) {
        visit(target);
        lowByFile.set(file, Math.min(lowByFile.get(file)!, lowByFile.get(target)!));
      } else if (stacked.has(target)) {
        lowByFile.set(file, Math.min(lowByFile.get(file)!, indexByFile.get(target)!));
      }
    }
    if (lowByFile.get(file) !== indexByFile.get(file)) return;
    const group: string[] = [];
    while (stack.length > 0) {
      const member = stack.pop()!;
      stacked.delete(member);
      group.push(member);
      if (member === file) break;
    }
    if (group.length > 1) groups.push(group.sort());
  }
  for (const file of files) {
    if (!indexByFile.has(file)) visit(file);
  }
  return groups.sort((left, right) => left[0]!.localeCompare(right[0]!));
}

function indexTargets(override?: string): readonly string[] {
  const targets: string[] = [];
  for (const statement of parse(SESSION_CORE_INDEX, override).statements) {
    if (!ts.isExportDeclaration(statement)) continue;
    if (!statement.exportClause || !ts.isNamedExports(statement.exportClause) ||
      !statement.moduleSpecifier || !ts.isStringLiteralLike(statement.moduleSpecifier)) {
      targets.push("non-explicit");
      continue;
    }
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      SESSION_CORE_INDEX,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    targets.push(resolved === undefined ? "unresolved" : path.resolve(resolved));
  }
  return targets.sort();
}

function typeAliasShape(
  file: string,
  name: string,
  override?: string,
): Readonly<{ exported: boolean; members: readonly string[] }> | undefined {
  const source = parse(file, override);
  const declaration = source.statements.find(
    (statement): statement is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(statement) && statement.name.text === name,
  );
  if (!declaration) return undefined;
  const readonlyWrapper = ts.isTypeReferenceNode(declaration.type) &&
    ts.isIdentifier(declaration.type.typeName) &&
    declaration.type.typeName.text === "Readonly" &&
    declaration.type.typeArguments?.length === 1 &&
    ts.isTypeLiteralNode(declaration.type.typeArguments[0]!);
  const literal = readonlyWrapper
    ? declaration.type.typeArguments![0] as ts.TypeLiteralNode
    : ts.isTypeLiteralNode(declaration.type)
    ? declaration.type
    : undefined;
  if (!literal) return undefined;
  const exported = declaration.modifiers?.some(
    (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
  ) ?? false;
  const members = literal.members.map((member) => {
    if (
      !ts.isPropertySignature(member) ||
      member.questionToken !== undefined ||
      member.type === undefined ||
      !ts.isIdentifier(member.name) ||
      !readonlyWrapper &&
      member.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword) !== true
    ) {
      return "invalid";
    }
    return `${member.name.text}:${member.type.getText(source).replace(/\s+/g, "")}`;
  });
  return Object.freeze({ exported, members: Object.freeze(members) });
}

function unresolvedSessionEdges(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(SESSION_SOURCE), overrides).filter((edge) =>
    edge.specifier !== null && edge.resolvedFile === null,
  );
}

function semanticPortForbiddenSignals(override?: string): readonly string[] {
  const forbidden = new Set([
    "AtomicStorePort",
    "CanonicalStoreCodec",
    "CanonicalStoreData",
    "ClockReading",
    "SecureContentDestroyReceipt",
    "StoreCommit",
    "StoreCommitReceipt",
    "StoreGet",
    "StoreList",
    "StoredEnvelope",
  ]);
  const signals = new Set<string>();
  function visit(node: ts.Node): void {
    if (
      ts.isIdentifier(node) &&
      (forbidden.has(node.text) || /(?:lease|fence)/i.test(node.text))
    ) {
      signals.add(node.text);
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(SESSION_REPOSITORY_PORT, override), visit);
  return [...signals].sort();
}

function stringLiteralCount(file: string, value: string, override?: string): number {
  let count = 0;
  function visit(node: ts.Node): void {
    if (ts.isStringLiteralLike(node) && node.text === value) count += 1;
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(file, override), visit);
  return count;
}

function coreIndexImportViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(SESSION_CORE).filter((file) => file !== SESSION_CORE_INDEX), overrides)
    .filter((edge) => edge.resolvedFile === SESSION_CORE_INDEX);
}

function eventSemanticPortForbiddenSignals(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const forbidden = new Set([
    "JournalAppendReceipt",
    "JournalStorePort",
    "LeaseSnapshot",
    "LeaseStorePort",
    "OwnerScope",
    "RuntimeHostErrorCode",
    "physicalOffset",
    "streamKey",
  ]);
  const signals = new Set<string>();
  for (const file of [EVENT_JOURNAL_PORT, EVENT_WAKE_PORT]) {
    function visit(node: ts.Node): void {
      if (ts.isIdentifier(node) && (forbidden.has(node.text) || /(?:lease|fence)/i.test(node.text))) {
        signals.add(node.text);
      }
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, overrides.get(file)), visit);
  }
  return [...signals].sort();
}

function localEventRefParserSignals(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const signals = new Set<string>();
  for (const file of [EVENT_DOMAIN, EVENT_JOURNAL, EVENT_SUBSCRIPTION, EVENT_JOURNAL_ADAPTER]) {
    function visit(node: ts.Node): void {
      const name = (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
        node.name !== undefined && ts.isIdentifier(node.name) ? node.name.text : undefined;
      if (name !== undefined && /^(?:copyRef|copyStreamRef|decode.*Event.*Ref|decode.*Ref.*Event)$/i.test(name) &&
        name !== "decodeCanonicalEventRefV1") {
        signals.add(`${path.relative(REPO_ROOT, file)}#${name}`);
      }
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, overrides.get(file)), visit);
  }
  return [...signals].sort();
}

function foreignEventWriterCodecViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const forbiddenCalls = new Set([
    "createCanonicalEventJournal",
    "materializeCanonicalEvent",
    "encodeCanonicalEvent",
    "decodeCanonicalEvent",
    "attachCanonicalEventCursor",
  ]);
  const allowed = new Set([
    EVENT_DOMAIN,
    EVENT_JOURNAL,
    EVENT_SUBSCRIPTION,
    EVENT_JOURNAL_ADAPTER,
  ]);
  const violations: string[] = [];
  for (const file of sourceFiles(SDK_SOURCE)) {
    if (allowed.has(file) || isInside(file, path.join(SDK_SOURCE, "testing"))) continue;
    function visit(node: ts.Node): void {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && forbiddenCalls.has(node.expression.text)) {
        violations.push(`${path.relative(REPO_ROOT, file)}#${node.expression.text}`);
      }
      if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) && node.name !== undefined &&
        forbiddenCalls.has(node.name.text)) {
        violations.push(`${path.relative(REPO_ROOT, file)}#${node.name.text}`);
      }
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, overrides.get(file)), visit);
  }
  return violations.sort();
}

function foreignEventImportViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const eventTargets = new Set([
    EVENT_DOMAIN,
    EVENT_JOURNAL,
    EVENT_SUBSCRIPTION,
    EVENT_JOURNAL_PORT,
    EVENT_WAKE_PORT,
    EVENT_JOURNAL_ADAPTER,
    SESSION_CORE_INDEX,
  ]);
  const eventNames = new Set([
    ...EVENT_DOMAIN_EXPORTS,
    ...EVENT_JOURNAL_EXPORTS,
    ...EVENT_SUBSCRIPTION_EXPORTS,
    "EventJournalStorePort",
    "EventJournalWakeOutcome",
    "EventJournalWakePort",
    "createEventJournalStore",
  ]);
  const observabilityReadProjection = new Set([
    "CanonicalEvent",
    "CanonicalEventPage",
    "CanonicalEventPageReader",
    "EventCursor",
    "ReadCanonicalEventsInput",
  ]);
  const violations: string[] = [];
  for (const file of sourceFiles(SDK_SOURCE)) {
    if (isInside(file, SESSION_SOURCE) || isInside(file, path.join(SDK_SOURCE, "testing"))) continue;
    for (const statement of parse(file, overrides.get(file)).statements) {
      if (!ts.isImportDeclaration(statement) || !statement.importClause ||
        !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
      const target = ts.resolveModuleName(
        statement.moduleSpecifier.text,
        file,
        RESOLUTION_OPTIONS,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      if (!target || !eventTargets.has(path.resolve(target))) continue;
      const bindings = statement.importClause.namedBindings;
      const names = bindings && ts.isNamedImports(bindings)
        ? bindings.elements.map((element) => element.propertyName?.text ?? element.name.text)
          .filter((name) => eventNames.has(name))
        : [];
      for (const name of names) {
        if (isInside(file, path.join(SDK_SOURCE, "observability")) && observabilityReadProjection.has(name)) {
          continue;
        }
        violations.push(`${path.relative(REPO_ROOT, file)}#${name}`);
      }
    }
  }
  return violations.sort();
}

type DiagnosticKey = `${string}#TS${number}`;

function broadStrictDiagnosticMultiset(): Readonly<{
  status: number | null;
  stderr: string;
  keys: readonly DiagnosticKey[];
}> {
  const compiler = path.join(REPO_ROOT, "node_modules/typescript/bin/tsc");
  const roots = [
    "packages/sdk/src/testing/session-operation-resource.ts",
    "packages/sdk/src/session/public/preparation-receipts.ts",
  ];
  const child = spawnSync(process.execPath, [
    compiler,
    "--noEmit",
    "--pretty", "false",
    "--strict",
    "--noUncheckedIndexedAccess",
    "--exactOptionalPropertyTypes",
    "--useUnknownInCatchVariables",
    "--verbatimModuleSyntax",
    "--isolatedModules",
    "--noEmitOnError",
    "--forceConsistentCasingInFileNames",
    "--skipLibCheck", "false",
    "--target", "ES2024",
    "--module", "NodeNext",
    "--moduleResolution", "NodeNext",
    "--lib", "ES2024,DOM,DOM.Iterable",
    "--types", "node,vitest",
    ...roots,
  ], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 180_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const keys: DiagnosticKey[] = [];
  for (const line of child.stdout.split(/\r?\n/u)) {
    const match = line.match(/^(.+?)\(\d+,\d+\): error TS(\d+):/u);
    if (!match?.[1] || !match[2]) continue;
    const relative = path.relative(REPO_ROOT, path.resolve(REPO_ROOT, match[1])).replace(/\\/gu, "/");
    keys.push(`${relative}#TS${Number(match[2])}`);
  }
  return Object.freeze({ status: child.status, stderr: child.stderr, keys: Object.freeze(keys.sort()) });
}

describe("WO-ITEM-04-022 Session ResultResource semantic core / Operation adapter topology", () => {
  it("removes all legacy owners/specifiers and exposes one explicit core index", () => {
    expect(LEGACY_FILES.filter(existsSync)).toEqual([]);
    expect(LEGACY_SESSION_APPLICATION_PORT_FILES.filter(existsSync)).toEqual([]);
    expect(LEGACY_RECOVERY_FILES.filter(existsSync)).toEqual([]);
    expect(LEGACY_EVENT_FILES.filter(existsSync)).toEqual([]);
    expect(LEGACY_OPERATION_FILES.filter(existsSync)).toEqual([]);
    expect(LEGACY_RESULT_RESOURCE_FILES.filter(existsSync)).toEqual([]);
    expect(legacyDependencyViolations()).toEqual([]);
    expect(indexTargets()).toEqual([
      AGGREGATE,
      AGGREGATE,
      OPERATION_CLASSIFICATION,
      OPERATION_CLASSIFICATION,
      OPERATION_REF,
      OPERATION_REF,
      SESSION_LIFECYCLE,
      SESSION_LIFECYCLE,
      SESSION_CLASSIFICATION,
      SESSION_CLASSIFICATION,
      SESSION_SERVICE,
      SESSION_SERVICE,
      SESSION_EFFECTS_PORT,
      SESSION_REPOSITORY_PORT,
      RECOVERY_DOMAIN,
      RECOVERY_DOMAIN,
      RECOVERY_APPLICATION,
      RECOVERY_APPLICATION,
      RECOVERY_PORT,
      M2_SESSION_HOST_CAPABILITY_TRUTH_PORT,
      EVENT_DOMAIN,
      EVENT_DOMAIN,
      EVENT_JOURNAL,
      EVENT_JOURNAL,
      EVENT_SUBSCRIPTION,
      EVENT_SUBSCRIPTION,
      EVENT_JOURNAL_PORT,
      EVENT_WAKE_PORT,
      RESULT_RESOURCE_DOMAIN,
      RESULT_RESOURCE_DOMAIN,
      RESULT_RESOURCE_CLASSIFICATION,
      RESULT_RESOURCE_CLASSIFICATION,
      RESULT_RESOURCE_RETENTION_DOMAIN,
      RESULT_RESOURCE_RETENTION_DOMAIN,
      PREPARED_INPUT_WRITE_INTENT,
      PREPARED_INPUT_WRITE_INTENT,
      PREPARED_INPUT_PERSIST_RECORD,
      PREPARED_INPUT_PERSIST_RECORD,
      PROMPT_INTENT_RESOURCE,
      PROMPT_INTENT_RESOURCE,
      RESULT_RESOURCE_SERVICE,
      RESULT_RESOURCE_SERVICE,
      RESULT_RESOURCE_RETENTION_APPLICATION,
      RESULT_RESOURCE_RETENTION_APPLICATION,
      RESULT_RESOURCE_PREREQUISITES_PORT,
      RESULT_RESOURCE_USE_PORT,
      RESULT_RESOURCE_STORE_PORT,
      RESULT_RESOURCE_RETENTION_PORT,
      RESULT_RESOURCE_RETENTION_PORT,
      OPERATION_PREPARATION,
      OPERATION_PREPARATION,
      OPERATION_SERVICE,
      OPERATION_SERVICE,
      OPERATION_EFFECTS_PORT,
      OPERATION_RESOURCE_USE_PORT,
      OPERATION_REPOSITORY,
    ].sort());
  });

  it("keeps aggregate, classification, Operation ref, and Session owners exact", () => {
    for (const name of [
      "AttemptRecordV1",
      "OperationRecordV1",
      "OperationAttemptCommandV1",
      "OperationDomainResult",
      "transitionOperation",
      "createOperation",
      "retryOperationAsNew",
      "projectAttemptSnapshot",
      "projectOperationSnapshot",
      "compileUsageSettleBindingV1",
    ]) {
      expect(declarationLocations(name)).toEqual([AGGREGATE]);
    }
    for (const name of [
      "OperationKindV1",
      "AttemptStateV1",
      "classifyOperationKindV1",
      "classifyAttemptStateV1",
    ]) {
      expect(declarationLocations(name)).toEqual([OPERATION_CLASSIFICATION]);
    }
    expect(declarationLocations("OperationRefValidationResult")).toEqual([OPERATION_REF]);
    expect(declarationLocations("validateOperationRef")).toEqual([OPERATION_REF]);
    for (const name of SESSION_LIFECYCLE_EXPORTS) {
      expect(declarationLocations(name)).toEqual([SESSION_LIFECYCLE]);
    }
    for (const name of SESSION_CLASSIFICATION_EXPORTS) {
      expect(declarationLocations(name)).toEqual([SESSION_CLASSIFICATION]);
    }
    expect(sourceNamedExports(SESSION_LIFECYCLE)).toEqual(SESSION_LIFECYCLE_EXPORTS);
    expect(sourceNamedExports(SESSION_CLASSIFICATION)).toEqual(SESSION_CLASSIFICATION_EXPORTS);
    expect(indexNamedExports(SESSION_LIFECYCLE)).toEqual([...SESSION_LIFECYCLE_EXPORTS].sort());
    expect(indexNamedExports(SESSION_CLASSIFICATION)).toEqual([...SESSION_CLASSIFICATION_EXPORTS].sort());
    expect(sourceNamedExports(SESSION_SERVICE)).toEqual(SESSION_SERVICE_EXPORTS);
    expect(sourceNamedExports(SESSION_REPOSITORY_PORT)).toEqual(SESSION_REPOSITORY_EXPORTS);
    expect(sourceNamedExports(SESSION_EFFECTS_PORT)).toEqual(["SessionEffectsPort"]);
    expect(sourceNamedExports(ATOMIC_SESSION_REPOSITORY)).toEqual([
      "canonicalizeSessionStoredRecordV1",
      "createAtomicSessionRepository",
    ]);
    expect(indexNamedExports(SESSION_SERVICE)).toEqual([...SESSION_SERVICE_EXPORTS].sort());
    expect(indexNamedExports(SESSION_REPOSITORY_PORT)).toEqual([...SESSION_REPOSITORY_EXPORTS].sort());
    expect(indexNamedExports(SESSION_EFFECTS_PORT)).toEqual(["SessionEffectsPort"]);
    expect(sourceNamedExports(RECOVERY_DOMAIN)).toEqual(RECOVERY_DOMAIN_EXPORTS);
    expect(sourceNamedExports(RECOVERY_APPLICATION)).toEqual(RECOVERY_APPLICATION_EXPORTS);
    expect(sourceNamedExports(RECOVERY_PORT)).toEqual(RECOVERY_PORT_EXPORTS);
    expect(sourceNamedExports(M2_SESSION_HOST_CAPABILITY_TRUTH_PORT)).toEqual(
      M2_SESSION_HOST_CAPABILITY_TRUTH_EXPORTS,
    );
    expect(indexNamedExports(RECOVERY_DOMAIN)).toEqual([...RECOVERY_DOMAIN_EXPORTS].sort());
    expect(indexNamedExports(RECOVERY_APPLICATION)).toEqual([...RECOVERY_APPLICATION_EXPORTS].sort());
    expect(indexNamedExports(RECOVERY_PORT)).toEqual([...RECOVERY_PORT_EXPORTS].sort());
    expect(indexNamedExports(M2_SESSION_HOST_CAPABILITY_TRUTH_PORT)).toEqual(
      [...M2_SESSION_HOST_CAPABILITY_TRUTH_EXPORTS].sort(),
    );
    for (const name of RECOVERY_DOMAIN_EXPORTS) {
      expect(declarationLocations(name).filter((file) => isInside(file, SESSION_CORE))).toEqual([RECOVERY_DOMAIN]);
    }
    for (const name of RECOVERY_APPLICATION_EXPORTS) {
      expect(declarationLocations(name).filter((file) => isInside(file, SESSION_CORE))).toEqual([RECOVERY_APPLICATION]);
    }
    for (const name of RECOVERY_PORT_EXPORTS) {
      expect(declarationLocations(name).filter((file) => isInside(file, SESSION_CORE))).toEqual([RECOVERY_PORT]);
    }
    for (const name of M2_SESSION_HOST_CAPABILITY_TRUTH_EXPORTS) {
      expect(declarationLocations(name).filter((file) => isInside(file, SESSION_CORE))).toEqual([
        M2_SESSION_HOST_CAPABILITY_TRUTH_PORT,
      ]);
    }
    for (const name of SESSION_SERVICE_EXPORTS) {
      expect(declarationLocations(name)).toEqual([SESSION_SERVICE]);
    }
    for (const name of SESSION_REPOSITORY_EXPORTS) {
      expect(declarationLocations(name)).toEqual([SESSION_REPOSITORY_PORT]);
    }
    expect(declarationLocations("SessionEffectsPort")).toEqual([SESSION_EFFECTS_PORT]);
    expect(declarationLocations("createAtomicSessionRepository")).toEqual([ATOMIC_SESSION_REPOSITORY]);
    expect(declarationLocations("canonicalizeSessionStoredRecordV1")).toEqual([ATOMIC_SESSION_REPOSITORY]);
    expect(declarationLocations("encodeSessionStoredRecordV1")).toEqual([]);
    expect(indexNamedExports(ATOMIC_SESSION_REPOSITORY)).toEqual([]);
    expect(readFileSync(SESSION_PACKAGE_ENTRY, "utf8")).not.toContain("canonicalizeSessionStoredRecordV1");
  });

  it("freezes every Event source export and excludes the private ref decoder from core index", () => {
    expect(sourceNamedExports(EVENT_DOMAIN)).toEqual(EVENT_DOMAIN_EXPORTS);
    expect(sourceNamedExports(EVENT_JOURNAL)).toEqual(EVENT_JOURNAL_EXPORTS);
    expect(sourceNamedExports(EVENT_SUBSCRIPTION)).toEqual(EVENT_SUBSCRIPTION_EXPORTS);
    expect(sourceNamedExports(EVENT_JOURNAL_PORT)).toEqual(["EventJournalStorePort"]);
    expect(sourceNamedExports(EVENT_WAKE_PORT)).toEqual([
      "EventJournalWakeOutcome",
      "EventJournalWakePort",
    ]);
    expect(sourceNamedExports(EVENT_JOURNAL_ADAPTER)).toEqual(["createEventJournalStore"]);
    expect(indexNamedExports(EVENT_DOMAIN)).toEqual([...EVENT_DOMAIN_INDEX_EXPORTS].sort());
    expect(indexNamedExports(EVENT_JOURNAL)).toEqual([...EVENT_JOURNAL_EXPORTS].sort());
    expect(indexNamedExports(EVENT_SUBSCRIPTION)).toEqual([...EVENT_SUBSCRIPTION_EXPORTS].sort());
    expect(indexNamedExports(EVENT_JOURNAL_PORT)).toEqual(["EventJournalStorePort"]);
    expect(indexNamedExports(EVENT_WAKE_PORT)).toEqual([
      "EventJournalWakeOutcome",
      "EventJournalWakePort",
    ]);
    expect(indexNamedExports(EVENT_DOMAIN)).not.toContain("decodeCanonicalEventRefV1");
  });

  it("keeps one Event codec, Journal, cursor, semantic Port, adapter, and ref decoder owner", () => {
    for (const name of [
      "decodeCanonicalEventRefV1",
      "validateCanonicalEventIntent",
      "measureCanonicalSafeEventPayloadBytes",
      "materializeCanonicalEvent",
      "encodeCanonicalEvent",
      "decodeCanonicalEvent",
      "attachCanonicalEventCursor",
    ]) {
      expect(declarationLocations(name)).toEqual([EVENT_DOMAIN]);
    }
    expect(declarationLocations("createCanonicalEventJournal")).toEqual([EVENT_JOURNAL]);
    expect(declarationLocations("encodeCursor")).toEqual([EVENT_JOURNAL]);
    expect(declarationLocations("decodeCursor")).toEqual([EVENT_JOURNAL]);
    expect(declarationLocations("createCanonicalEventSubscriber")).toEqual([EVENT_SUBSCRIPTION]);
    expect(declarationLocations("EventJournalStorePort")).toEqual([EVENT_JOURNAL_PORT]);
    expect(declarationLocations("EventJournalWakePort")).toEqual([EVENT_WAKE_PORT]);
    expect(declarationLocations("createEventJournalStore")).toEqual([EVENT_JOURNAL_ADAPTER]);
    expect(localEventRefParserSignals()).toEqual([]);
    expect(eventSemanticPortForbiddenSignals()).toEqual([]);
    expect(foreignEventWriterCodecViolations()).toEqual([]);
    expect(foreignEventImportViolations()).toEqual([]);
    for (const consumer of [EVENT_DOMAIN, EVENT_JOURNAL, EVENT_SUBSCRIPTION, EVENT_JOURNAL_ADAPTER]) {
      expect(identifierCallCount(consumer, "decodeCanonicalEventRefV1")).toBeGreaterThan(0);
    }
  });

  it("freezes the slash-compatible exact Event ref grammar with fresh frozen verdicts", () => {
    const input = { kind: "event-stream", id: "threads/alpha:event_1", revision: 1 };
    const first = decodeCanonicalEventRefV1(input, "event-stream");
    const second = decodeCanonicalEventRefV1(input, "event-stream");
    expect(first).toEqual({ ok: true, value: input });
    expect(second).toEqual(first);
    expect(Object.isFrozen(first)).toBe(true);
    expect(first.ok && Object.isFrozen(first.value)).toBe(true);
    expect(first.ok && first.value).not.toBe(input);
    expect(first.ok && second.ok && first.value).not.toBe(second.ok ? second.value : undefined);

    for (const mutant of [
      { kind: "event-stream", id: "/leading", revision: 1 },
      { kind: "event-stream", id: "trailing?", revision: 1 },
      { kind: "operation", id: "threads/alpha", revision: 1 },
      { kind: "event-stream", id: "threads/alpha", revision: 0 },
      { kind: "event-stream", id: "threads/alpha", revision: 1, extra: true },
      Object.create({ kind: "event-stream", id: "threads/alpha", revision: 1 }),
    ]) {
      const verdict = decodeCanonicalEventRefV1(mutant, "event-stream");
      expect(verdict).toEqual({ ok: false, code: "EVENT_INVALID" });
      expect(Object.isFrozen(verdict)).toBe(true);
    }
  });

  it("closes core dependencies, consumer imports, SCCs, aliases, and ExactRef delegation", () => {
    expect(coreDependencyViolations()).toEqual([]);
    expect(coreIndexImportViolations()).toEqual([]);
    expect(unresolvedSessionEdges()).toEqual([]);
    expect(deepImportViolations()).toEqual([]);
    expect(flatDomainCoreIndexViolations()).toEqual([]);
    expect(multiNodeSccs()).toEqual([]);
    expect(literalUnionLocations(new Set(["OperationKind", "OperationKindV1"]))).toEqual([
      `${AGGREGATE}#OperationKind`,
    ]);
    expect(literalUnionLocations(new Set(["AttemptState", "AttemptStateV1"]))).toEqual([
      `${AGGREGATE}#AttemptState`,
    ]);
    expect(literalUnionLocations(new Set(["SessionState", "SessionStateV1"]))).toEqual([
      `${SESSION_LIFECYCLE}#SessionState`,
    ]);
    expect(literalUnionLocations(new Set(["SessionPersistence", "SessionPersistenceV1"]))).toEqual([
      `${SESSION_LIFECYCLE}#SessionPersistence`,
    ]);
    expect(localRefParserSignals()).toEqual([]);
    expect(identifierCallCount(OPERATION_REF, "decodeExactRefV1")).toBe(1);
    expect(identifierCallCount(RECOVERY_DOMAIN, "validateOperationRef")).toBe(1);
    expect(identifierCallCount(RECOVERY_DOMAIN, "validateAttemptRef")).toBe(1);
    expect(identifierCallCount(RECOVERY_DOMAIN, "decodeExactRefV1")).toBe(1);
    expect(identifierCallCount(RECOVERY_DOMAIN, "decodeCanonicalEventRefV1")).toBe(1);
    expect(identifierCallCount(RECOVERY_APPLICATION, "decodeExactRefV1")).toBe(2);
    const recoveryDomainEdges = resolvedEdges([RECOVERY_DOMAIN]);
    expect(recoveryDomainEdges.some((edge) => edge.resolvedFile === RECOVERY_PORT)).toBe(false);
    expect(recoveryDomainEdges.some((edge) => edge.resolvedFile === EVENT_DOMAIN)).toBe(true);
    const recoveryApplicationEdges = resolvedEdges([RECOVERY_APPLICATION]);
    expect(recoveryApplicationEdges.some((edge) => edge.resolvedFile === RECOVERY_DOMAIN)).toBe(true);
    expect(recoveryApplicationEdges.some((edge) => edge.resolvedFile === RECOVERY_PORT)).toBe(true);
    expect(resolvedEdges([RECOVERY_DOMAIN, RECOVERY_APPLICATION, RECOVERY_PORT]).some((edge) =>
      edge.resolvedFile?.includes(`${path.sep}host${path.sep}`),
    )).toBe(false);
    for (const consumer of APPLICATION_PORT_INDEX_CONSUMERS) {
      expect(resolvedEdges([consumer]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(true);
    }
    for (const consumer of [SESSION_SERVICE, SESSION_REPOSITORY_PORT, SESSION_EFFECTS_PORT]) {
      expect(resolvedEdges([consumer]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(false);
    }
    for (const consumer of FLAT_DOMAIN_CLASSIFICATION_CONSUMERS) {
      expect(resolvedEdges([consumer]).some((edge) => edge.resolvedFile === SESSION_CLASSIFICATION)).toBe(true);
    }
  });

  it.each([
    ["static import", `import "../../domain/operation.js";`, "import"],
    ["export-from", `export * from "../../domain/transitions.js";`, "export-from"],
    ["import-equals", `import old = require("../../domain/attempt.js");`, "import-equals"],
    ["dynamic import", `void import("../../domain/operation-ref.js");`, "dynamic-import"],
    ["require", `const old = require("../../domain/operation-kind.js");`, "require"],
  ] as const)("rejects the old %s mutant", (_label, source, syntax) => {
    const violations = legacyDependencyViolations(new Map([[OPERATION_CLASSIFICATION, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      fromFile: OPERATION_CLASSIFICATION,
      resolvedFile: null,
      syntax,
    });
  });

  it.each([
    ["static import", `import "../../domain/session.js";`, "import"],
    ["export-from", `export * from "../../domain/session-state.js";`, "export-from"],
    ["import-equals", `import old = require("../../domain/session-persistence.js");`, "import-equals"],
    ["dynamic import", `void import("../../domain/session.js");`, "dynamic-import"],
    ["require", `const old = require("../../domain/session-state.js");`, "require"],
  ] as const)("rejects the old Session %s mutant", (_label, source, syntax) => {
    const violations = legacyDependencyViolations(new Map([[SESSION_CLASSIFICATION, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      fromFile: SESSION_CLASSIFICATION,
      resolvedFile: null,
      syntax,
    });
  });

  it.each([
    ["service", `import "../../application/session-service.js";`],
    ["repository", `export * from "../../ports/session-repository.js";`],
    ["effects", `void import("../../ports/session-effects.js");`],
  ] as const)("rejects the old Session %s path mutant", (_label, source) => {
    expect(legacyDependencyViolations(new Map([[SESSION_SERVICE, source]]))).toHaveLength(1);
  });

  it.each([
    ["Domain", `import "../../domain/event.js";`],
    ["Journal", `export * from "../../application/event-journal.js";`],
    ["Subscription", `void import("../../application/event-subscription.js");`],
    ["Store", `const old = require("../../ports/event-journal-store.js");`],
    ["wake", `import old = require("../../ports/event-subscription-wake.js");`],
  ] as const)("rejects the old Event %s path mutant", (_label, source) => {
    expect(legacyDependencyViolations(new Map([[EVENT_DOMAIN, source]]))).toHaveLength(1);
  });

  it.each([
    ["testing", `import "../session/core/domain/recovery.js";`, MEMORY_COMPOSITION, RECOVERY_DOMAIN],
    ["foreign", `import "../../../session/core/domain/operation-ref.js";`,
      path.join(SDK_SOURCE, "model/core/domain/model-call.ts"), OPERATION_REF],
  ] as const)("rejects the %s direct core deep-import mutant", (_kind, source, mutant, expectedTarget) => {
    const violations = deepImportViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]!.resolvedFile).toBe(expectedTarget);
  });

  it("keeps preparation on its core Domain owner and rejects a core-index mutant", () => {
    expect(resolvedEdges([OPERATION_PREPARATION]).some((edge) => edge.resolvedFile === AGGREGATE)).toBe(true);
    const preparation = readFileSync(OPERATION_PREPARATION, "utf8");
    const violations = coreIndexImportViolations(new Map([
      [OPERATION_PREPARATION, `import "../index.js";\n${preparation}`],
    ]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      fromFile: OPERATION_PREPARATION,
      resolvedFile: SESSION_CORE_INDEX,
      syntax: "import",
    });
  });

  it("closes Directory into eight uncomposed extension targets and kills topology mutants", () => {
    expect(DIRECTORY_TARGETS).toHaveLength(8);
    expect(sourceFiles(DIRECTORY_EXTENSION)).toEqual([...DIRECTORY_TARGETS].sort());
    expect(existsSync(path.join(DIRECTORY_EXTENSION, "index.ts"))).toBe(false);
    for (const oldSource of DIRECTORY_OLD_SOURCES) expect(existsSync(oldSource)).toBe(false);
    for (const directory of ["application", "domain", "ports"]) {
      expect(sourceFiles(path.join(SESSION_SOURCE, directory))).toEqual([]);
    }
    for (const retired of [...DIRECTORY_RETIRED_TESTS, ...DIRECTORY_RETIRED_FIXTURES]) {
      expect(existsSync(retired)).toBe(false);
    }
    expect(directoryDirectTests()).toEqual(DIRECTORY_DIRECT_TESTS);
    expect(directoryIncomingEdges()).toEqual([]);
    expect(multiNodeSccs()).toEqual([]);

    for (const consumer of APPLICATION_PORT_INDEX_CONSUMERS) {
      const edges = resolvedEdges([consumer]);
      expect(edges.some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(true);
      expect(edges.some((edge) => edge.resolvedFile === SESSION_LIFECYCLE ||
        edge.resolvedFile === SESSION_CLASSIFICATION)).toBe(false);
    }
    const allowedDirectoryTarget = (file: string): boolean =>
      isInside(file, DIRECTORY_EXTENSION) ||
      isInside(file, SESSION_CORE) ||
      isInside(file, KERNEL_CORE) ||
      file === KERNEL_IDENTITY ||
      file === KERNEL_SHA256;
    for (const edge of resolvedEdges(DIRECTORY_TARGETS)) {
      expect(edge.resolvedFile).not.toBeNull();
      if (edge.resolvedFile !== null) expect(allowedDirectoryTarget(edge.resolvedFile)).toBe(true);
      expect(edge.resolvedFile).not.toBe(edge.fromFile);
    }

    expect(identifierCallCount(DIRECTORY_ENTRY, "decodeExactRefV1")).toBe(1);
    expect(identifierCallCount(DIRECTORY_SOURCE, "decodeExactRefV1")).toBe(2);
    expect(identifierCallCount(DIRECTORY_GET, "decodeExactRefV1")).toBe(1);
    expect(directoryLocalRefParserSignals()).toEqual([]);
    for (const retiredOwner of [
      "compileSessionDirectoryGetEntryV1",
      "bindSessionDirectoryArchiveV1",
      "bindSessionDirectoryApplicationV1",
      "bindSessionDirectoryOwnerBoundApplicationV1",
    ]) {
      expect(declarationLocations(retiredOwner)).toEqual([]);
    }

    const sourcePort = readFileSync(DIRECTORY_SOURCE, "utf8");
    expect(sourcePort).not.toMatch(/\breadonly\s+list\s*:/u);
    expect(sourcePort).not.toMatch(/\b(?:createHmac|HMAC|queryDigest)\b/u);
    expect(`${sourcePort}\ntype Mutant = { readonly list: () => void };`).toMatch(
      /\breadonly\s+list\s*:/u,
    );
    expect(`${sourcePort}\nconst HMAC = true;`).toMatch(/\bHMAC\b/u);
    const purgePreview = readFileSync(DIRECTORY_PURGE_PREVIEW, "utf8");
    expect(purgePreview).not.toMatch(/\b(?:Clock|Date\.now|setTimeout|effect|write)\b/u);

    for (const source of [
      `import "../../../domain/session-directory-entry.js";`,
      `export * from "../../../domain/session-directory-entry.js";`,
      `import old = require("../../../domain/session-directory-entry.js");`,
      `void import("../../../domain/session-directory-entry.js");`,
      `const old = require("../../../domain/session-directory-entry.js");`,
    ]) {
      expect(legacyDependencyViolations(new Map([[DIRECTORY_CURSOR, source]]))).toHaveLength(1);
    }

    const entrySource = readFileSync(DIRECTORY_ENTRY, "utf8");
    expect(deepImportViolations(new Map([
      [DIRECTORY_ENTRY, `import "../../../core/domain/session-classification.js";\n${entrySource}`],
    ]))).toEqual([expect.objectContaining({
      fromFile: DIRECTORY_ENTRY,
      resolvedFile: SESSION_CLASSIFICATION,
    })]);
    const classificationSource = readFileSync(SESSION_CLASSIFICATION, "utf8");
    expect(coreDependencyViolations(new Map([
      [SESSION_CLASSIFICATION,
        `import "../../extensions/directory/domain/entry.js";\n${classificationSource}`],
    ]))).toEqual([expect.objectContaining({
      fromFile: SESSION_CLASSIFICATION,
      resolvedFile: DIRECTORY_ENTRY,
    })]);

    const packageSource = readFileSync(SESSION_PACKAGE_ENTRY, "utf8");
    expect(directoryIncomingEdges(new Map([
      [SESSION_PACKAGE_ENTRY,
        `import "./session/extensions/directory/domain/entry.js";\n${packageSource}`],
    ]))).toEqual([expect.objectContaining({
      fromFile: SESSION_PACKAGE_ENTRY,
      resolvedFile: DIRECTORY_ENTRY,
    })]);
    const composition = path.join(SDK_SOURCE, "composition/create-runtime.ts");
    const compositionSource = readFileSync(composition, "utf8");
    expect(directoryIncomingEdges(new Map([
      [composition,
        `import "../session/extensions/directory/application/get.js";\n${compositionSource}`],
    ]))).toEqual([expect.objectContaining({
      fromFile: composition,
      resolvedFile: DIRECTORY_GET,
    })]);

    const parserMutant = `${entrySource}\nfunction readSessionRef(): undefined { return undefined; }\n`;
    expect(directoryLocalRefParserSignals(new Map([[DIRECTORY_ENTRY, parserMutant]]))).toEqual([
      "readSessionRef",
    ]);
    const pagesSource = readFileSync(DIRECTORY_PAGES, "utf8");
    expect(declarationLocations(
      "bindSessionDirectoryArchiveV1",
      new Map([[DIRECTORY_PAGES,
        `${pagesSource}\nexport function bindSessionDirectoryArchiveV1(): void {}\n`]]),
    )).toEqual([DIRECTORY_PAGES]);

    const leakedConsumer = fileURLToPath(new URL("session-state.test.ts", import.meta.url));
    const leakedSource = readFileSync(leakedConsumer, "utf8");
    expect(directoryDirectTests(new Map([
      [leakedConsumer,
        `import "../../src/session/extensions/directory/domain/entry.js";\n${leakedSource}`],
    ]))).toEqual([...DIRECTORY_DIRECT_TESTS, leakedConsumer].sort());

    expect(multiNodeSccs(new Map([
      [DIRECTORY_ENTRY, `import "./page.js";\n${entrySource}`],
    ]))).toContainEqual(expect.arrayContaining([DIRECTORY_ENTRY, DIRECTORY_PAGE]));
  }, 15_000);

  it("kills missing and extra Session named exports in the explicit core index", () => {
    const index = readFileSync(SESSION_CORE_INDEX, "utf8");
    const missing = index.replace("  SessionState,\n", "");
    const extra = index.replace(
      "  SessionState,\n",
      "  SessionState,\n  SessionState as LegacySessionState,\n",
    );
    expect(indexNamedExports(SESSION_LIFECYCLE, missing)).not.toEqual(
      [...SESSION_LIFECYCLE_EXPORTS].sort(),
    );
    expect(indexNamedExports(SESSION_LIFECYCLE, extra)).not.toEqual(
      [...SESSION_LIFECYCLE_EXPORTS].sort(),
    );
    const missingPort = index.replace("  SessionRepository,\n", "");
    const extraPort = index.replace(
      "  SessionRepository,\n",
      "  SessionRepository,\n  SessionRepository as LegacySessionRepository,\n",
    );
    expect(indexNamedExports(SESSION_REPOSITORY_PORT, missingPort)).not.toEqual(
      [...SESSION_REPOSITORY_EXPORTS].sort(),
    );
    expect(indexNamedExports(SESSION_REPOSITORY_PORT, extraPort)).not.toEqual(
      [...SESSION_REPOSITORY_EXPORTS].sort(),
    );
  });

  it("kills missing/extra Event source and index exports", () => {
    const domain = readFileSync(EVENT_DOMAIN, "utf8");
    expect(sourceNamedExports(
      EVENT_DOMAIN,
      domain.replace("export function encodeCanonicalEvent", "function encodeCanonicalEvent"),
    )).not.toEqual(EVENT_DOMAIN_EXPORTS);
    expect(sourceNamedExports(
      EVENT_DOMAIN,
      `${domain}\nexport const duplicateEventCodec = encodeCanonicalEvent;\n`,
    )).not.toEqual(EVENT_DOMAIN_EXPORTS);

    const index = readFileSync(SESSION_CORE_INDEX, "utf8");
    expect(indexNamedExports(
      EVENT_DOMAIN,
      index.replace("  encodeCanonicalEvent,\n", ""),
    )).not.toEqual([...EVENT_DOMAIN_INDEX_EXPORTS].sort());
    expect(indexNamedExports(
      EVENT_DOMAIN,
      index.replace(
        "  encodeCanonicalEvent,\n",
        "  encodeCanonicalEvent,\n  decodeCanonicalEventRefV1,\n",
      ),
    )).not.toEqual([...EVENT_DOMAIN_INDEX_EXPORTS].sort());
  });

  it("freezes the semantic repository surface, private aliases, and Atomic codec owner", () => {
    expect(sourceNamedExports(SESSION_REPOSITORY_PORT)).toEqual(SESSION_REPOSITORY_EXPORTS);
    expect(typeAliasShape(SESSION_REPOSITORY_PORT, "SessionAcceptedClock")).toEqual({
      exported: false,
      members: [
        "wallTimeMs:number",
        "monotonicMs:number",
        "clockFingerprint:string",
      ],
    });
    expect(typeAliasShape(SESSION_REPOSITORY_PORT, "SessionDestroyReceipt")).toEqual({
      exported: false,
      members: [
        'ref:ExactRef<"secure-content">',
        "keyDestroyed:true",
        'cleanup:"pending"|"complete"',
        "idempotencyKey:string",
      ],
    });
    expect(semanticPortForbiddenSignals()).toEqual([]);
    expect(declarationLocations("codecFor")).toEqual([ATOMIC_SESSION_REPOSITORY]);
    for (const codecId of [
      "prologue.session.core",
      "prologue.session.command",
      "prologue.session.create-claim",
    ]) {
      expect(stringLiteralCount(ATOMIC_SESSION_REPOSITORY, codecId)).toBe(1);
    }
  });

  it("keeps all production/testing consumers on the frozen direction", () => {
    const publicP0 = path.join(SESSION_SOURCE, "public/session-p0-api.ts");
    const publicSession = path.join(SESSION_SOURCE, "public/session.ts");
    const memory = path.join(SDK_SOURCE, "testing/item-04-memory/session-operation.ts");
    const testing = path.join(SDK_SOURCE, "testing/session-operation-resource.ts");
    expect(resolvedEdges([publicP0]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(true);
    expect(resolvedEdges([publicSession]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(true);
    expect(resolvedEdges([memory]).some((edge) => edge.resolvedFile === SESSION_REPOSITORY_PORT)).toBe(true);
    expect(resolvedEdges([memory]).some((edge) => edge.resolvedFile === SESSION_EFFECTS_PORT)).toBe(true);
    expect(resolvedEdges([memory]).some((edge) => edge.resolvedFile === ATOMIC_SESSION_REPOSITORY)).toBe(true);
    expect(resolvedEdges([testing]).some((edge) => edge.resolvedFile === SESSION_SERVICE)).toBe(true);
    const eventMemory = path.join(SDK_SOURCE, "testing/item-04-memory/event.ts");
    expect(resolvedEdges([OPERATION_SERVICE]).some((edge) => edge.resolvedFile === AGGREGATE)).toBe(true);
    expect(resolvedEdges([OPERATION_SERVICE]).some((edge) => edge.resolvedFile === OPERATION_REPOSITORY)).toBe(true);
    expect(resolvedEdges([OPERATION_SERVICE]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(false);
    expect(resolvedEdges([ATOMIC_OPERATION_REPOSITORY]).some((edge) =>
      edge.resolvedFile === OPERATION_REPOSITORY,
    )).toBe(true);
    expect(resolvedEdges([ATOMIC_OPERATION_REPOSITORY]).some((edge) =>
      edge.resolvedFile === SESSION_CORE_INDEX,
    )).toBe(true);
    expect(resolvedEdges([eventMemory]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(true);
    expect(resolvedEdges([eventMemory]).some((edge) => edge.resolvedFile === EVENT_JOURNAL_ADAPTER)).toBe(true);
    expect(resolvedEdges([testing]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(true);
    const adapterEdges = resolvedEdges([EVENT_JOURNAL_ADAPTER]);
    expect(adapterEdges.some((edge) => edge.resolvedFile === EVENT_DOMAIN)).toBe(true);
    expect(adapterEdges.some((edge) => edge.resolvedFile === EVENT_JOURNAL_PORT)).toBe(true);
  });

  it("kills Port Store injection, private alias drift, duplicate owner, and unresolved mutants", () => {
    const port = readFileSync(SESSION_REPOSITORY_PORT, "utf8");
    const adapter = readFileSync(ATOMIC_SESSION_REPOSITORY, "utf8");
    expect(semanticPortForbiddenSignals(`${port}\ntype Leak = AtomicStorePort;\n`)).toEqual([
      "AtomicStorePort",
    ]);
    expect(typeAliasShape(
      SESSION_REPOSITORY_PORT,
      "SessionAcceptedClock",
      port.replace("  clockFingerprint: string;", "  clockFingerprint?: string;"),
    )?.members).toContain("invalid");
    expect(typeAliasShape(
      SESSION_REPOSITORY_PORT,
      "SessionDestroyReceipt",
      port.replace("  keyDestroyed: true;", "  keyDestroyed: boolean;"),
    )?.members).toContain("keyDestroyed:boolean");
    expect(declarationLocations("SessionStoredRecord", new Map([
      [ATOMIC_SESSION_REPOSITORY, `${adapter}\ninterface SessionStoredRecord {}\n`],
    ]))).toEqual([ATOMIC_SESSION_REPOSITORY, SESSION_REPOSITORY_PORT]);
    expect(unresolvedSessionEdges(new Map([
      [SESSION_SERVICE, `import "../ports/not-real.js";\n${readFileSync(SESSION_SERVICE, "utf8")}`],
    ]))).toEqual([expect.objectContaining({
      fromFile: SESSION_SERVICE,
      resolvedFile: null,
    })]);
  });

  it("kills Event Port leakage, second owners, duplicate decoders, foreign writers, and unresolved edges", () => {
    const port = readFileSync(EVENT_JOURNAL_PORT, "utf8");
    expect(eventSemanticPortForbiddenSignals(new Map([
      [EVENT_JOURNAL_PORT, `${port}\ntype Leak = JournalStorePort;\n`],
    ]))).toEqual(["JournalStorePort"]);

    const adapter = readFileSync(EVENT_JOURNAL_ADAPTER, "utf8");
    expect(declarationLocations("EventJournalStorePort", new Map([
      [EVENT_JOURNAL_ADAPTER, `${adapter}\ninterface EventJournalStorePort {}\n`],
    ]))).toEqual([EVENT_JOURNAL_ADAPTER, EVENT_JOURNAL_PORT]);

    const journal = readFileSync(EVENT_JOURNAL, "utf8");
    expect(localEventRefParserSignals(new Map([
      [EVENT_JOURNAL, `${journal}\nfunction copyRef(): undefined { return undefined; }\n`],
    ]))).toEqual([
      `${path.relative(REPO_ROOT, EVENT_JOURNAL)}#copyRef`,
    ]);

    const foreign = path.join(SDK_SOURCE, "model/core/domain/model-call.ts");
    expect(foreignEventWriterCodecViolations(new Map([
      [foreign, "export function createCanonicalEventJournal(): void {}"],
    ]))).toEqual([
      `${path.relative(REPO_ROOT, foreign)}#createCanonicalEventJournal`,
    ]);
    expect(foreignEventImportViolations(new Map([
      [foreign, `import { createCanonicalEventJournal } from "../../../session/core/index.js";`],
    ]))).toEqual([
      `${path.relative(REPO_ROOT, foreign)}#createCanonicalEventJournal`,
    ]);

    expect(unresolvedSessionEdges(new Map([
      [EVENT_JOURNAL, `import "../ports/not-real.js";\n${journal}`],
    ]))).toEqual([expect.objectContaining({
      fromFile: EVENT_JOURNAL,
      resolvedFile: null,
    })]);
  });

  it.each([
    ["static", `import "../../../host/contract.js";`, "import"],
    ["export", `export * from "../../../storage/atomic-store.js";`, "export-from"],
    ["import-equals", `import raw = require("../../../host/contract.js");`, "import-equals"],
    ["dynamic", `void import("../../../session/adapters/atomic-operation-repository.js");`, "dynamic-import"],
    ["require", `const raw = require("../../../session/adapters/atomic-operation-repository.js");`, "require"],
    ["require alias", `const load = require; void load("../../../host/contract.js");`, "require-alias"],
    ["unresolved", `import "../../../host/not-a-real-module.js";`, "import"],
  ] as const)("rejects the core reverse-edge %s mutant", (_label, source, syntax) => {
    const violations = coreDependencyViolations(new Map([[AGGREGATE, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: AGGREGATE, syntax });
  });

  it("rejects a Session Application adapter reverse edge and core-index cycle", () => {
    expect(coreDependencyViolations(new Map([
      [SESSION_SERVICE, `import "../../adapters/atomic-session-repository.js";`],
    ]))).toEqual([expect.objectContaining({
      fromFile: SESSION_SERVICE,
      resolvedFile: ATOMIC_SESSION_REPOSITORY,
    })]);
    const service = readFileSync(SESSION_SERVICE, "utf8");
    expect(multiNodeSccs(new Map([
      [SESSION_SERVICE, `import "../index.js";\n${service}`],
    ]))).not.toEqual([]);
  });

  it("rejects Event core reverse edges and internal core-index imports", () => {
    expect(coreDependencyViolations(new Map([
      [EVENT_DOMAIN, `import "../../../host/contract.js";`],
    ]))).toEqual([expect.objectContaining({
      fromFile: EVENT_DOMAIN,
    })]);
    const journal = readFileSync(EVENT_JOURNAL, "utf8");
    expect(coreIndexImportViolations(new Map([
      [EVENT_JOURNAL, `import "../index.js";\n${journal}`],
    ]))).toEqual([expect.objectContaining({
      fromFile: EVENT_JOURNAL,
      resolvedFile: SESSION_CORE_INDEX,
    })]);
    expect(multiNodeSccs(new Map([
      [EVENT_JOURNAL, `import "../index.js";\n${journal}`],
    ]))).not.toEqual([]);
  });

  it("kills second owner, duplicate literal union, local parser, and SCC mutants", () => {
    const classification = readFileSync(OPERATION_CLASSIFICATION, "utf8");
    const operationRef = readFileSync(OPERATION_REF, "utf8");
    expect(declarationLocations("OperationKind", new Map([
      [OPERATION_CLASSIFICATION, `${classification}\nexport type OperationKind = "shadow";\n`],
    ]))).toEqual([AGGREGATE, OPERATION_CLASSIFICATION]);
    expect(literalUnionLocations(new Set(["AttemptState", "AttemptStateV1"]), new Map([
      [OPERATION_CLASSIFICATION, classification.replace(
        "export type AttemptStateV1 = AttemptState;",
        'export type AttemptStateV1 = "prepared" | "unknown";',
      )],
    ]))).toEqual([
      `${AGGREGATE}#AttemptState`,
      `${OPERATION_CLASSIFICATION}#AttemptStateV1`,
    ]);
    expect(localRefParserSignals(`${operationRef}\nfunction isOperationId(): boolean { return true; }\n`))
      .toEqual(["isOperationId"]);
    expect(multiNodeSccs(new Map([
      [OPERATION_CLASSIFICATION, `import "../index.js";\n${classification}`],
    ]))).not.toEqual([]);

    const sessionClassification = readFileSync(SESSION_CLASSIFICATION, "utf8");
    expect(declarationLocations("SessionState", new Map([
      [SESSION_CLASSIFICATION, `${sessionClassification}\nexport type SessionState = "shadow";\n`],
    ]))).toEqual([SESSION_CLASSIFICATION, SESSION_LIFECYCLE]);
    expect(literalUnionLocations(new Set(["SessionPersistence", "SessionPersistenceV1"]), new Map([
      [SESSION_CLASSIFICATION, sessionClassification.replace(
        "export type SessionPersistenceV1 = SessionPersistence;",
        'export type SessionPersistenceV1 = "ephemeral" | "encrypted";',
      )],
    ]))).toEqual([
      `${SESSION_CLASSIFICATION}#SessionPersistenceV1`,
      `${SESSION_LIFECYCLE}#SessionPersistence`,
    ]);
    expect(multiNodeSccs(new Map([
      [SESSION_CLASSIFICATION, `import "../index.js";\n${sessionClassification}`],
    ]))).not.toEqual([]);
  });

  it("freezes the Operation core exports, semantic Ports, adapter owner, and private helpers", () => {
    expect(sourceNamedExports(OPERATION_PREPARATION)).toEqual(OPERATION_PREPARATION_EXPORTS);
    expect(sourceNamedExports(OPERATION_SERVICE)).toEqual(OPERATION_SERVICE_EXPORTS);
    expect(sourceNamedExports(OPERATION_REPOSITORY)).toEqual(OPERATION_REPOSITORY_EXPORTS);
    expect(sourceNamedExports(OPERATION_EFFECTS_PORT)).toEqual(["OperationEffectsPort"]);
    expect(sourceNamedExports(OPERATION_RESOURCE_USE_PORT)).toEqual(["OperationDispatchUseFencePort"]);
    expect(sourceNamedExports(ATOMIC_OPERATION_REPOSITORY)).toEqual([
      "OPERATION_AGGREGATE_KIND_V1",
      "OPERATION_STORED_RECORD_CODEC_V1",
      "encodeOperationStoredRecordV1",
      "createOperationRepository",
    ]);
    for (const [file, expected] of [
      [OPERATION_PREPARATION, OPERATION_PREPARATION_EXPORTS],
      [OPERATION_SERVICE, OPERATION_SERVICE_EXPORTS],
      [OPERATION_REPOSITORY, OPERATION_REPOSITORY_EXPORTS],
    ] as const) {
      expect(indexNamedExports(file)).toEqual([...expected].sort());
    }
    expect(indexNamedExports(OPERATION_EFFECTS_PORT)).toEqual(["OperationEffectsPort"]);
    expect(indexNamedExports(OPERATION_RESOURCE_USE_PORT)).toEqual(["OperationDispatchUseFencePort"]);
    const portSource = [
      OPERATION_REPOSITORY,
      OPERATION_EFFECTS_PORT,
      OPERATION_RESOURCE_USE_PORT,
    ].map((file) => readFileSync(file, "utf8")).join("\n");
    for (const forbidden of [
      "AtomicStorePort",
      "LeaseStorePort",
      "CanonicalStoreCodec",
      "StoreCommitReceipt",
      "createRuntimeHostError",
    ]) {
      expect(portSource).not.toContain(forbidden);
    }
    expect(readFileSync(OPERATION_REPOSITORY, "utf8")).toContain(
      "export type OperationPreparationStageFactV1 = ProductFunctionPreparationStageFactV1;",
    );
    const serviceSource = readFileSync(OPERATION_SERVICE, "utf8");
    expect(serviceSource).not.toContain("export interface PreparationLiveSignalRegistry");
    expect(serviceSource).not.toContain("export function createPreparationLiveSignalRegistry");
    expect(serviceSource).not.toContain("export interface ProductFunctionRunLeaseRegistry");
    expect(serviceSource).not.toContain("export function createProductFunctionRunLeaseRegistry");
    expect(declarationLocations("createOperationRepository")).toEqual([ATOMIC_OPERATION_REPOSITORY]);
    expect(declarationLocations("OperationRepository")).toEqual([OPERATION_REPOSITORY]);
    expect(declarationLocations("ProductFunctionPreparationStageFactV1")).toEqual([
      OPERATION_PREPARATION,
    ]);
  });

  it("freezes every ResultResource source, explicit core export, adapter, and testing export", () => {
    const sourceExports = new Map<string, readonly string[]>([
      [RESULT_RESOURCE_DOMAIN, RESULT_RESOURCE_DOMAIN_EXPORTS],
      [RESULT_RESOURCE_CLASSIFICATION, RESULT_RESOURCE_CLASSIFICATION_EXPORTS],
      [RESULT_RESOURCE_RETENTION_DOMAIN, RESULT_RESOURCE_RETENTION_DOMAIN_EXPORTS],
      [PREPARED_INPUT_WRITE_INTENT, PREPARED_INPUT_WRITE_INTENT_EXPORTS],
      [PREPARED_INPUT_PERSIST_RECORD, PREPARED_INPUT_PERSIST_RECORD_EXPORTS],
      [PROMPT_INTENT_RESOURCE, PROMPT_INTENT_RESOURCE_EXPORTS],
      [RESULT_RESOURCE_SERVICE, RESULT_RESOURCE_SERVICE_EXPORTS],
      [RESULT_RESOURCE_RETENTION_APPLICATION, RESULT_RESOURCE_RETENTION_APPLICATION_EXPORTS],
      [RESULT_RESOURCE_PREREQUISITES_PORT, RESULT_RESOURCE_PREREQUISITES_EXPORTS],
      [RESULT_RESOURCE_USE_PORT, RESULT_RESOURCE_USE_EXPORTS],
      [RESULT_RESOURCE_STORE_PORT, RESULT_RESOURCE_STORE_EXPORTS],
      [RESULT_RESOURCE_RETENTION_PORT, RESULT_RESOURCE_RETENTION_PORT_EXPORTS],
    ]);
    for (const [file, expected] of sourceExports) {
      expect(sourceAllNamedExports(file), path.relative(REPO_ROOT, file)).toEqual(expected);
    }
    expect(sourceNamedExports(OPERATION_RESOURCE_USE_ADAPTER)).toEqual([
      "createOperationDispatchUseFence",
    ]);
    expect(sourceNamedExports(RESULT_RESOURCE_BINDINGS_ADAPTER)).toEqual([
      "ResultResourceProductionBindings",
      "createResultResourceProductionBindings",
    ]);
    expect(
      resolvedEdges([RESULT_RESOURCE_BINDINGS_ADAPTER]).some(
        (edge) => edge.resolvedFile === ATOMIC_SESSION_REPOSITORY,
      ),
    ).toBe(true);
    const bindingSource = readFileSync(RESULT_RESOURCE_BINDINGS_ADAPTER, "utf8");
    for (const forbidden of ["prologue.session.core", "canonicalJson", "JSON.parse"] as const) {
      expect(bindingSource).not.toContain(forbidden);
    }
    expect(bindingSource).not.toContain("encodeSessionStoredRecordV1");
    expect(resultResourceSessionSecondDecoderSignals(bindingSource)).toEqual([]);
    const duplicateRawDecoderMutant = bindingSource.replace(
      "if (sha256Digest(canonicalized.bytes) !== valueDigest) return undefined;",
      `if (sha256Digest(canonicalized.bytes) !== valueDigest) return undefined;
  const duplicateRawRecord = readExact(recordValue, ["schemaVersion", "core", "acceptedClock"]);
  void duplicateRawRecord?.values.get("persistence");
  void duplicateRawRecord?.values.get("createdAtMs");
  void duplicateRawRecord?.values.get("updatedAtMs");`,
    );
    expect(duplicateRawDecoderMutant).not.toBe(bindingSource);
    expect(resultResourceSessionSecondDecoderSignals(duplicateRawDecoderMutant)).not.toEqual([]);
    expect(sourceNamedExports(MEMORY_RESULT_RESOURCE)).toEqual([
      "MemoryResourcePorts",
      "CreateMemoryResourceInput",
      "MemoryResourceMaps",
      "createMemoryResourceMaps",
      "createMemoryResourcePorts",
    ]);

    const indexExpectations = new Map<string, readonly string[]>([
      [RESULT_RESOURCE_DOMAIN, RESULT_RESOURCE_DOMAIN_EXPORTS],
      [RESULT_RESOURCE_CLASSIFICATION, RESULT_RESOURCE_CLASSIFICATION_EXPORTS.filter(
        (name) => name !== "ResultResourceKind" && name !== "ResultResourceUsePurpose",
      )],
      [RESULT_RESOURCE_RETENTION_DOMAIN, RESULT_RESOURCE_RETENTION_DOMAIN_EXPORTS],
      [PREPARED_INPUT_WRITE_INTENT, PREPARED_INPUT_WRITE_INTENT_EXPORTS],
      [PREPARED_INPUT_PERSIST_RECORD, PREPARED_INPUT_PERSIST_RECORD_EXPORTS],
      [PROMPT_INTENT_RESOURCE, PROMPT_INTENT_RESOURCE_EXPORTS],
      [RESULT_RESOURCE_SERVICE, RESULT_RESOURCE_SERVICE_EXPORTS.filter(
        (name) => name !== "ResultResourceReadStream",
      )],
      [RESULT_RESOURCE_RETENTION_APPLICATION, RESULT_RESOURCE_RETENTION_APPLICATION_EXPORTS.filter(
        (name) => name !== "ResultResourceGcReceipt" &&
          name !== "ResultResourceSessionPurgeImpact" &&
          name !== "ResultResourceSessionPurgePort",
      )],
      [RESULT_RESOURCE_PREREQUISITES_PORT, RESULT_RESOURCE_PREREQUISITES_EXPORTS],
      [RESULT_RESOURCE_USE_PORT, RESULT_RESOURCE_USE_EXPORTS],
      [RESULT_RESOURCE_STORE_PORT, RESULT_RESOURCE_STORE_EXPORTS],
      [RESULT_RESOURCE_RETENTION_PORT, RESULT_RESOURCE_RETENTION_PORT_EXPORTS],
    ]);
    for (const [file, expected] of indexExpectations) {
      expect(indexNamedExports(file), path.relative(REPO_ROOT, file)).toEqual([...expected].sort());
    }
  });

  it("keeps the exact ResultResource 103 and Operation 141 direct consumers on the core direction", () => {
    expect(RESULT_RESOURCE_DIRECT_TESTS).toHaveLength(16);
    expect(ITEM05_RESULT_RESOURCE_TESTS).toHaveLength(87);
    const consumers = [...RESULT_RESOURCE_DIRECT_TESTS, ...ITEM05_RESULT_RESOURCE_TESTS];
    expect(consumers).toHaveLength(103);
    for (const consumer of consumers) {
      expect(
        resolvedEdges([consumer]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX),
        path.relative(REPO_ROOT, consumer),
      ).toBe(true);
    }
    expect(existsSync(fileURLToPath(import.meta.url))).toBe(true);

    for (const consumer of [
      path.join(SESSION_SOURCE, "public/preparation-receipts.ts"),
      path.join(SDK_SOURCE, "testing/item-04-memory/coordinator.ts"),
      MEMORY_SESSION_OPERATION,
      MEMORY_COMPOSITION,
      MEMORY_RESULT_RESOURCE,
    ]) {
      expect(
        resolvedEdges([consumer]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX),
        path.relative(REPO_ROOT, consumer),
      ).toBe(true);
    }
    for (const coreFile of [RECOVERY_DOMAIN, RECOVERY_APPLICATION, RECOVERY_PORT]) {
      expect(resolvedEdges([coreFile]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(false);
    }
    const recoveryDirectImports = new Map([
      [fileURLToPath(new URL("recovery-classifier.test.ts", import.meta.url)), RECOVERY_DOMAIN],
      [fileURLToPath(new URL("recovery-status.test.ts", import.meta.url)), RECOVERY_APPLICATION],
      [fileURLToPath(new URL("recovery-status-p0-api.test.ts", import.meta.url)), RECOVERY_APPLICATION],
      [fileURLToPath(new URL("memory-parity.test.ts", import.meta.url)), RECOVERY_APPLICATION],
    ]);
    expect(recoveryDirectImports.size).toBe(4);
    for (const [consumer, target] of recoveryDirectImports) {
      expect(resolvedEdges([consumer]).some((edge) => edge.resolvedFile === target)).toBe(true);
    }
    expect(EXPECTED_OPERATION_ITEM04_TESTS).toHaveLength(41);
    expect(EXPECTED_OPERATION_ITEM05_TESTS).toHaveLength(100);
    expect(EXPECTED_OPERATION_DIRECT_TESTS).toHaveLength(141);
    expect(OBSERVED_OPERATION_DIRECT_TESTS).toEqual(EXPECTED_OPERATION_DIRECT_TESTS);
    for (const consumer of EXPECTED_OPERATION_DIRECT_TESTS) {
      expect(
        resolvedEdges([consumer]).some((edge) => [
          OPERATION_PREPARATION,
          OPERATION_SERVICE,
          ATOMIC_OPERATION_REPOSITORY,
        ].includes(edge.resolvedFile ?? "")),
        path.relative(REPO_ROOT, consumer),
      ).toBe(true);
    }
    expect(resolvedEdges([OPERATION_SERVICE]).some((edge) => edge.resolvedFile === OPERATION_REPOSITORY))
      .toBe(true);
    expect(resolvedEdges([OPERATION_REPOSITORY]).some((edge) => edge.resolvedFile === OPERATION_PREPARATION))
      .toBe(true);
    expect(resolvedEdges([ATOMIC_OPERATION_REPOSITORY]).some((edge) => edge.resolvedFile === OPERATION_REPOSITORY))
      .toBe(true);
  });

  it("keeps ResultResource core closed and production raw transaction translation adapter-only", () => {
    expect(coreDependencyViolations()).toEqual([]);
    expect(coreIndexImportViolations()).toEqual([]);
    expect(multiNodeSccs()).toEqual([]);
    expect(resolvedEdges([OPERATION_SERVICE]).some((edge) =>
      edge.resolvedFile === OPERATION_RESOURCE_USE_ADAPTER || edge.resolvedFile === RESOURCE_REFERENCE_TXN,
    )).toBe(false);
    expect(resolvedEdges([OPERATION_RESOURCE_USE_ADAPTER]).some((edge) =>
      edge.resolvedFile === RESOURCE_REFERENCE_TXN,
    )).toBe(true);
    const productionRawEdges = resolvedEdges(
      sourceFiles(SESSION_SOURCE).filter((file) =>
        !isInside(file, path.join(SESSION_SOURCE, "testing")) &&
        file !== OPERATION_RESOURCE_USE_ADAPTER,
      ),
    ).filter((edge) => edge.resolvedFile === RESOURCE_REFERENCE_TXN);
    expect(productionRawEdges).toEqual([]);

    for (const testingOwner of [MEMORY_RESULT_RESOURCE, MEMORY_SESSION_OPERATION]) {
      expect(resolvedEdges([testingOwner]).some((edge) =>
        edge.resolvedFile === RESOURCE_REFERENCE_TXN,
      )).toBe(true);
    }
    expect(identifierCallCount(MEMORY_RESULT_RESOURCE, "commitDispatchedWithUse")).toBe(0);
    expect(identifierCallCount(MEMORY_RESULT_RESOURCE, "closeAttemptUses")).toBe(0);
    expect(identifierCallCount(MEMORY_RESULT_RESOURCE, "putPublishedHead")).toBe(1);
    expect(identifierCallCount(MEMORY_RESULT_RESOURCE, "inspectOpen")).toBe(1);
    expect(identifierCallCount(MEMORY_RESULT_RESOURCE, "preparePublishedPurge")).toBe(1);
  });

  it("keeps canonical classifiers, decoders, current-control helper, and Operation codec single-owned", () => {
    expect(declarationLocations("ResultResourceKind")).toEqual([RESULT_RESOURCE_DOMAIN]);
    expect(declarationLocations("ResultResourceUsePurpose")).toEqual([RESULT_RESOURCE_DOMAIN]);
    expect(literalUnionLocations(new Set([
      "ResultResourceKind",
      "ResultResourceUsePurpose",
      "ResourceUsePurposeV1",
    ]))).toEqual([
      `${RESULT_RESOURCE_DOMAIN}#ResultResourceUsePurpose`,
      `${RESULT_RESOURCE_DOMAIN}#ResultResourceKind`,
    ]);
    expect(declarationLocations("validateResultResourcePublishedManifest")).toEqual([
      RESULT_RESOURCE_DOMAIN,
    ]);
    expect(declarationLocations("validateResultResourceRetentionControl")).toEqual([
      RESULT_RESOURCE_DOMAIN,
    ]);
    expect(declarationLocations("getCurrentAvailableControl")).toEqual([
      RESULT_RESOURCE_SERVICE,
    ]);
    expect(declarationLocations("OPERATION_AGGREGATE_KIND_V1")).toEqual([
      ATOMIC_OPERATION_REPOSITORY,
    ]);
    expect(declarationLocations("OPERATION_STORED_RECORD_CODEC_V1")).toEqual([
      ATOMIC_OPERATION_REPOSITORY,
    ]);
    expect(readFileSync(MEMORY_SESSION_OPERATION, "utf8")).not.toContain("JSON.parse");
    expect(readFileSync(MEMORY_SESSION_OPERATION, "utf8")).not.toContain("isOperationStoredRecord");
    expect(readFileSync(MEMORY_SESSION_OPERATION, "utf8")).not.toContain("const aggregateCodec");
    expect(resolvedEdges([
      RESULT_RESOURCE_DOMAIN,
      RESULT_RESOURCE_SERVICE,
      RESULT_RESOURCE_RETENTION_APPLICATION,
      PREPARED_INPUT_PERSIST_RECORD,
      PROMPT_INTENT_RESOURCE,
    ]).filter((edge) => edge.resolvedFile !== null &&
      isInside(edge.resolvedFile, path.join(SDK_SOURCE, "kernel/admin")))).toEqual([]);
  });

  it("kills ResultResource old-path, reverse-edge, duplicate-owner, parser, raw-txn, and SCC mutants", () => {
    expect(legacyDependencyViolations(new Map([
      [RESULT_RESOURCE_CLASSIFICATION, `import "../../../session/domain/result-resource.js";`],
    ]))).toHaveLength(1);
    expect(coreDependencyViolations(new Map([
      [RESULT_RESOURCE_DOMAIN, `import "../../adapters/operation-resource-use.js";`],
    ]))).toHaveLength(1);
    const operationService = readFileSync(OPERATION_SERVICE, "utf8");
    expect(resolvedEdges([OPERATION_SERVICE], new Map([
      [OPERATION_SERVICE, `import "../../adapters/operation-resource-use.js";\n${operationService}`],
    ])).some((edge) => edge.resolvedFile === OPERATION_RESOURCE_USE_ADAPTER)).toBe(true);
    const memorySession = readFileSync(MEMORY_SESSION_OPERATION, "utf8");
    expect(sourceNamedExports(
      MEMORY_SESSION_OPERATION,
      `${memorySession}\nexport const OPERATION_STORED_RECORD_CODEC_V1 = {};\n`,
    )).toContain("OPERATION_STORED_RECORD_CODEC_V1");
    expect(identifierCallCount(
      MEMORY_SESSION_OPERATION,
      "parse",
      `${memorySession}\nJSON.parse("{}");\n`,
    )).toBeGreaterThan(0);
    const memoryResult = readFileSync(MEMORY_RESULT_RESOURCE, "utf8");
    expect(identifierCallCount(
      MEMORY_RESULT_RESOURCE,
      "commitDispatchedWithUse",
      `${memoryResult}\nvoid input.txn.commitDispatchedWithUse({});\n`,
    )).toBe(1);
    const classification = readFileSync(RESULT_RESOURCE_CLASSIFICATION, "utf8");
    expect(declarationLocations("ResultResourceUsePurpose", new Map([
      [RESULT_RESOURCE_CLASSIFICATION, `${classification}\nexport type ResultResourceUsePurpose = "shadow";\n`],
    ]))).toEqual([RESULT_RESOURCE_CLASSIFICATION, RESULT_RESOURCE_DOMAIN]);
    expect(multiNodeSccs(new Map([
      [RESULT_RESOURCE_CLASSIFICATION, `import "../index.js";\n${classification}`],
    ]))).not.toEqual([]);
  });

  it("runs the exact dual-root broad strict argv with zero diagnostics", () => {
    const observed = broadStrictDiagnosticMultiset();
    expect(observed.status).toBe(0);
    expect(observed.stderr).toBe("");
    expect(observed.keys).toEqual([]);
  });
});
