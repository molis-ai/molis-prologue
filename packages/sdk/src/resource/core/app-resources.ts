import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ResourceLife } from "./gc.js";
import type { LineageWalk } from "./lineage.js";
import { exactResource, type ResourceHandle, type ResourceStage, type ResourceStore } from "./publish.js";

/** Application commands over the Runtime's only resource owner. A retention decision is not a Host publication. */
export interface AppResources extends Pick<ResourceStore,
  "stage" | "stageDerived" | "read" | "readChunk" | "inspect" | "lease" | "releaseLease" |
  "expireAt" | "revoke" | "publishedBytes" | "storedBytes" | "reservedBytes"> {
  lineageOf(ref: ExactRef<"resource">): Promise<LineageWalk>;
  lifeOf(ref: ExactRef<"resource">): Promise<ResourceLife | undefined>;
}

const snapshot = (handle: ResourceHandle): ResourceHandle => ({ ...handle, ref: { ...handle.ref } });

export function appResources(owner: ResourceStore, now: () => Promise<number>, ready: () => void): AppResources {
  const current = (input: ExactRef<"resource">) => { ready(); return exactResource(input); };
  const expose = (stage: ResourceStage): ResourceStage => Object.freeze<ResourceStage>({
    ref: Object.freeze({ ...stage.ref }),
    write(bytes) { ready(); stage.write(bytes); },
    publish() { ready(); return snapshot(stage.publish()); },
    async publishDurable() { ready(); return snapshot(await stage.publishDurable()); },
    discard() { stage.discard(); },
  });
  return Object.freeze<AppResources>({
    get publishedBytes() { return owner.publishedBytes; },
    get reservedBytes() { return owner.reservedBytes; },
    get storedBytes() { return owner.storedBytes; },
    stage(declaration) { ready(); return expose(owner.stage(declaration)); },
    stageDerived(declaration, from) {
      return expose(owner.stageDerived(declaration, { parent: current(from.parent), kind: from.kind }));
    },
    inspect(input) {
      const handle = owner.inspect(current(input));
      return handle && snapshot(handle);
    },
    read(input, offset, length) { return owner.read(current(input), offset, length); },
    async readChunk(input, offset, length) {
      const ref = current(input);
      const chunk = await owner.readChunk(ref, offset, length);
      ready();
      if (!owner.inspect(ref)) throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource was revoked while reading it.");
      return chunk;
    },
    async lineageOf(input) {
      const ref = current(input);
      const at = await now();
      ready();
      return structuredClone(owner.lineageOf(ref, at));
    },
    lease({ ref, holder, expiresAtMs }) {
      return structuredClone(owner.lease({ ref: current(ref), holder, expiresAtMs }));
    },
    releaseLease(id) { ready(); owner.releaseLease(id); },
    expireAt(input, atMs) { owner.expireAt(current(input), atMs); },
    async revoke(input) { await owner.revoke(current(input)); },
    async lifeOf(input) {
      const ref = current(input);
      const at = await now();
      ready();
      return structuredClone(owner.lifeOf(ref, at));
    },
  });
}
