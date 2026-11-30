/**
 * 授权根里的文件改动：补丁、删除 / 挪动、回退落盘。
 *
 * 同一台 Host 的写入在这里串行；每一笔先向 `NodeCheckpoints` 打检查点再动手。
 * 命令和进程不在这里，见 `node-processes.ts`。
 */

import {
  closeSync,
  existsSync,
  fchmodSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createPrologueError } from "../../kernel/core/index.js";
import {
  patchBaseUnchanged,
  type PatchProposal,
  type PatchReceipt,
  type PathChangeReceipt,
} from "../core/index.js";
import { inspectRegularUtf8, type NodeCheckpoints } from "./node-checkpoints.js";

export class NodeMutation {
  /**
   * 同一工作区的写入串行。按**解析后的真实路径**排队——两个名字指向
   * 同一文件也要排成一次一个，否则并发写会互相盖掉。
   */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly resolve: (rootId: string, relativePath: string, options?: { readonly removal?: boolean }) => string,
    private readonly checkpoints: NodeCheckpoints,
  ) {}

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    // 队列本身不因为某一次失败而断掉。
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private read(absolute: string): string | undefined {
    return existsSync(absolute) ? readFileSync(absolute, "utf8") : undefined;
  }

  /**
   * 临时文件 + fsync + 原子改名。写一半不会让原文变坏。
   * 改已有文件时沿用它原来的权限（可执行的脚本改完仍可执行）；新文件按普通文件的默认权限（0666 减去 umask）。
   */
  private write(absolute: string, text: string): number {
    mkdirSync(dirname(absolute), { recursive: true });
    const temp = `${absolute}.${randomBytes(6).toString("hex")}.tmp`;
    const bytes = Buffer.from(text, "utf8");
    let mode: number | undefined;
    try {
      mode = statSync(absolute).mode & 0o7777;
    } catch {
      mode = undefined;
    }
    try {
      const handle = openSync(temp, "wx", mode ?? 0o666);
      try {
        if (mode !== undefined) fchmodSync(handle, mode);
        writeSync(handle, bytes);
        fsyncSync(handle);
      } finally {
        closeSync(handle);
      }
      renameSync(temp, absolute);
      return bytes.byteLength;
    } catch (error) {
      try {
        rmSync(temp, { force: true });
      } catch {
        // 清不掉临时文件不改变「这次没写成」这个事实。
      }
      throw createPrologueError("PATCH_APPLY_FAILED", "The patch could not be written to disk.");
    }
  }

  async applyPatch(proposal: PatchProposal): Promise<PatchReceipt> {
    return this.serialize(async () => {
      const absolute = this.resolve(proposal.rootRef.id, proposal.path);
      let current: string | undefined;
      try {
        current = readFileSync(absolute, "utf8");
      } catch (error) {
        const code = (error as { code?: string } | undefined)?.code;
        if (code !== "ENOENT") {
          throw createPrologueError(
            "WORKSPACE_READ_FAILED",
            "The current file could not be read; the patch was not applied.",
          );
        }
      }

      // 分开核对存在性和正文。空文件不是不存在；读失败不是缺失。
      // 这一刻的磁盘才是真值，准备时读到的只是当时的样子。
      if (!patchBaseUnchanged(current, proposal)) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          current === undefined
            ? "That file no longer exists; the patch was not applied."
            : "That file changed after the patch was prepared; the patch was not applied.",
        );
      }

      // 先打检查点再写。回执要能指到它。
      const id = `cp-${randomBytes(8).toString("hex")}`;
      this.checkpoints.remember({
        id,
        directoryIdentity: this.checkpoints.identityFor(proposal.rootRef.id),
        sessionId: proposal.sessionId,
        runId: proposal.runId,
        takenAtMs: Date.now(),
        before: new Map([[proposal.path, current]]),
      });

      const byteLength = this.write(absolute, proposal.nextText);
      return {
        path: proposal.path,
        byteLength,
        checkpointId: id,
        // 摘要按**刚写下去的那些字节**算，和读取侧同一个算法。
        digest: createHash("sha256").update(proposal.nextText, "utf8").digest("hex"),
      };
    });
  }

  /**
   * 删一条路径，或者把它挪到别处。
   *
   * 和补丁走同一条路：**先打检查点再动手**，回退按它找。删掉的内容
   * 记在检查点里——不记的话，一次删除就是不可逆的，而补丁不是。
   */
  async changePath(input: {
    rootRef: { id: string };
    path: string;
    to?: string;
    sessionId?: string;
    runId?: string;
  }): Promise<PathChangeReceipt> {
    return this.serialize(async () => {
      // 删、挪的两头都按「会删会挪」解析：Host 自己的存储在它下面也拒。
      const absolute = this.resolve(input.rootRef.id, input.path, { removal: true });
      const current = this.read(absolute);
      if (current === undefined) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          `"${input.path}" does not exist; nothing was changed.`,
        );
      }
      const id = `cp-${randomBytes(8).toString("hex")}`;
      const before = new Map<string, string | undefined>([[input.path, current]]);
      if (input.to !== undefined) {
        // 目标位置**也进检查点**：它原来是空的，回退就该把它清掉。
        before.set(input.to, this.read(this.resolve(input.rootRef.id, input.to, { removal: true })));
      }
      this.checkpoints.remember({
        id,
        directoryIdentity: this.checkpoints.identityFor(input.rootRef.id),
        // **归属跟着这一笔走。** 原来这里硬写 `undefined`，于是一次
        // 删文件打的检查点谁也不属于——按 Session 列不到，回退也回不
        // 了它，而删掉的文件恰恰是最该回得来的。
        sessionId: input.sessionId,
        runId: input.runId,
        takenAtMs: Date.now(),
        before,
      });

      if (input.to !== undefined) {
        const target = this.resolve(input.rootRef.id, input.to, { removal: true });
        mkdirSync(dirname(target), { recursive: true });
        renameSync(absolute, target);
      } else {
        rmSync(absolute);
      }
      return { path: input.path, to: input.to, checkpointId: id };
    });
  }

  async rewindToCheckpoint(input: {
    rootRef: { id: string };
    checkpointId: string;
    expectPreview?: string;
    sessionId?: string;
  }): Promise<{ restored: readonly string[] }> {
    return this.serialize(async () => {
      const identity = this.checkpoints.identityFor(input.rootRef.id);
      const held = this.checkpoints.get(input.checkpointId);
      if (held === undefined || held.directoryIdentity !== identity) {
        throw createPrologueError(
          "CHECKPOINT_NOT_FOUND",
          "That checkpoint is not available for this authorized root.",
        );
      }
      if (input.sessionId !== undefined && held.sessionId !== input.sessionId) {
        throw createPrologueError(
          "CHECKPOINT_NOT_FOUND",
          "That checkpoint is not available for this session.",
        );
      }
      const planned: { path: string; absolute: string; before: string | undefined }[] = [];
      for (const [path, before] of held.before) {
        const absolute = this.resolve(input.rootRef.id, path);
        inspectRegularUtf8(absolute);
        planned.push({ path, absolute, before });
      }
      if (input.expectPreview !== undefined) {
        const now = this.checkpoints.previewHeld(input.rootRef.id, held, {});
        if (now.fingerprint !== input.expectPreview) {
          throw createPrologueError(
            "CHECKPOINT_STALE",
            "The files changed since that rewind was previewed; nothing was written. Preview again.",
          );
        }
      }
      const restored: string[] = [];
      let started = false;
      try {
        for (const one of planned) {
          if (one.before === undefined) {
            try {
              rmSync(one.absolute);
            } catch (error) {
              const code = (error as { code?: string } | undefined)?.code;
              if (code !== "ENOENT") {
                throw createPrologueError(
                  "PATCH_APPLY_FAILED",
                  `"${one.path}" could not be removed; rewind did not finish.`,
                );
              }
            }
          } else {
            this.write(one.absolute, one.before);
          }
          started = true;
          restored.push(one.path);
        }
      } catch (error) {
        if (started) {
          throw createPrologueError(
            "EFFECT_RECONCILE_REQUIRED",
            "Rewind started writing targets but could not confirm the whole batch.",
          );
        }
        throw error;
      }
      return { restored };
    });
  }
}
