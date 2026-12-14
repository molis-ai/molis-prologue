/**
 * 授权根里的文件改动：补丁、删除 / 挪动、回退落盘。
 *
 * 同一台 Host 的写入在这里串行；每一笔先向 `NodeCheckpoints` 打检查点再动手。
 * 命令和进程不在这里，见 `node-processes.ts`。
 */

import {
  closeSync,
  fchmodSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import {
  patchBaseUnchanged,
  type PatchProposal,
  type PatchReceipt,
  type PathChangeReceipt,
} from "../core/index.js";
import {
  inspectRegularBytes,
  snapshotFromBytes,
  snapshotToBytes,
  type BeforeSnapshot,
  type NodeCheckpoints,
} from "./node-checkpoints.js";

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

  /**
   * 补丁复核用的当前文本：经 `O_NOFOLLOW` 打开防 TOCTOU 符号链接替换；
   * 不存在返回 `undefined`，符号链接报 `ROOT_PATH_DENIED`，其余读失败报 `WORKSPACE_READ_FAILED`。
   */
  private readPatchCurrent(absolute: string): string | undefined {
    let inspected: ReturnType<typeof inspectRegularBytes>;
    try {
      inspected = inspectRegularBytes(absolute);
    } catch (error) {
      if (isPrologueError(error) && error.code === "ROOT_PATH_DENIED") {
        throw error;
      }
      throw createPrologueError(
        "WORKSPACE_READ_FAILED",
        "The current file could not be read; the patch was not applied.",
      );
    }
    if (!inspected.exists) {
      return undefined;
    }
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(inspected.bytes);
    } catch {
      throw createPrologueError(
        "WORKSPACE_READ_FAILED",
        "The current file could not be read; the patch was not applied.",
      );
    }
  }

  /**
   * 临时文件 + fsync + 原子改名。写一半不会让原文变坏。
   * 改已有文件时沿用它原来的权限（可执行的脚本改完仍可执行）；新文件按普通文件的默认权限（0666 减去 umask）。
   */
  private writeBytes(absolute: string, bytes: Uint8Array): number {
    const temp = `${absolute}.${randomBytes(6).toString("hex")}.tmp`;
    let mode: number | undefined;
    try {
      const st = lstatSync(absolute);
      if (st.isSymbolicLink()) {
        throw createPrologueError("ROOT_PATH_DENIED", "Refusing to write through a symbolic link.");
      }
      mode = st.mode & 0o7777;
    } catch (error) {
      if (isPrologueError(error)) throw error;
      mode = undefined;
    }
    try {
      mkdirSync(dirname(absolute), { recursive: true });
      const handle = openSync(temp, "wx", mode ?? 0o666);
      try {
        if (mode !== undefined) fchmodSync(handle, mode);
        writeFileSync(handle, bytes);
        fsyncSync(handle);
      } finally {
        closeSync(handle);
      }
      renameSync(temp, absolute);
      return bytes.byteLength;
    } catch {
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
      this.checkpoints.loadIndex();
      const absolute = this.resolve(proposal.rootRef.id, proposal.path);
      const current = this.readPatchCurrent(absolute);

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

      // 先打检查点再写。回执要能指到它；若写盘失败则撤掉检查点不留幽灵记录。
      const id = `cp-${randomBytes(8).toString("hex")}`;
      this.checkpoints.remember({
        id,
        directoryIdentity: this.checkpoints.identityFor(proposal.rootRef.id),
        sessionId: proposal.sessionId,
        runId: proposal.runId,
        takenAtMs: Date.now(),
        before: new Map<string, BeforeSnapshot | undefined>([[proposal.path, current]]),
      });

      const nextBytes = Buffer.from(proposal.nextText, "utf8");
      let byteLength: number;
      try {
        byteLength = this.writeBytes(absolute, nextBytes);
      } catch (error) {
        this.checkpoints.forget(id);
        throw error;
      }
      return {
        path: proposal.path,
        byteLength,
        checkpointId: id,
        // 摘要按**刚写下去的那些字节**算，和读取侧同一个算法。
        digest: createHash("sha256").update(nextBytes).digest("hex"),
      };
    });
  }

  /**
   * 删一条路径，或者把它挪到别处。
   *
   * 和补丁走同一条路：**先打检查点再动手**，回退按它找。删掉的内容
   * 按原字节记在检查点里（文本与二进制都保真）——不记的话，一次删除就是不可逆的。
   */
  async changePath(input: {
    rootRef: { id: string };
    path: string;
    to?: string;
    sessionId?: string;
    runId?: string;
  }): Promise<PathChangeReceipt> {
    return this.serialize(async () => {
      this.checkpoints.loadIndex();
      // 删、挪的两头都按「会删会挪」解析：Host 自己的存储在它下面也拒。
      const absolute = this.resolve(input.rootRef.id, input.path, { removal: true });
      const current = inspectRegularBytes(absolute);
      if (!current.exists) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          `"${input.path}" does not exist; nothing was changed.`,
        );
      }
      const id = `cp-${randomBytes(8).toString("hex")}`;
      const before = new Map<string, BeforeSnapshot | undefined>([
        [input.path, snapshotFromBytes(current.bytes)],
      ]);
      const target =
        input.to === undefined ? undefined : this.resolve(input.rootRef.id, input.to, { removal: true });
      if (input.to !== undefined && target !== undefined && target !== absolute) {
        // 目标位置**也进检查点**：按原字节读，它原来是空的回退才删，原有二进制文件完整保留不误删。
        const existingTarget = inspectRegularBytes(target);
        before.set(input.to, existingTarget.exists ? snapshotFromBytes(existingTarget.bytes) : undefined);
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

      try {
        if (target !== undefined) {
          mkdirSync(dirname(target), { recursive: true });
          renameSync(absolute, target);
        } else {
          rmSync(absolute);
        }
      } catch {
        this.checkpoints.forget(id);
        throw createPrologueError(
          "PATCH_APPLY_FAILED",
          target !== undefined
            ? "The path could not be moved on disk."
            : "The path could not be removed on disk.",
        );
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
      const planned: { path: string; absolute: string; before: BeforeSnapshot | undefined }[] = [];
      for (const [path, before] of held.before) {
        const absolute = this.resolve(input.rootRef.id, path);
        inspectRegularBytes(absolute);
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
            this.writeBytes(one.absolute, snapshotToBytes(one.before));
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
