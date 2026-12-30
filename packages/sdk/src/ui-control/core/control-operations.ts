import { alwaysDenies, assertScope, isUncertainPolicyCommit, stricter, tightening, type EffectKind, type EffectOrigin, type PolicyOutcome } from "../../effect-policy/core/index.js";
import { createPrologueError, operationDigest, mintRef } from "../../kernel/core/index.js";
import {
  actPicture, assertActionShape, assessmentOf, createSurfaceRefusal, DEFAULT_UI_LIMITS,
  kindOf, labelOf, readinessOf, redactSurfaceError, sameIdentity, surfaceRefusalOf,
  type Observation, type SurfaceKind, type SurfaceRefusalReason, type UiAction, type UiControl, type UiControlDeps, type UiProposal, type UiReceipt,
} from "./surface.js";
import { surfaceCancellation, type SurfaceState } from "./control-state.js";
import { fitScreenshot } from "./screenshot-fit.js";

export async function observeSurface(state: SurfaceState, deps: UiControlDeps, { targetRef, kind, nowMs, cancelled, gate, now, clockMs }: Parameters<UiControl["observe"]>[0], resourceMaxBytes = Number.POSITIVE_INFINITY): Promise<Observation> {
  const { targetOf, observations } = state;
  const assertNotCancelled = surfaceCancellation(cancelled);
  const assertCurrent = (target: Parameters<SurfaceState["assertCurrent"]>[0], epoch: number) => {
    assertNotCancelled(); state.assertCurrent(target, epoch);
  };
  const limits = deps.limits ?? DEFAULT_UI_LIMITS;
  const policy = deps.screenshots ?? "redact";
  const target = targetOf(targetRef);
  if (!target.open) {
    throw createPrologueError(
      "UI_TARGET_UNAVAILABLE",
      "That interface target is closed; there is nothing left to observe.",
    );
  }
  const epoch = target.epoch;
  assertCurrent(target, epoch);
  let identity: string;
  let reported: string;
  try {
    identity = await target.surface.identity();
    assertCurrent(target, epoch);
    reported = await target.surface.scope();
    assertCurrent(target, epoch);
  } catch (error) {
    // 驱动连「这一窗属于谁」都答不上来时可以直接说为什么（例如辅助进程没在跑）。
    const refusal = surfaceRefusalOf(error);
    if (refusal !== undefined) throw createSurfaceRefusal(refusal.reason);
    throw error;
  }
  // **在这一刻定下规则要看的那个值。** 核过形状才收。
  const scope = assertScope(target.surface.kind, reported);
  const expected = state.expected(target, epoch, identity, scope, assertNotCancelled);
  // **看也要过规则——「看得见」和「动得了」是两根轴。**
  const proposal = {
    kind: "read" as const,
    subject: { what: "surface" as const, surface: target.surface.kind, scope, action: "observe" },
    summary: `Look at this ${target.surface.kind}.`,
  };
  // 外层（工具名那一层的规则、钩子）想收多紧也算进来——只能加严。
  const outcome = stricter(deps.chain.evaluate({ ...proposal, inputFingerprint: `ui-observe:${scope}:${kind}` }).outcome, gate?.restrict) ?? "allow";
  /*
   * 规则说「问」：带着等人那道门来的，就照常问一次（下面那一笔 `read`）；没带门的（App 直接调、不打算等）当场拒，
   * 和原来一样——这一眼没有别的路去问人。
   */
  const asking = outcome === "ask" && gate?.awaitApproval !== undefined && now !== undefined;
  if (outcome !== "allow" && !asking) {
    throw createPrologueError(
      "UI_OBSERVATION_DENIED",
      outcome === "ask"
        ? "A rule asks before looking at this surface, and this call cannot wait for an answer; allow it outright or observe through a gate that waits."
        : "A rule forbids looking at this surface; nothing was captured.",
    );
  }
  // **规则过完了才真的看。**
  // **没脱敏器就连截都不截。**——也不去问人：问完了也拍不了。
  const redact = kind === "screenshot" && policy === "redact" ? deps.redactScreenshot : undefined;
  if (kind === "screenshot" && policy === "redact" && redact === undefined) {
    throw createPrologueError(
      "UI_OBSERVATION_DENIED",
      "Screenshots are set to be redacted but no redactor is installed; nothing was captured.",
    );
  }
  let shrunkBy: number | undefined;
  const capture = async (): Promise<Uint8Array> => {
    // **驱动现在能用吗——不能用就一个字节都不拿。**
    const ready = await readinessOf(target.surface);
    assertCurrent(target, epoch);
    if (ready !== "ready") {
      throw createSurfaceRefusal(ready);
    }
    let bytes: Uint8Array;
    try {
      bytes = await target.surface.observe(kind, expected);
      assertCurrent(target, epoch);
    } catch (error) {
      /*
       * 驱动拍到一半发现锁屏了、人接手了：**照原理由报，但用这一册自己的话**——驱动的原话
       * 里可能有窗口标题和路径。不是拒绝的错误照原样往上走，和原来一样。
       */
      const refusal = surfaceRefusalOf(error);
      if (refusal !== undefined) throw createSurfaceRefusal(refusal.reason);
      throw error;
    }
    if (redact !== undefined) {
      bytes = await redact(bytes);
    }
    assertCurrent(target, epoch);
    const maxBytes = kind === "screenshot" ? Math.min(limits.maxObservationBytes, resourceMaxBytes) : limits.maxObservationBytes;
    if (bytes.byteLength > maxBytes) {
      /*
       * 截图超界**整张缩小**（脱敏之后再缩：盖住的那块缩完还是盖住的）；文字类和缩不下的截图**整份失败**，不给
       * 半份——半棵 DOM 看起来像一棵完整的 DOM。
       */
      const fitted = kind === "screenshot" ? await fitScreenshot(bytes, maxBytes) : undefined;
      assertCurrent(target, epoch);
      if (fitted === undefined) {
        throw createPrologueError(
          "UI_OBSERVATION_DENIED",
          `That observation is ${String(bytes.byteLength)} bytes, over the ${String(maxBytes)}-byte ceiling${kind === "screenshot" ? ", and it could not be shrunk to fit" : ""}; nothing was kept.`,
        );
      }
      bytes = fitted.bytes;
      shrunkBy = fitted.factor;
    }
    return bytes;
  };
  const ref = mintRef("observation", deps.newId());
  let bytes: Uint8Array | undefined;
  let takenAtMs = nowMs;
  if (asking) {
    /*
     * **问人走同一条副作用链**：这一眼成一笔 `read`，人批了才派出，派出那一下就是拿字节。人拒、撤、取消，一个字节
     * 都不拿；拿的时候出了错，这一笔照实记失败（只读，不进对账）。指纹里带这一次观察，两次问是两笔。
     * 注册到 `target.preparing` 与 `target.effects`，确保 `detach()` 取消并等待正在审的观察效应。
     */
    const observeFingerprint = `ui-observe:${ref.id}`;
    const checkObserve = (): void => {
      assertCurrent(target, epoch);
      if (target.failedPreparations.has(observeFingerprint)) {
        throw target.failedPreparations.get(observeFingerprint);
      }
    };
    checkObserve();
    const preparing = deps.chain
      .prepare(
        {
          ...proposal,
          inputFingerprint: observeFingerprint,
          ...(gate.origin === undefined ? {} : { origin: gate.origin }),
          ...(gate.approvalTtlMs === undefined ? {} : { approvalTtlMs: gate.approvalTtlMs }),
        },
        now,
        gate.restrict,
        checkObserve,
      )
      .then(
        async (asked) => {
          const askedRef = Object.freeze({ ...asked.ref });
          if (!target.effects.has(askedRef.id)) {
            target.effects.set(askedRef.id, { ref: askedRef });
          }
          try {
            checkObserve();
          } catch (error) {
            await state.cancelOriginal(target, askedRef.id);
            throw error;
          }
          return { asked, ref: askedRef };
        },
        (error: unknown) => {
          if (isUncertainPolicyCommit(error)) target.failedPreparations.set(observeFingerprint, error);
          throw error;
        },
      );
    target.preparing.add(preparing);
    let preparedObserve: Awaited<typeof preparing>;
    try {
      preparedObserve = await preparing;
    } finally {
      target.preparing.delete(preparing);
    }
    const { asked, ref: askedRef } = preparedObserve;
    try {
      try {
        if (asked.state === "awaiting-approval") {
          // 回调只负责唤醒；它不能另选一笔 effect 或捏造状态，真实状态一律从链上按 askedRef 回读。
          await gate.awaitApproval!(asked, now);
        }
        assertCurrent(target, epoch);
        const currentEffect = deps.chain.get(askedRef);
        if (currentEffect?.state !== "authorized") {
          throw createPrologueError("UI_OBSERVATION_DENIED", "Looking at this surface was not allowed; nothing was captured.");
        }
        if (clockMs !== undefined) {
          takenAtMs = await clockMs();
          assertCurrent(target, epoch);
        }
      } catch (error) {
        // 没派出的那一笔收掉，不留一笔「批过但没看」挂着；若已关机封口则遵从 cancelAfterPrepare 栅栏。
        const left = deps.chain.get(askedRef);
        if (left?.state === "awaiting-approval" || left?.state === "authorized") {
          await state.cancelAfterPrepare(target, askedRef.id).catch(() => undefined);
        }
        throw error;
      }
      /*
       * **人想的那一段里页面可能换了一家。** 批的是「看那一家」：派出前把身份和 scope 再问一遍，scope 得原样相等、
       * 身份得还是那一页，并按此刻的 scope 再过一次规则（这期间写下的「别看」照样拦得住）。对不上就不看，这一笔不派出。
       */
      let moved = false;
      // 再问的时候驱动直接说了为什么（锁屏、人接手）：照这个理由报，和不带门那条路一样。
      let refusedWith: SurfaceRefusalReason | undefined;
      const stillThere = async (): Promise<boolean> => {
        try {
          assertCurrent(target, epoch);
          const nowIdentity = await target.surface.identity();
          assertCurrent(target, epoch);
          const rawScope = await target.surface.scope();
          assertCurrent(target, epoch);
          const nowScope = assertScope(target.surface.kind, rawScope);
          if (nowScope !== scope || !sameIdentity(target.surface.kind, identity, nowIdentity)) { moved = true; return false; }
          if (stricter(deps.chain.evaluate({ ...proposal, inputFingerprint: `ui-observe:${scope}:${kind}` }).outcome, gate.restrict) === "deny") {
            moved = true;
            return false;
          }
          return true;
        } catch (error) {
          refusedWith = surfaceRefusalOf(error)?.reason;
          return false;
        }
      };
      try {
        await deps.chain.dispatch(askedRef, { recheck: stillThere, run: async () => { bytes = await capture(); } });
      } catch (error) {
        assertCurrent(target, epoch);
        if (refusedWith !== undefined) throw createSurfaceRefusal(refusedWith);
        if (moved) {
          throw createPrologueError(
            "UI_OBSERVATION_DENIED",
            "This surface moved to another page or site, or a rule now forbids looking, while the person decided; nothing was captured. Observe again.",
          );
        }
        throw error;
      }
    } finally {
      const tracked = target.effects.get(askedRef.id);
      if (tracked !== undefined && tracked.cancelling === undefined && tracked.cancelFailure === undefined) {
        const after = deps.chain.get(askedRef);
        if (after === undefined || (after.state !== "awaiting-approval" && after.state !== "authorized" && after.state !== "dispatching")) {
          target.effects.delete(askedRef.id);
        }
      }
    }
  } else {
    bytes = await capture();
  }
  if (bytes === undefined) throw createPrologueError("UI_OBSERVATION_DENIED", "Nothing was captured.");
  assertCurrent(target, epoch);
  const stage = deps.store.stage({
    mediaKind: kind === "screenshot" ? "binary" : "text",
    byteLength: bytes.byteLength,
    label: `${target.surface.kind} ${kind}`,
  });
  let body: Observation["body"];
  try {
    assertCurrent(target, epoch); stage.write(bytes); assertCurrent(target, epoch);
    body = stage.publish().ref;
  } catch (error) { stage.discard(); throw error; }
  const observation: Observation = {
    ref, targetRef: target.ref, kind, body, takenAtMs, expiresAtMs: takenAtMs + limits.observationTtlMs,
    ...(shrunkBy === undefined ? {} : { shrunkBy }),
  };
  state.pruneObservations(target, takenAtMs);
  // 身份原文进内部册子，**不进上面那份记录**。
  observations.set(observation.ref.id, { observation, target, identity, scope, epoch });
  return observation;
}

/**
 * 跳页对的是哪一家。**跨源时是目的地**：这一笔按目的地自己的全部结论判（没记住过就问一次，记住过就不再问），
 * 批过的是目的地那一家——一个站点的批准不能把 URL 带去任意别的源（URL 本身就装得下数据）。同源跳页仍是眼前
 * 这一家，站点的批准盖得住。跨源时眼前这一家那边显式的收紧（地板、询问规则）照样递进来：离开一家也得过它的规则。
 */
function navigateTarget(
  chain: UiControlDeps["chain"],
  action: UiAction,
  surface: SurfaceKind,
  current: string,
  probe: { readonly kind: EffectKind; readonly summary: string; readonly inputFingerprint: string; readonly origin?: EffectOrigin | undefined },
  restrict: PolicyOutcome | undefined,
): { readonly scope: string; readonly restrict: PolicyOutcome | undefined } {
  if (action.what !== "navigate") return { scope: current, restrict };
  // 和规则那一侧同一个归一化：`https://bank.example./` 就是 `https://bank.example`。
  const destination = assertScope("browser", new URL(action.url).origin);
  if (destination === current) return { scope: current, restrict };
  const here = chain.evaluate({
    kind: probe.kind,
    subject: { what: "surface", surface, scope: current, action: "navigate" },
    summary: probe.summary,
    inputFingerprint: probe.inputFingerprint,
    ...(probe.origin === undefined ? {} : { origin: probe.origin }),
  });
  return { scope: destination, restrict: stricter(restrict, tightening(here)) };
}

/** 对全部 `UiAction` 分支做深快照冻结，杜绝 `prepare → perform` 期间原地改参 TOCTOU。 */
function snapshotUiAction(action: UiAction): UiAction {
  switch (action.what) {
    case "pointer":
      return Object.freeze({
        what: "pointer",
        x: action.x,
        y: action.y,
        button: action.button,
        clicks: action.clicks,
        ...(action.node === undefined ? {} : { node: action.node }),
      });
    case "scroll":
      return Object.freeze({ what: "scroll", x: action.x, y: action.y, dx: action.dx, dy: action.dy });
    case "drag":
      return Object.freeze({ what: "drag", x: action.x, y: action.y, toX: action.toX, toY: action.toY });
    case "hover":
      return Object.freeze({ what: "hover", x: action.x, y: action.y });
    case "key":
      return Object.freeze({
        what: "key",
        keys: Array.isArray(action.keys) ? Object.freeze([...action.keys]) : action.keys,
      });
    case "text":
      return Object.freeze({
        what: "text",
        body:
          action.body !== null && typeof action.body === "object"
            ? Object.freeze({ kind: action.body.kind, id: action.body.id, revision: action.body.revision })
            : action.body,
      });
    case "navigate":
      return Object.freeze({ what: "navigate", url: action.url });
    case "wait":
      return Object.freeze({ what: "wait", ms: action.ms });
    case "viewport":
      return Object.freeze({ what: "viewport", width: action.width, mobile: action.mobile });
    case "upload":
      return Object.freeze({
        what: "upload",
        from: Array.isArray(action.from) ? Object.freeze([...action.from]) : action.from,
      });
    case "download":
      return Object.freeze({
        what: "download",
        to: Array.isArray(action.to) ? Object.freeze([...action.to]) : action.to,
      });
    case "app":
      return Object.freeze({ what: "app", app: action.app });
    case "menu":
      return Object.freeze({
        what: "menu",
        path: Array.isArray(action.path) ? Object.freeze([...action.path]) : action.path,
      });
  }
}

export async function prepareSurface(state: SurfaceState, deps: UiControlDeps, { observationRef, action, now, nowMs, gate, clockMs, cancelled }: Parameters<UiControl["prepare"]>[0]): Promise<UiProposal> {
  const { observations, cancelOriginal, planned } = state;
  const assertNotCancelled = surfaceCancellation(cancelled);
  const assertCurrent = (target: Parameters<SurfaceState["assertCurrent"]>[0], epoch: number) => {
    assertNotCancelled(); state.assertCurrent(target, epoch);
  };
  const seen = observations.get(observationRef.id);
  if (seen === undefined) {
    throw createPrologueError("UI_OBSERVATION_STALE", "There is no such observation.");
  }
  if (!seen.target.open) {
    throw createPrologueError(
      "UI_TARGET_UNAVAILABLE",
      "That interface target is closed; nothing was prepared.",
    );
  }
  if (nowMs >= seen.observation.expiresAtMs) {
    observations.delete(observationRef.id);
    // **过期的观察连提案都不给。**
    throw createPrologueError(
      "UI_OBSERVATION_STALE",
      "That observation has expired; observe again before preparing an action.",
    );
  }
  if (seen.epoch !== seen.target.epoch) {
    observations.delete(observationRef.id);
    /*
     * **切过应用之后，之前的观察连提案都不给。** 那一眼看的是另一个应用的窗口，照着它算出
     * 来的坐标落在现在这个应用的哪儿，谁都说不清。换过页面宽度也一样。
     */
    throw createPrologueError(
      "UI_OBSERVATION_STALE",
      "This surface switched applications or changed its page width after that observation; observe again before preparing an action.",
    );
  }
  const safeAction = snapshotUiAction(action);
  assertActionShape(safeAction, seen.target.surface.kind);
  const carried = safeAction.what === "upload" ? safeAction.from : safeAction.what === "download" ? safeAction.to : undefined;
  if (carried !== undefined) {
    const lower = carried.map((segment) => segment.toLowerCase());
    const candidates: readonly (readonly string[])[] =
      lower[0] === "private" && lower.length > 1 ? [carried, lower, lower.slice(1)] : [carried, lower];
    // **照那张「任何姿态都拒」的表核一遍本机路径。**
    if (candidates.some((segments) => alwaysDenies({ what: "path", segments }))) {
      throw createPrologueError(
        "UI_ACTION_DENIED",
        "That path is denied in every posture; nothing was prepared and nothing was transferred.",
      );
    }
  }
  /*
   * **准备不问驱动现在能不能用。** 准备不碰屏幕：它只是判这一笔该不该做、把它摆到人面前。
   * 在这里问的话，一时的「人在用」「锁着」会盖掉一条长期的拒绝——锁屏的时候规则说「别碰
   * 钥匙串」就再也说不出来了。能不能用在拿字节之前和动手之前问，那两处才碰屏幕。
   */
  /*
   * **做了收不回吗——在进链之前问。** 说收不回的那一笔归 `destructive`：一条「这个应用
   * 里本机改动都不用问」的批准，写的人想的是「可以帮我改改草稿」，不是「可以替我发出去」。
   */
  assertCurrent(seen.target, seen.epoch);
  const assessed = await assessmentOf(seen.target.surface, safeAction, state.expected(seen.target, seen.epoch, seen.identity, seen.scope, assertNotCancelled));
  assertCurrent(seen.target, seen.epoch);
  const label = labelOf(safeAction);
  const fallbackScope = safeAction.what === "app" ? safeAction.app : seen.scope;
  const fingerprint = "ui:" + await operationDigest([seen.observation.ref, safeAction]);
  const kind = assessed.irreversible ? "destructive" : kindOf(safeAction);
  const summary = assessed.irreversible
    ? `On this ${seen.target.surface.kind}: ${label}. IRREVERSIBLE${assessed.why === undefined ? "" : ` (${assessed.why})`}: this cannot be undone.`
    : `On this ${seen.target.surface.kind}: ${label}.`;
  const { scope, restrict } = navigateTarget(deps.chain, safeAction, seen.target.surface.kind, fallbackScope,
    { kind, summary, inputFingerprint: fingerprint, origin: gate?.origin }, gate?.restrict);
  const check = (): void => {
    assertCurrent(seen.target, seen.epoch);
    if (seen.target.failedPreparations.has(fingerprint)) throw seen.target.failedPreparations.get(fingerprint);
  };
  check();
  const preparing = deps.chain.prepare(
    {
      kind,
      // **主体里有「对谁动手」。**
      subject: {
        what: "surface",
        surface: seen.target.surface.kind,
        scope,
        action: safeAction.what,
      },
      summary,
      // 内容键里有**那一次观察**。
      inputFingerprint: fingerprint,
      uiProposal: {
        surface: seen.target.surface.kind,
        action: safeAction.what === "navigate"
          ? { what: "navigate", url: (() => { try { const u = new URL(safeAction.url); return `${u.origin}${u.pathname}`; } catch { return safeAction.url; } })() }
          : { ...safeAction },
        ...(assessed.irreversible ? { irreversible: assessed.why ?? "" } : {}),
      },
      /*
       * **要打的字就是这一笔的审查正文。** 批准的人得看见准确要输入什么——摘要里故意不放正文
       * （它会跟着回执和事件走），所以正文走审查引用，由 App 的审查界面按引用读出来给人看。
       */
      ...(safeAction.what === "text" ? { reviewRef: safeAction.body } : {}),
      ...(gate?.origin === undefined ? {} : { origin: gate.origin }),
      ...(gate?.approvalTtlMs === undefined ? {} : { approvalTtlMs: gate.approvalTtlMs }),
    },
    now,
    restrict,
    check,
  ).then(async (effect) => {
    const ref = Object.freeze({ ...effect.ref });
    let original = seen.target.effects.get(ref.id);
    let plan = original?.plan;
    if (!original || plan === undefined) {
      plan = { seen, action: safeAction, waitedMs: 0, assertNotCancelled,
        maxObservationBytes: (deps.limits ?? DEFAULT_UI_LIMITS).maxObservationBytes };
      original = { ref, plan };
      seen.target.effects.set(ref.id, original);
      if (seen.target.open && !state.ending) planned.set(ref.id, plan);
      state.pruneSettledEffects(seen.target);
    }
    const ownsPlan = plan.assertNotCancelled === assertNotCancelled;
    if (!ownsPlan) check(); // A duplicate's private cancellation never enters the original effect's cleanup catch.
    try { plan.assertNotCancelled(); state.assertCurrent(plan.seen.target, plan.seen.epoch); if (ownsPlan) check(); }
    catch (error) { await cancelOriginal(seen.target, original.ref.id); throw error; }
    if (!ownsPlan) check();
    // Registration and starting the existing approval notification share the
    // tracked job's last check. Only the human wait lives outside that job.
    let approval: Promise<UiProposal["effect"]> | undefined;
    try { approval = effect.state === "awaiting-approval" ? gate?.awaitApproval?.(effect, now) : undefined; }
    catch (error) {
      if (ownsPlan) {
        await cancelOriginal(seen.target, original.ref.id);
      } else {
        try { plan.assertNotCancelled(); state.assertCurrent(plan.seen.target, plan.seen.epoch); }
        catch { await cancelOriginal(seen.target, original.ref.id); }
      }
      throw error;
    }
    void approval?.catch(() => undefined);
    return { ref: original.ref, plan, approval };
  }, (error: unknown) => {
    if (isUncertainPolicyCommit(error)) seen.target.failedPreparations.set(fingerprint, error);
    throw error;
  });
  seen.target.preparing.add(preparing);
  let ready: Awaited<typeof preparing>;
  try {
    ready = await preparing;
  } finally {
    seen.target.preparing.delete(preparing);
  }
  const ownsPlan = ready.plan.assertNotCancelled === assertNotCancelled;
  try {
    ready.plan.assertNotCancelled();
    if (ready.approval !== undefined) {
      await ready.approval; // The callback wakes this call; it cannot choose another effect or invent its state.
      ready.plan.assertNotCancelled(); assertCurrent(seen.target, seen.epoch);
      if (clockMs !== undefined) {
        const waited = Math.max(0, (await clockMs()) - nowMs);
        ready.plan.assertNotCancelled(); assertCurrent(seen.target, seen.epoch);
        if (ownsPlan) ready.plan.waitedMs = waited;
      }
    }
    check();
    const effect = deps.chain.get(ready.ref);
    if (!effect) throw createPrologueError("UI_ACTION_INVALID", "The original interface effect is no longer available.");
    return { effect, decision: effect.decision, observationRef: seen.observation.ref };
  } catch (error) {
    // 准备所有者的审批拒绝 / 时钟异常 / 关窗 / 切应用退出均收掉未派出效应（关机封口后遵从 cancelAfterPrepare）；
    // 重复调用方自身的私有异常不取消原始计划，除非原始计划本身已取消或失效。
    let shouldCancel = ownsPlan;
    if (!shouldCancel) {
      try { ready.plan.assertNotCancelled(); state.assertCurrent(ready.plan.seen.target, ready.plan.seen.epoch); }
      catch { shouldCancel = true; }
    }
    if (shouldCancel) {
      await state.cancelAfterPrepare(seen.target, ready.ref.id);
    }
    throw error;
  }
}

/** `perform()` 附带的窗口图走与 `observeSurface` 相同的截图脱敏和尺寸收缩管线；已落地的动作不因附图不可用被改写成失败。 */
async function sanitizeModelImage(
  raw: Uint8Array,
  deps: UiControlDeps,
  maxObservationBytes: number,
  isStillCurrent: () => boolean,
): Promise<Uint8Array | undefined> {
  const policy = deps.screenshots ?? "redact";
  let bytes = raw;
  if (policy === "redact") {
    const redact = deps.redactScreenshot;
    if (redact === undefined) return undefined;
    try {
      const redacted = await redact(bytes);
      if (!(redacted instanceof Uint8Array)) return undefined;
      bytes = redacted;
    } catch {
      return undefined;
    }
    if (!isStillCurrent()) return undefined;
  }
  if (bytes.byteLength > maxObservationBytes) {
    try {
      const fitted = await fitScreenshot(bytes, maxObservationBytes);
      if (!isStillCurrent() || fitted === undefined) return undefined;
      bytes = fitted.bytes;
    } catch {
      return undefined;
    }
  }
  return isStillCurrent() ? bytes : undefined;
}

export async function performSurface(state: SurfaceState, deps: UiControlDeps, { effectRef: suppliedRef, nowMs, cancelled }: Parameters<UiControl["perform"]>[0]): Promise<UiReceipt> {
  const effectRef = Object.freeze({ ...suppliedRef });
  const { assertCurrent } = state;
  const held = state.planOf(effectRef);
  if (held === undefined) {
    throw createPrologueError("UI_ACTION_INVALID", "That effect was not prepared as an interface action.");
  }
  const assertNotCancelled = surfaceCancellation(cancelled);
  const assertCall = () => { held.assertNotCancelled(); assertNotCancelled(); };
  let actions = 0;
  let rawModelImage: Uint8Array | undefined;
  let pictureWhy: string | undefined;
  let performedEpoch = held.seen.epoch;
  /*
   * 驱动说「现在不行」的理由。**执行前那一问和中途抛出来的都记在这儿**，回执上照实报——
   * 「人在用」和「失败了」是模型要分开对待的两件事。
   */
  let refused: { readonly reason: SurfaceRefusalReason; readonly partial: boolean } | undefined;
  const current = (): boolean => {
    try { assertCall(); assertCurrent(held.seen.target, held.seen.epoch); return true; }
    catch (error) {
      const refusal = surfaceRefusalOf(error);
      if (refusal !== undefined) refused = { reason: refusal.reason, partial: false };
      return false;
    }
  };
  const afterPerformCurrent = (): boolean => {
    try { assertCall(); assertCurrent(held.seen.target, performedEpoch); return true; }
    catch { return false; }
  };
  try {
    const receipt = await deps.chain.dispatch(effectRef, {
      recheck: async (): Promise<boolean> => {
        /*
         * 执行前再核：没放弃、开着、新鲜、没切过应用、驱动能用、那一页、那一家。
         *
         * 任何一样对不上就不动手，链会把它标成失败，动作次数为零。
         */
        if (!current()) return false;
        if (nowMs >= held.seen.observation.expiresAtMs + held.waitedMs) {
          return false;
        }
        /*
         * **驱动现在能用吗。** 准备时问过一次，可那之后人可能等了一分钟才批——这中间他可能
         * 锁了屏、拿回了鼠标。这一问排在身份和 scope 前面：驱动没在跑的时候那两样也答不上来，
         * 而「驱动不可用」比「对不上」说得清。
         */
        const ready = await readinessOf(held.seen.target.surface);
        if (!current()) return false;
        if (ready !== "ready") {
          refused = { reason: ready, partial: false };
          return false;
        }
        try {
          // 只放过追踪参数（`sameIdentity`）；片段和别的差别照原文比。
          if (!sameIdentity(held.seen.target.surface.kind, held.seen.identity, await held.seen.target.surface.identity())) {
            return false;
          }
          if (!current()) return false;
          // **scope 也再核一遍（先同规则侧归一化再比对）。**
          const rawScope = await held.seen.target.surface.scope();
          if (!current()) return false;
          const scope = assertScope(held.seen.target.surface.kind, rawScope);
          return current() && scope === held.seen.scope;
        } catch (error) {
          const refusal = surfaceRefusalOf(error);
          if (refusal !== undefined) refused = { reason: refusal.reason, partial: false };
          return false;
        }
      },
      run: async (): Promise<void> => {
        assertCurrent(held.seen.target, held.seen.epoch);
        assertCall();
        if (held.action.what === "app" || held.action.what === "viewport") {
          /*
           * **派出切应用（或换宽度）就算换过。** 在叫驱动之前加：一次抛了错的切换也可能已经把前台换掉了，
           * 朝关着的方向错——之前的观察一律不作数，模型再看一眼就是了。
           */
          held.seen.target.epoch += 1;
          performedEpoch = held.seen.target.epoch;
        }
        let acted: Awaited<ReturnType<typeof held.seen.target.surface.perform>>;
        try {
          acted = await held.seen.target.surface.perform(held.action, state.expected(held.seen.target, held.seen.target.epoch, held.seen.identity, held.seen.scope, assertCall));
        } catch (error) {
          const refusal = surfaceRefusalOf(error);
          if (refusal === undefined) throw error;
          refused = { reason: refusal.reason, partial: refusal.partial };
          /*
           * **中途拒、可能已落了一部分的那一笔进对账**：它不是「明确没发生」，也不能「再来
           * 一次」——拖动按下了一半，再拖一次就是另一件事。一下都没落的就是一次失败。
           */
          throw refusal.partial
            ? createPrologueError(
                "EFFECT_RECONCILE_REQUIRED",
                "The surface refused part-way through; part of that action may already have happened.",
              )
            : createSurfaceRefusal(refusal.reason);
        }
        // 动作已经真正执行：立刻记账，不让后续读附图失败把已发生动作谎报成 actions: 0 或失败。
        actions += 1;
        try {
          rawModelImage = actPicture(acted);
        } catch (error) {
          pictureWhy = redactSurfaceError(error);
        }
      },
    });
    const modelImage =
      rawModelImage === undefined
        ? undefined
        : await sanitizeModelImage(rawModelImage, deps, held.maxObservationBytes, afterPerformCurrent);
    state.pruneSettledEffects(held.seen.target);
    return { effectRef, state: receipt.state, actions, why: pictureWhy, ...(modelImage === undefined ? {} : { modelImage }) };
  } catch (error) {
    // 状态**从链上读**。
    const after = deps.chain.get(effectRef);
    state.pruneSettledEffects(held.seen.target);
    return {
      effectRef,
      state: after?.state ?? "failed",
      actions,
      /*
       * 拒绝用这一册自己的话说（驱动的原话里可能有窗口标题和路径）；别的错误照原来，驱动
       * 那边说的话**脱一遍再走**——它可能带着地址栏和本机路径。
       */
      why:
        refused === undefined
          ? redactSurfaceError(error)
          : createSurfaceRefusal(refused.reason, { partial: refused.partial }).safeMessage,
      ...(refused === undefined ? {} : { refused: refused.reason }),
    };
  }
}
