/**
 * 派出栅栏：同一指纹只放行一次，**落盘**。
 *
 * 拥有：栅栏记录（`dispatch` 种类的存储记录）与发号器。
 * 崩溃之后问「这一笔到底发了没有」只能由这里回答——放在 JavaScript 内存里就答不出。
 */

import { createHash, randomUUID } from "node:crypto";
import { createPrologueError, isPrologueError, type ClockReading } from "../../kernel/core/index.js";
import {
  decodeMetadata,
  isPlainRecord,
  type DispatchPermit,
  type DispatchReceipt,
  type HostStorage,
  type PrologueHost,
} from "../core/index.js";

interface DispatchRow {
  state: "not-dispatched" | "dispatched" | "unknown";
  permitId: string;
  policyReceipt: string;
  expiresAtMs: number;
  receiptId: string | undefined;
  ok: boolean | undefined;
}

/** 落盘的栅栏记录是不是这个形状。`undefined` 的字段落盘时就没有，所以缺省放行。 */
const isDispatchRow = (value: unknown): value is DispatchRow =>
  isPlainRecord(value) &&
  (value.state === "not-dispatched" || value.state === "dispatched" || value.state === "unknown") &&
  typeof value.permitId === "string" &&
  typeof value.policyReceipt === "string" &&
  typeof value.expiresAtMs === "number" &&
  (value.receiptId === undefined || typeof value.receiptId === "string") &&
  (value.ok === undefined || typeof value.ok === "boolean");

/**
 * 指纹**不是**合法的存储 id。
 *
 * 它是一串任意内容（工具名 + 参数 JSON），里面有 `@` `:` `{` `"`。
 * 直接拿来当 key 会被存储的段校验拒掉——所以先摘成一串定长十六进制。
 * 摘要要**稳定**：重启之后同一笔指纹得摘出同一个 id，否则栅栏就断了。
 */
const dispatchId = (fingerprint: string): string =>
  createHash("sha256").update(fingerprint).digest("hex");

/**
 * 派出栅栏落盘。**这是这一册的全部意义。**
 *
 * 放在内存里的话，崩溃之后 JavaScript 只知道「我准备过」，答不出
 * 字节有没有真的上路——而那正是要答的那个问题。
 */
export class NodeDispatchFence {
  private nextDispatch = 1;

  constructor(
    private readonly storage: Pick<HostStorage, "get" | "commit">,
    private readonly clock: () => ClockReading,
  ) {}

  private async readWithVersion(fingerprint: string): Promise<{ readonly version: number; readonly row: DispatchRow } | undefined> {
    const held = await this.storage.get({ kind: "dispatch", id: dispatchId(fingerprint) });
    return held === undefined ? undefined : { version: held.version, row: decodeMetadata(held, isDispatchRow, "dispatch fence") };
  }

  private async write(fingerprint: string, expectedVersion: number, row: DispatchRow): Promise<void> {
    await this.storage.commit({
      kind: "dispatch",
      id: dispatchId(fingerprint),
      metadata: { ...row },
      expectedVersion,
    });
  }

  /*
   * 派出栅栏**落盘**。
   *
   * 放在内存里的话，崩溃之后 JavaScript 只知道「我准备过」，答不出
   * 字节有没有真的上路——而那正是这一册要答的那个问题。
   */
  async open(input: Parameters<PrologueHost["openDispatch"]>[0]): Promise<DispatchPermit> {
    const held = await this.readWithVersion(input.fingerprint);
    if (held !== undefined) {
      throw createPrologueError(
        "EFFECT_ALREADY_DISPATCHED",
        `That effect fingerprint already passed the dispatch fence (${held.row.state}).`,
      );
    }
    const permit: DispatchPermit = {
      id: `dispatch-${this.nextDispatch++}-${randomUUID()}`,
      fingerprint: input.fingerprint,
      expiresAtMs: this.clock().monotonicMs + input.ttlMs,
    };
    try {
      await this.write(input.fingerprint, 0, {
        state: "unknown",
        permitId: permit.id,
        policyReceipt: input.policyReceipt,
        expiresAtMs: permit.expiresAtMs,
        receiptId: undefined,
        ok: undefined,
      });
    } catch (error) {
      if (isPrologueError(error) && error.code === "STORAGE_CONFLICT") {
        throw createPrologueError(
          "EFFECT_ALREADY_DISPATCHED",
          "That effect fingerprint already passed the dispatch fence concurrently.",
        );
      }
      throw error;
    }
    return permit;
  }

  async close(input: Parameters<PrologueHost["closeDispatch"]>[0]): Promise<DispatchReceipt> {
    const found = await this.readWithVersion(input.permit.fingerprint);
    const held = found?.row;
    if (found === undefined || held === undefined || held.permitId !== input.permit.id || held.state !== "unknown") {
      /*
       * **一次性：用掉就没了。**
       *
       * `state !== "unknown"` 意味着这一笔已经收过口了。不拦的话，
       * 同一张许可能把一笔已经记成成功的改成失败——那不是「最多
       * 一次」，那是让回执可以被改写。
       */
      throw createPrologueError("CREDENTIAL_USE_TOKEN_SPENT", "That dispatch permit is not open.");
    }
    if (this.clock().monotonicMs > held.expiresAtMs) {
      throw createPrologueError("CREDENTIAL_USE_TOKEN_EXPIRED", "That dispatch permit expired.");
    }
    const receiptId = `receipt-${this.nextDispatch++}-${randomUUID()}`;
    await this.write(input.permit.fingerprint, found.version, {
      ...held,
      state: "dispatched",
      receiptId,
      ok: input.ok,
    });
    return { fingerprint: input.permit.fingerprint, state: "dispatched", receiptId, ok: input.ok };
  }

  async inspect(input: Parameters<PrologueHost["inspectDispatch"]>[0]): Promise<DispatchReceipt> {
    const held = (await this.readWithVersion(input.fingerprint))?.row;
    if (held === undefined) {
      // 没有这一笔的记录 —— **确定没上路**。
      return { fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: undefined };
    }
    return {
      fingerprint: input.fingerprint,
      state: held.state,
      receiptId: held.receiptId,
      ok: held.ok,
    };
  }

  async settle(input: Parameters<PrologueHost["settleDispatch"]>[0]): Promise<DispatchReceipt> {
    const found = await this.readWithVersion(input.fingerprint);
    const held = found?.row;
    if (found === undefined || held === undefined) {
      return { fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: undefined };
    }
    if (held.state !== "unknown") {
      // 已经收过口了，不重收。
      return { fingerprint: input.fingerprint, state: held.state, receiptId: held.receiptId, ok: held.ok };
    }
    /*
     * **只有两种证明收得了口。**
     *
     * 回执要真的是这一笔的；「已知没发生」要给出理由。别的都无效，
     * 无效就还是 `unknown`——继续对账，不许自动重做。
     */
    if (input.proof.kind === "host-receipt") {
      if (held.receiptId === undefined || held.receiptId !== input.proof.receiptId) {
        return { fingerprint: input.fingerprint, state: "unknown", receiptId: held.receiptId, ok: undefined };
      }
      await this.write(input.fingerprint, found.version, { ...held, state: "dispatched" });
      return { fingerprint: input.fingerprint, state: "dispatched", receiptId: held.receiptId, ok: held.ok };
    }
    if (input.proof.why.trim().length < 1) {
      return { fingerprint: input.fingerprint, state: "unknown", receiptId: held.receiptId, ok: undefined };
    }
    await this.write(input.fingerprint, found.version, { ...held, state: "not-dispatched", ok: false });
    return { fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: false };
  }
}
