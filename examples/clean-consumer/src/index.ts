import { PACKAGE_NAME, SDK_VERSION, inspectAssembledModuleV1 } from "@prologue/sdk";
import type * as Agent from "@prologue/sdk/agent";
import type * as AppData from "@prologue/sdk/app-data";
import type * as Artifact from "@prologue/sdk/artifact";
import type * as Character from "@prologue/sdk/character";
import type * as DataSource from "@prologue/sdk/data-source";
import type * as Delivery from "@prologue/sdk/delivery";
import type * as FunctionSurface from "@prologue/sdk/function";
import type * as Hooks from "@prologue/sdk/hooks";
import type * as TauriHost from "@prologue/sdk/host/tauri";
import type * as Mcp from "@prologue/sdk/mcp";
import type * as Memory from "@prologue/sdk/memory";
import type * as Model from "@prologue/sdk/model";
import type * as Permissions from "@prologue/sdk/permissions";
import type * as Plugin from "@prologue/sdk/plugin";
import type * as Session from "@prologue/sdk/session";
import type * as Skill from "@prologue/sdk/skill";
import type * as Source from "@prologue/sdk/source";
import type * as Testing from "@prologue/sdk/testing";
import type * as Tool from "@prologue/sdk/tool";
import type * as UiControl from "@prologue/sdk/ui-control";

void PACKAGE_NAME;
void SDK_VERSION;
type FunctionPartial = FunctionSurface.ProductFunctionP0PartialV1;
type FunctionKey = keyof FunctionPartial;
const FUNCTION_KEYS: readonly FunctionKey[] = ["prepare", "run"];
void FUNCTION_KEYS;
type ModelPartial = Model.ModelRuntimeP0PartialV1;
type ModelKey = keyof ModelPartial;
const MODEL_KEYS: readonly ModelKey[] = ["credentials", "models", "modelCalls"];
void MODEL_KEYS;
type ModelResolution = Model.ModelResolutionP0ApiV1;
type ModelResolutionKey = keyof ModelResolution;
const MODEL_RESOLUTION_KEYS: readonly ModelResolutionKey[] = ["resolve"];
void MODEL_RESOLUTION_KEYS;
type SessionPartial = Session.SessionP0ApiV1;
type SessionKey = keyof SessionPartial;
const SESSION_KEYS: readonly SessionKey[] = ["create", "get", "setArchiveState"];
void SESSION_KEYS;
type SessionOperation = Session.OperationP0ApiV1;
type SessionOperationKey = keyof SessionOperation;
const SESSION_OPERATION_KEYS: readonly SessionOperationKey[] = ["prepare", "get", "cancel"];
void SESSION_OPERATION_KEYS;
type SessionResultResource = Session.ResultResourceP0ApiV1;
type SessionResultResourceKey = keyof SessionResultResource;
const SESSION_RESULT_RESOURCE_KEYS: readonly SessionResultResourceKey[] = ["create", "get", "read"];
void SESSION_RESULT_RESOURCE_KEYS;
type SessionRecovery = Session.RecoveryStatusP0ApiV1;
type SessionRecoveryKey = keyof SessionRecovery;
const SESSION_RECOVERY_KEYS: readonly SessionRecoveryKey[] = ["inspect"];
void SESSION_RECOVERY_KEYS;
type SessionEvent = Session.EventP0ApiV1;
type SessionEventKey = keyof SessionEvent;
const SESSION_EVENT_KEYS: readonly SessionEventKey[] = ["subscribe"];
void SESSION_EVENT_KEYS;
type SessionDirectory = Session.SessionDirectoryP0ApiV1;
type SessionDirectoryKey = keyof SessionDirectory;
const SESSION_DIRECTORY_KEYS: readonly SessionDirectoryKey[] = ["getDirectoryEntry"];
void SESSION_DIRECTORY_KEYS;
type SessionRuntimePartial = Session.SessionP0PartialV1;
type SessionRuntimePartialKey = keyof SessionRuntimePartial;
const SESSION_RUNTIME_PARTIAL_KEYS: readonly SessionRuntimePartialKey[] = ["sessions", "operations", "resultResources"];
void SESSION_RUNTIME_PARTIAL_KEYS;
type SessionRecoverPartial = Session.SessionRecoverP0PartialV1;
type SessionRecoverPartialKey = keyof SessionRecoverPartial;
const SESSION_RECOVER_PARTIAL_KEYS: readonly SessionRecoverPartialKey[] = ["sessions", "operations", "recovery"];
void SESSION_RECOVER_PARTIAL_KEYS;
const inspected = inspectAssembledModuleV1({ schemaVersion: 1, module: "model" });
if (
  inspected.status !== "ok" ||
  inspected.value.schemaVersion !== 1 ||
  inspected.value.module !== "model" ||
  inspected.value.status !== "unavailable" ||
  inspected.value.code !== "CAPABILITY_UNAVAILABLE"
) {
  throw new Error("assembled-module-inspect-mismatch");
}
