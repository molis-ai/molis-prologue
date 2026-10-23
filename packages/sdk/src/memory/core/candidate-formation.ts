import { createPrologueError, isPrologueError, stableStringify } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess, type MemoryAccessRequest } from "./access.js";
import { CandidateRecords, candidateView, assertCandidateIntent, type StoredCandidate } from "./candidate-records.js";
import { CandidateProposals } from "./candidate-proposals.js";
import { CandidateSources, assertMemorySourceRefs, candidateCreationId, type MemorySourceSnapshot } from "./candidate-sources.js";
import { snapshotMemoryContent } from "./content.js";
import { assertMemoryMeta, freezeMemoryValue, MEMORY_META_LIMITS } from "./memory-record.js";
import { RecallWindow } from "./recall-reader.js";
import type { CandidateBox } from "./candidates.js";
import type { MemoryExtractionDraft, MemoryExtractionUsage, MemoryFormationInput, MemoryFormationItem, MemoryFormationResult } from "./formation.js";

function invalid(): never { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That formation request or draft is invalid or cannot be supported by its sources."); }
const plain = (value: unknown, keys: readonly string[]): void => {
  if (value === null || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) invalid();
};
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const META_KEYS = ["kind", "classification", "namespace", "sessionRef", "expiresAtMs", "appliesWhen", "source"];
const errorCode = (error: unknown): string => isPrologueError(error) ? error.code : "MEMORY_EXTRACTION_FAILED";
const proposalOperation = (operationId: string, slotId: string): string => stableStringify(["memory-formation", operationId, slotId]);

function normalize(input: MemoryFormationInput, access: MemoryAccess): MemoryFormationInput {
  const fixed = snapshotMemoryContent(input, access.contentLimits, { signal: true });
  plain(fixed, ["operationId", "trigger", "sources", "slots", "signal"]);
  if (!text(fixed.operationId) || !["none", "explicit", "run-end", "session-end", "app-scheduled"].includes(fixed.trigger)) invalid();
  if (fixed.trigger === "none") return fixed;
  assertMemorySourceRefs(fixed.sources!);
  if (fixed.sources!.length > access.formationLimits.maxSources || !Array.isArray(fixed.slots)
    || fixed.slots.length === 0 || fixed.slots.length > access.formationLimits.maxSlots) invalid();
  const ids = new Set<string>();
  const slots = fixed.slots.map((slot) => {
    plain(slot, ["id", "scope", "owner", "origin", "meta", "replacement"]);
    if (!text(slot.id) || ids.has(slot.id) || !text(slot.owner) || !text(slot.origin)
      || !["user", "app", "project", "session", "character"].includes(slot.scope)) invalid();
    ids.add(slot.id); plain(slot.meta, META_KEYS);
    assertMemoryMeta(slot.meta);
    assertCandidateIntent(slot);
    return slot;
  });
  return { ...fixed, slots: freezeMemoryValue(slots) };
}

function extractionUsage(value: unknown): MemoryExtractionUsage | undefined {
  if (value === undefined) return undefined;
  plain(value, ["inputTokens", "outputTokens", "cachedInputTokens"]);
  if (Object.values(value as object).some((one) => !Number.isSafeInteger(one) || (one as number) < 0)) invalid();
  const usage = value as MemoryExtractionUsage;
  if (usage.inputTokens !== undefined && usage.cachedInputTokens !== undefined && usage.cachedInputTokens > usage.inputTokens) invalid();
  return usage;
}

type PreparedDraft = { readonly slotId: string; readonly input: Parameters<CandidateBox["propose"]>[0] };
function prepareDrafts(value: unknown, input: MemoryFormationInput, materials: readonly MemorySourceSnapshot[], access: MemoryAccess): readonly PreparedDraft[] {
  const drafts = snapshotMemoryContent(value, access.contentLimits) as readonly MemoryExtractionDraft[];
  if (!Array.isArray(drafts) || drafts.length > access.formationLimits.maxDrafts) invalid();
  const used = new Set<string>();
  return drafts.map((draft) => {
    plain(draft, ["slotId", "text", "evidence", "appliesWhen", "suggestedBasis"]);
    const slot = input.slots!.find((one) => one.id === draft.slotId);
    if (slot === undefined || used.has(draft.slotId) || !text(draft.text) || draft.text.length > access.formationLimits.maxDraftChars
      || !Array.isArray(draft.evidence) || draft.evidence.length === 0 || draft.evidence.length > MEMORY_META_LIMITS.maxEvidence) invalid();
    used.add(draft.slotId);
    assertCandidateIntent(draft);
    if (draft.appliesWhen !== undefined) {
      plain(draft.appliesWhen, ["task"]);
      if (!text(draft.appliesWhen.task) || (slot.meta.appliesWhen?.task !== undefined && slot.meta.appliesWhen.task !== draft.appliesWhen.task)) invalid();
    }
    const sources = new Map<string, MemorySourceSnapshot>();
    for (const evidence of draft.evidence) {
      plain(evidence, ["source", "quote"]); assertMemorySourceRefs([evidence.source]);
      const source = materials.find((one) => one.eventId === evidence.source.eventId && one.version === evidence.source.version);
      if (source === undefined || !text(evidence.quote) || evidence.quote.length > MEMORY_META_LIMITS.maxEvidenceText || !source.text.includes(evidence.quote)) invalid();
      sources.set(source.eventId, source);
    }
    const ordered = [...sources.values()];
    const meta = { ...slot.meta, ...(draft.appliesWhen === undefined ? {} : { appliesWhen: { ...slot.meta.appliesWhen, ...draft.appliesWhen } }),
      evidence: draft.evidence.map((one: MemoryExtractionDraft["evidence"][number]) => ({ kind: "source-quote", text: one.quote,
      // The full event/version remains in this candidate's sources; this bounded ref names its position.
      ref: `source:${ordered.findIndex((source) => source.eventId === one.source.eventId)}` })) };
    assertMemoryMeta(meta);
    const prepared = { scope: slot.scope, owner: slot.owner, origin: slot.origin, text: draft.text, meta,
      sources: ordered.map(({ eventId, version }) => ({ eventId, version })),
      ...(slot.replacement === undefined ? {} : { replacement: slot.replacement }),
      ...(draft.suggestedBasis === undefined ? {} : { suggestedBasis: draft.suggestedBasis }) };
    snapshotMemoryContent(prepared, access.contentLimits);
    return { slotId: slot.id, input: prepared };
  });
}

/** One optional extraction followed by the existing per-candidate conditional creation owner. */
export class CandidateFormation {
  constructor(private readonly records: CandidateRecords, private readonly access: MemoryAccess, private readonly sources: CandidateSources) {}

  private targets = async (input: MemoryFormationInput): Promise<readonly MemoryAccessRequest[]> => {
    const at = await this.records.clock();
    return Promise.all(input.slots!.map(async (slot) => {
      const id = await candidateCreationId({ appId: this.records.input.appId, scope: slot.scope, owner: slot.owner,
        operationId: proposalOperation(input.operationId, slot.id) });
      const row: StoredCandidate = { id, version: 1, scope: slot.scope, owner: slot.owner, text: "", origin: slot.origin,
        tags: [], meta: slot.meta, state: "pending", createdAtMs: at };
      return this.records.input.memory.candidateRequest(memoryAccessTarget(candidateView(row)), slot.replacement);
    }));
  };
  private authorize = async (input: MemoryFormationInput, targets: readonly MemoryAccessRequest[]): Promise<void> => {
    const policies = await this.access.checkMany(targets);
    if (policies.some((policy) => policy === undefined || !("formation" in policy) || !policy.formation.includes(input.trigger as Exclude<MemoryFormationInput["trigger"], "none">))) {
      throw createPrologueError("MEMORY_SCOPE_DENIED", "That formation trigger is not authorized for every destination.");
    }
  };
  private materials = async (input: MemoryFormationInput, targets: readonly MemoryAccessRequest[], window: RecallWindow): Promise<readonly MemorySourceSnapshot[]> => {
    let fixed: readonly MemorySourceSnapshot[] | undefined;
    for (const request of targets) {
      const current = await window.run(() => this.sources.materials(request.target, input.sources!, window.signal));
      if (current.reduce((sum, source) => sum + source.text.length, 0) > this.access.formationLimits.maxSourceChars) invalid();
      if (fixed !== undefined && stableStringify(fixed) !== stableStringify(current)) invalid();
      fixed = current;
    }
    return fixed!;
  };
  private checkMaterials = async (input: MemoryFormationInput, targets: readonly MemoryAccessRequest[], materials: readonly MemorySourceSnapshot[], signal: AbortSignal): Promise<void> => {
    const identities = materials.map(({ text: _text, ...identity }) => identity);
    for (const request of targets) await this.sources.check(request.target, identities, signal);
    // Source I/O finishes before the single grant/lifecycle decision used to expose originals.
    await this.authorize(input, await this.targets(input));
  };

  async form(request: MemoryFormationInput): Promise<MemoryFormationResult> {
    let input = normalize(request, this.access);
    const items: MemoryFormationItem[] = [];
    let calls = 0, usage: MemoryExtractionUsage | undefined;
    const result = (outcome: MemoryFormationResult["outcome"], code?: string): MemoryFormationResult => freezeMemoryValue({
      operationId: input.operationId, outcome, items: [...items], extraction: { calls, ...(usage === undefined ? {} : { usage }) }, ...(code === undefined ? {} : { code }),
    });
    if (input.trigger === "none") return result("skipped");
    const { extractor, monotonicNow } = this.records.input;
    if (extractor === undefined || monotonicNow === undefined || this.records.input.sources === undefined) return result("unavailable", "RUNTIME_MODULE_UNAVAILABLE");
    const window = new RecallWindow(monotonicNow, this.access.formationLimits.timeoutMs, input.signal);
    try {
      this.access.assertAvailable();
      input = { ...input, slots: freezeMemoryValue(input.slots!.map((slot) => ({ ...slot, meta: this.access.prepareNew(slot.meta) }))) };
      await window.open();
      const targets = await window.run(() => this.targets(input));
      await window.run(() => this.authorize(input, targets));
      const materials = await this.materials(input, targets, window);
      await window.authorize(() => this.checkMaterials(input, targets, materials, window.signal));
      calls += 1;
      const raw = await window.run(() => extractor.extract({ operationId: input.operationId, trigger: input.trigger as Exclude<typeof input.trigger, "none">,
        sources: materials, slots: input.slots!, limits: this.access.formationLimits, signal: window.signal }));
      // Read provider-reported use even when a later draft/content check rejects the batch.
      const output = snapshotMemoryContent(raw, this.access.contentLimits, { scanSecrets: false });
      plain(output, ["drafts", "usage"]); usage = extractionUsage(output.usage);
      let drafts: readonly PreparedDraft[];
      try { drafts = prepareDrafts(output.drafts, input, materials, this.access); }
      catch (error) {
        // Validation precedes every business write. Only caller-declared slot IDs enter diagnostics.
        if (Array.isArray(output.drafts)) for (const slot of input.slots!) {
          if (output.drafts.some((one) => one !== null && typeof one === "object" && one.slotId === slot.id)) {
            items.push({ slotId: slot.id, outcome: "rejected", code: errorCode(error) });
          }
        }
        throw error;
      }
      const proposals = new CandidateProposals(this.records, this.access, this.sources);
      for (const draft of drafts) {
        window.assertOpen();
        try {
          const proposal = await window.run(() => proposals.proposeResult(draft.input, {
            expectedVersion: 0, operationId: proposalOperation(input.operationId, draft.slotId), signal: window.signal,
          }));
          items.push({ slotId: draft.slotId, outcome: proposal.outcome, candidate: { ref: proposal.candidate.ref, version: proposal.candidate.version } });
        } catch (error) {
          // An invoked write may have dispatched before cancellation or a lost receipt.
          items.push({ slotId: draft.slotId, outcome: "unknown", code: errorCode(error) });
          throw error;
        }
      }
      return result("completed");
    } catch (error) {
      const terminal = window.stopped ?? (items.some((one) => one.candidate !== undefined) ? "partial"
        : isPrologueError(error) && error.code === "RUNTIME_MODULE_UNAVAILABLE" ? "unavailable" : "failed");
      return result(terminal, errorCode(error));
    } finally { window.close(); }
  }
}
