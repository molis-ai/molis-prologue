import { assembleRuntime } from "../../src/composition/core/assemble-runtime.js";
import type { RuntimeScope } from "../../src/composition/core/runtime-scope.js";
import type { CreateRuntimeInput, Runtime } from "../../src/index.js";
import type { ScopedStorage } from "../../src/runtime/core/index.js";

// Tests which inspect or damage persisted rows own the Host. Never add a storage handle to a consumer Runtime.
const scopes = new WeakMap<Runtime, RuntimeScope>();

export async function openForInspection(input: CreateRuntimeInput): Promise<Runtime> {
  const scope = await assembleRuntime(input);
  const { runtime } = scope;
  scopes.set(runtime, scope);
  return runtime;
}

function ownerOf(runtime: Runtime): RuntimeScope {
  const scope = scopes.get(runtime);
  if (!scope) throw new Error("This fixture did not retain the assembled Runtime owners.");
  return scope;
}

export function effectOwner(runtime: Runtime) {
  return ownerOf(runtime).effects;
}

export function hostRows(runtime: Runtime): ScopedStorage {
  return ownerOf(runtime).store;
}

export function deliveryOwner(runtime: Runtime) { return ownerOf(runtime).delivery; }

export function waitOwner(runtime: Runtime) { return ownerOf(runtime).waits; }

export function resourceOwner(runtime: Runtime) { return ownerOf(runtime).resources; }
