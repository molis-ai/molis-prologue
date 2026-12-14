import { createPrologueError, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import type { InjectionReceipt, Session } from "../../session/core/index.js";
import type { DeliveryBox, DeliveredMailbox, Envelope, EnvelopeInput, EnvelopeDetail } from "./envelope.js";
import { acceptSessionInjection } from "./session-injection.js";

type SessionRef = ExactRef<"session">;
type LetterRef = ExactRef<"envelope">;
export interface DeliveryAuthority {
  /** Synchronous, just before writing. An App may narrow its authority after an asynchronous handoff. */
  readonly assertCurrent?: () => void;
}
export interface DeliveryAcknowledgment {
  readonly envelope: LetterRef;
  readonly recipient: SessionRef;
  readonly action: "deliver" | "accept" | "reject" | "complete" | "note";
  readonly detail?: EnvelopeDetail;
}

export interface AppDelivery extends DeliveredMailbox {
  /** Read an open letter at the Host time of receipt. The durable list is historical. */
  receivable(envelope: LetterRef, recipient: SessionRef): Promise<Envelope | undefined>;
  /** A committed answer from the intended recipient, for the same audience. */
  replyTo(request: LetterRef): Promise<Envelope | undefined>;
  post(input: EnvelopeInput, options?: DeliveryAuthority): Promise<Envelope>;
  inject(input: Omit<EnvelopeInput, "kind" | "audience">, options?: DeliveryAuthority): Promise<InjectionReceipt>;
  acknowledge(input: DeliveryAcknowledgment, options?: DeliveryAuthority): Promise<Envelope>;
  withdraw(envelope: LetterRef, detail?: EnvelopeDetail, options?: DeliveryAuthority): Promise<Envelope>;
}

function conflict(message: string): never { throw createPrologueError("DELIVERY_CONFLICT", message); }

function sessionRef(ref: SessionRef): SessionRef {
  const exact = validateExactRef(ref, "session");
  if (exact.revision !== 1) throw createPrologueError("DELIVERY_RECIPIENT_INVALID", "Use the current Session reference.");
  return Object.freeze(exact);
}

function checkedDetail(detail?: EnvelopeDetail): EnvelopeDetail | undefined {
  if (detail === undefined) return;
  if (!detail || typeof detail !== "object" || Array.isArray(detail) ||
      [detail.note, detail.by, detail.event].some(text => text !== undefined && typeof text !== "string")) {
    conflict("Receipt details must contain text.");
  }
  return detail;
}

function checkRecipient(recipient: SessionRef, letter: Envelope): void {
  if (sessionRef(recipient).id !== letter.to.id) throw createPrologueError("DELIVERY_RECIPIENT_INVALID", "Only the original recipient can receive this message.");
}

function request(input: EnvelopeInput): EnvelopeInput {
  // Build only public fields. In particular, an App cannot mint a wait or continuation source.
  const value = structuredClone(input);
  const { kind, body, idempotencyKey, audience, by, scope, attachments, inReplyTo, awaitReply, refs, ttlMs, hops } = value;
  if (!["notice", "request", "reply", "handoff", "status", "cancel-request", "inject"].includes(kind) ||
      typeof body !== "string" || typeof idempotencyKey !== "string" || !idempotencyKey.trim() ||
      (by !== undefined && typeof by !== "string") || (awaitReply !== undefined && typeof awaitReply !== "boolean") ||
      (audience !== undefined && audience !== "agents" && audience !== "people") ||
      (audience === "people" && kind === "inject") ||
      (ttlMs !== undefined && !Number.isSafeInteger(ttlMs)) || (hops !== undefined && (!Number.isSafeInteger(hops) || hops < 0)) ||
      (scope !== undefined && (!scope || [scope.board, scope.from, scope.to].some(id => typeof id !== "string" || !id.trim()))) ||
      (refs !== undefined && !Array.isArray(refs))) conflict("The message fields are not valid.");
  return {
    from: sessionRef(value.from), to: sessionRef(value.to), kind, body, idempotencyKey,
    ...(audience && { audience }), ...(by !== undefined && { by }), ...(scope !== undefined && { scope: { board: scope.board, from: scope.from, to: scope.to } }),
    ...(attachments !== undefined && { attachments }), ...(awaitReply && { awaitReply }),
    ...(inReplyTo !== undefined && { inReplyTo: validateExactRef(inReplyTo, "envelope") }),
    ...(refs !== undefined && { refs: refs.map(ref => validateExactRef(ref, "resource")) }),
    ...(ttlMs !== undefined && { ttlMs }), ...(hops !== undefined && { hops }),
  };
}

export function createAppDelivery(input: {
  readonly box: DeliveryBox;
  readonly now: () => Promise<number>;
  readonly active: () => void;
  readonly authorize: (session: SessionRef) => Promise<() => void>;
  readonly reach: (from: SessionRef, to: SessionRef, kind: EnvelopeInput["kind"], original?: Envelope) => void;
  readonly session: (ref: SessionRef) => Promise<Session | undefined>;
}) {
  const { box, now } = input;
  const durable = (write: () => Envelope) => box.commit(write);
  const authorize = async (letter: Pick<EnvelopeInput, "from" | "to" | "kind" | "inReplyTo">, options?: DeliveryAuthority) => {
    input.active();
    const { from, to, kind, inReplyTo } = letter;
    const original = inReplyTo && box.mailbox.get(inReplyTo);
    const supplied = options?.assertCurrent;
    const [sender, recipient] = await Promise.all([input.authorize(from), input.authorize(to).catch((error: unknown) => {
      if ((error as { code?: string } | null)?.code === "SESSION_NOT_ACTIVE") {
        throw createPrologueError("DELIVERY_RECIPIENT_INVALID", "That recipient session does not exist, is closed, or is out of reach.");
      }
      throw error;
    })]);
    const current = () => {
      input.active(); sender(); recipient();
      input.reach(from, to, kind, original);
      const result: unknown = supplied?.();
      if (result && typeof result === "object" && "then" in result) {
        void Promise.resolve(result).catch(() => undefined);
        conflict("Delivery authorization must be synchronous.");
      }
    };
    current();
    return current;
  };
  const targetOf = async (ref: SessionRef) => {
    const session = await input.session(ref);
    if (!session || session.state !== "active") throw createPrologueError("SESSION_NOT_ACTIVE", "The receiving Session is not active.");
    return session;
  };
  const accept = async (choice: { readonly envelope: LetterRef; readonly accepted: boolean }): Promise<InjectionReceipt | undefined> => {
    const key = validateExactRef(choice.envelope, "envelope"), accepted = choice.accepted;
    input.active();
    const letter = box.mailbox.get(key);
    if (letter.kind !== "inject" || typeof accepted !== "boolean") {
      throw createPrologueError("DELIVERY_RECIPIENT_INVALID", "That envelope is not an injection or the decision is missing.");
    }
    const current = await authorize(letter);
    const at = await now();
    if (!accepted) {
      if (letter.state === "rejected") return;
      current();
      await durable(() => box.respond(key, false, at, undefined, current));
      return;
    }
    const session = await targetOf(letter.to);
    current();
    return acceptSessionInjection({ delivery: box, session, envelope: key, nowMs: at, deliveryEffect: durable, assertCurrent: current });
  };

  const mail = Object.freeze<AppDelivery>({
    ...box.mailbox,
    async replyTo(request) {
      const key = validateExactRef(request, "envelope");
      const current = await authorize(box.mailbox.get(key));
      const answer = await box.replyTo(key, await now());
      current();
      return answer;
    },
    async receivable(envelope, recipient) {
      const key = validateExactRef(envelope, "envelope");
      const letter = box.mailbox.get(key);
      checkRecipient(recipient, letter);
      const current = await authorize(letter);
      const at = await now();
      if (!await box.current(key)) return undefined;
      current();
      return box.receivable(key, at);
    },
    async post(value, options) {
      const letter = request(value);
      const current = await authorize(letter, options);
      await targetOf(letter.to);
      const at = await now();
      current();
      return durable(() => box.send(letter, at, current));
    },
    async inject(value, options) {
      const letter = request({ ...value, kind: "inject", audience: "agents" });
      const current = await authorize(letter, options);
      const session = await targetOf(letter.to);
      const at = await now();
      current();
      const sent = await durable(() => box.receiveInjection(letter, at, current));
      current();
      return acceptSessionInjection({ delivery: box, session, envelope: sent.ref, nowMs: at, deliveryEffect: durable, assertCurrent: current });
    },
    async acknowledge(value, options) {
      const { envelope, recipient, action, detail } = structuredClone(value);
      const letter = box.mailbox.get(envelope);
      checkRecipient(recipient, letter);
      checkedDetail(detail);
      if (letter.kind === "inject" && action !== "deliver" && action !== "note") conflict("Decide on an injection through acceptInjection.");
      const current = await authorize(letter, options);
      const at = await now();
      current();
      return durable(() => {
        const held = box.get(envelope);
        switch (action) {
          case "deliver": return held.state === "delivered" ? held : box.markDelivered(envelope, at, detail, current);
          case "accept": case "reject": return held.state === (action === "accept" ? "accepted" : "rejected")
            ? held : box.respond(envelope, action === "accept", at, detail, current);
          case "complete": return held.state === "completed" ? held : box.complete(envelope, at, detail, current);
          case "note": return box.record(envelope, { ...detail, event: detail?.event ?? "note" }, at, current);
          default: return conflict("Choose a supported receipt.");
        }
      });
    },
    async withdraw(inputRef, detail, options) {
      const ref = validateExactRef(inputRef, "envelope"), note = checkedDetail(structuredClone(detail));
      const letter = box.mailbox.get(ref);
      const current = await authorize(letter, options);
      const at = await now();
      current();
      if (letter.kind === "inject" && box.get(ref).state === "accepted") conflict("This injection is already committed to its recipient.");
      return durable(() => box.cancel(ref, note, at, current));
    },
  });
  // Only a persisted acceptance transfers ownership. Never repair from an optimistic in-flight send.
  const repair = async (recipient: Session | SessionRef) => {
    let session = "ref" in recipient ? recipient : undefined;
    const ref = "ref" in recipient ? recipient.ref : recipient;
    for (const letter of box.acceptedInjections(ref)) {
      session ??= await targetOf(ref);
      const current = await input.authorize(ref);
      await acceptSessionInjection({ delivery: box, session, envelope: letter.ref, nowMs: await now(), assertCurrent: current });
    }
  };
  return { mail, accept, repair };
}
