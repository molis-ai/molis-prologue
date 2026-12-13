import { type ScopedStorage } from "../../runtime/core/index.js";
import {
  snapshotObjective,
  type ObjectiveLimits,
  type SessionObjective,
} from "./objective.js";
import {
  readPersisted,
  SESSION_KIND,
  type Persisted
} from "./records.js";
import type { Session, SessionRewind } from './session.js';
/** Objective and rewind facts share Session's record lane, not a second store. */
export class SessionIntent {
  private readonly ephemeralRewinds: SessionRewind[] = [];
  private ephemeralObjective: SessionObjective | undefined;
  constructor(private readonly seed: { id: string; ephemeral: boolean },
    private readonly deps: { store: ScopedStorage; assertMutable?: () => void; objectiveLimits?: ObjectiveLimits },
    private readonly assertActive: () => void,
    private readonly commitPersisted: (patch: Partial<Persisted>) => Promise<void>) { }
  rewinds: Session["rewinds"] = async () => {
    if (this.seed.ephemeral) {
      return Object.freeze([...this.ephemeralRewinds]);
    }
    const record = await this.deps.store.get({ kind: SESSION_KIND, id: this.seed.id });
    const held = readPersisted(record);
    return Object.freeze((held?.rewinds ?? []).map((one) => Object.freeze({ ...one, restored: Object.freeze([...one.restored]) })));
  };

  async noteRewound(one: SessionRewind): Promise<void> {
    this.assertActive();
    const held = await this.rewinds();
    this.deps.assertMutable?.();
    if (this.seed.ephemeral) {
      this.ephemeralRewinds.push(Object.freeze({ ...one, restored: Object.freeze([...one.restored]) }));
      return;
    }
    await this.commitPersisted({ rewinds: [...held, { ...one }] });
  }

  objective: Session["objective"] = async () => {
    if (this.seed.ephemeral) {
      return this.ephemeralObjective;
    }
    const record = await this.deps.store.get({ kind: SESSION_KIND, id: this.seed.id });
    const held = readPersisted(record);
    return held?.objective === undefined
      ? undefined
      : snapshotObjective(held.objective, this.deps.objectiveLimits);
  };

  async setObjective(next: SessionObjective): Promise<SessionObjective> {
    this.assertActive();
    await this.noteObjective(next);
    return next;
  }

  private async noteObjective(next: SessionObjective) {
    this.deps.assertMutable?.();
    if (this.seed.ephemeral) {
      this.ephemeralObjective = next;
      return;
    }
    await this.commitPersisted(storedObjectivePatch(next));
  }

  acceptEphemeral(before: SessionObjective, next: SessionObjective): boolean {
    if (this.ephemeralObjective !== before) return false;
    this.ephemeralObjective = next;
    return true;
  }

  closeObjective: Session["closeObjective"] = async () => {
    this.deps.assertMutable?.();
    const held = await this.objective();
    if (held === undefined) return;
    await this.noteObjective(Object.freeze({ ...held, state: "closed" as const }));
  };
}

export function storedObjectivePatch(next: SessionObjective): Partial<Persisted> {
  return {
    objective: {
      description: next.description,
      conditions: [...next.conditions],
      state: next.state,
      stalledTurns: next.stalledTurns,
      maxStalledTurns: next.maxStalledTurns,
    },
  };
}
