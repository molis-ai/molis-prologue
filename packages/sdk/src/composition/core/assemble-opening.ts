/**
 * **装配的第一相：握手。**
 *
 * 从 `createRuntime` 里拆出来的（见 `composition/README.md`）：那个函数原来是 4600 行的一条直线，
 * 现在它只负责把几相按顺序接起来。这一相放在最前，是因为它**决定后面每一相能不能开始**。
 */

import type { CreateRuntimeInput, RuntimeState, SlotInput } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import {
  createPrologueError,
  validateAppIdentity,
  type RuntimeIdentity,
  type ClockReading,
} from "../../kernel/core/index.js";
import {
  buildCapabilityReport,
  resolvePreset,
  assertAppMaySetSlots,
  resolveSlots,
  slotImpl,
  DEFAULT_RUNTIME_DEFAULTS,
  type AssemblyReceipt,
  type RuntimeDefaults,
  type SlotDescriptor,
} from "../../runtime/core/index.js";
import { resolveModuleConfig, type ResolvedConfig } from "./config.js";
import {
  type HostCapability,
  type HostHandshakeReceipt,
  type HostCapabilityTable,
  DENY_ALL,
  HOST_PROTOCOL_MAJOR,
  isCapabilityPresent,
} from "../../host/core/index.js";
import { createSecretScanner } from "../../workspace/core/index.js";
import type { Guardrail } from "../../agent/core/index.js";
import {
  expandPermissionMode,
  freezeRules,
  expandPosturePreset,
  resolvePosture,
  type PolicyRule,
  type Posture,
} from "../../effect-policy/core/index.js";

/** Runtime 本身离不开的能力。App 的 `require` 只能加，不能减。 */
const ALWAYS_REQUIRED: readonly HostCapability[] = ["clock"];

/** 装配这一相算出来的东西。**要握手回执才算得出来。** */
interface AssemblyPhase {
  readonly guardrails: readonly Guardrail[];
  readonly assembly: AssemblyReceipt;
  readonly defaults: RuntimeDefaults;
}

/** 判据这一相算出来的东西。**都是不可变的，而且不碰 Host。** */
interface Judgement {
  readonly posture: Posture;
  readonly config: ResolvedConfig;
  readonly rules: readonly PolicyRule[];
}

/**
 * 模型可见的会话编排面。**每一个只调用已有主人。**
 *
 * 从 `startAgentRun` 里抽出来的六十行。真正写 Session 的仍是 Session，
 * 真正写投递的仍是投递——这一层只是把它们摆成模型点得到的形状。
 *
 * 这就是 `collaboration` 那一槽的窄口所在：换掉这一份，就换掉了「多个
 * 执行单元怎么协作」，而不用碰 Session 本身。
 */
function mergeSlotDeclarations(
  computed: Partial<Record<string, { readonly implementation: string }>>,
  supplied: SlotInput | undefined,
): Partial<Record<string, SlotDescriptor>> {
  const merged: Record<string, SlotDescriptor> = {};
  for (const [name, base] of Object.entries(computed)) {
    if (base !== undefined) {
      merged[name] = { ...base, version: "1" };
    }
  }
  for (const [name, given] of Object.entries(supplied ?? {})) {
    if (given === undefined) {
      continue;
    }
    // App 给了什么就用什么；没给的沿用算好的那一份。
    merged[name] = { ...merged[name], ...given };
    if (["memory-recaller", "memory-extractor"].includes(name) && given.impl === undefined) {
      const { implementation: _name, ...declaration } = merged[name]!;
      merged[name] = declaration;
    }
  }
  return merged;
}

function assertProtocol(manifest: HostHandshakeReceipt["manifest"]): void {
  if (manifest.protocol.major !== HOST_PROTOCOL_MAJOR) {
    throw createPrologueError(
      "HOST_PROTOCOL_MISMATCH",
      `This build speaks Host protocol ${HOST_PROTOCOL_MAJOR}.x; the Host speaks ` +
        `${manifest.protocol.major}.${manifest.protocol.minor}.`,
    );
  }
}

/**
 * 求交，不是求并：Runtime 只能收紧，不能替 Host 宣布有什么。
 * `undetermined` 按缺处理——探不出来的隔离不能当成已有。
 */
function assertCapabilities(
  table: HostCapabilityTable,
  requested: readonly HostCapability[],
): void {
  const needed = [...new Set([...ALWAYS_REQUIRED, ...requested])];
  const missing = needed
    .filter((capability) => !isCapabilityPresent(table, capability))
    .map((capability) => `${capability} is ${table[capability]}`);
  if (missing.length > 0) {
    throw createPrologueError(
      "HOST_CAPABILITY_MISSING",
      `This Host cannot provide every required capability: ${missing.join(", ")}.`,
    );
  }
}

/**
 * 把姿态、权限模式、配置、规则一次算出来。
 *
 * 这一相**只读 `input`**——不碰存储、不碰出网、不握手。抽出来是为了让
 * 装配根里「算判据」和「接线」分得开：它们的失败方式完全不同，判据
 * 算错是**创建就该失败**，接线错是跑起来才炸。
 */
function resolveJudgement(input: CreateRuntimeInput): Judgement {
  const preset =
    input.posturePreset === undefined
      ? undefined
      : expandPosturePreset(input.posturePreset, input.posture ?? {});
  const posture = resolvePosture(preset?.posture ?? input.posture ?? {});
  /*
   * 模式排在 App 规则**前面**。
   *
   * 求值器在同一档里取第一条命中的，所以模式的 ask 会先于 App 的 ask
   * 被读到——两条都是 ask，谁先无所谓；而模式的 allow 排在前面时，
   * App 那条更宽的 allow 也不会先被取走它的 `why`。
   */
  /** 显式给的模式盖掉预设展开出来的那一份。 */
  const effectiveMode = input.permissionMode ?? preset?.permissionMode;
  // 一次解析，装配根往下发。模块不再各自留一份写死的默认。
  const config = resolveModuleConfig(input.config);
  const rules = freezeRules([
    ...(effectiveMode === undefined ? [] : expandPermissionMode(effectiveMode)),
    ...(input.rules ?? []),
  ]);

  return Object.freeze({ posture, config, rules });
}

/**
 * 按槽解析装配，并把护栏和运行默认一起定下来。
 *
 * 和 `resolveJudgement` 分开，是因为这一相**要 Host 的能力表**：一槽
 * 要的能力不在就是 `unavailable`，那是求交出来的结果，不是配置。
 */
function resolveAssemblyPhase(
  input: CreateRuntimeInput,
  receipt: HostHandshakeReceipt,
): AssemblyPhase {
  /*
   * 护栏要分两步走。
   *
   * 「这一槽算不算装了」得先知道，才画得出下面那张声明表；而「到底
   * 跑哪一份」得等状态解出来才算数——App 明确关掉的那一槽不该还在跑。
   */
  const declaredRails = (input.slots?.guardrail?.impl ?? []) as readonly Guardrail[];
  const assembly = resolveSlots({
    declared: {
      // 现役真的装了的那几槽。没装的照实报 unavailable——这正是这份
      // 回执的意义：**它说的是现在到底装了什么**，不是「应该装什么」。
      host: { implementation: "assembled-host", version: "1" },
      /*
       * `collaboration` 和 `hook-transport` 也真的装了——声明在下面那张
       * 算好的表里：子任务走 `subagents` 那套派出与深度计数，钩子总线
       * 接在工具那道门上。
       *
       * 之前漏声明，于是这份回执对两个**能用**的能力报 `unavailable`
       * ——它说的应该是「现在到底装了什么」，报反了比不报更糟。
       */
      /*
       * 护栏**只有 App 挂了才算装上**。
       *
       * SDK 不内置任何一条具体规则——内置规则会变成产品判断。没挂就
       * 照实报 `unavailable`，而不是给一条「默认放行」的假护栏。
       */
      ...(declaredRails.length > 0
        ? { guardrail: { implementation: "app-supplied", version: "1" } }
        : {}),
      /*
       * App 传的**逐字段盖**，不整份换掉。
       *
       * 整份换的话，一个只给了 `impl`、没给名字的槽会把上面算好的
       * `implementation` 抹成 `undefined`——回执就说不出这一槽装的是
       * 谁那一份，而那正是这份回执存在的理由。
       */
      ...mergeSlotDeclarations(
        {
          "model-protocol": {
            implementation:
              (input.slots?.["model-protocol"]?.impl ?? []).length < 1
                ? "built-in-adapters"
                : "app-supplied",
          },
          "tool-executor": {
            implementation:
              input.slots?.["tool-executor"]?.impl === undefined
                ? "built-in-executor"
                : "app-supplied",
          },
          "agent-loop": {
            implementation:
              input.slots?.["agent-loop"]?.impl === undefined
                ? "built-in-loop"
                : "app-supplied",
          },
          collaboration: {
            implementation:
              input.slots?.collaboration?.impl === undefined
                ? "built-in-subagents"
                : "app-supplied",
          },
          "context-pack": {
            implementation:
              input.slots?.["context-pack"]?.impl === undefined
                ? "built-in-pack"
                : "app-supplied",
          },
          "hook-transport": {
            implementation:
              input.slots?.["hook-transport"]?.impl === undefined
                ? "in-process-hooks"
                : "app-supplied",
          },
          /*
           * 压缩**只有 App 挂了才算装上**，和护栏同一个道理：把一长段
           * 对话收成一小段要调模型，选哪个模型、收成什么样是产品判断，
           * 所以 SDK 不带摘要器。没挂就照实报 `unavailable`——报一个
           * 指向空处的 `built-in-compaction` 比不报更坏：回执说装了，
           * 循环里却拿不到 compactor，于是超预算时悄悄不压。
           *
           * 它得待在这张**算好的表**里，不能像以前那样单独静态声明：
           * 静态那份吃不到下面的逐字段盖，App 只给 `impl` 没给名字时
           * 名字会被抹成 `undefined`，整槽反而变 `unavailable`。
           */
          ...(input.slots?.["memory-extractor"]?.impl === undefined
            ? {}
            : { "memory-extractor": { implementation: "app-supplied" as const } }),
          ...(input.slots?.["memory-recaller"]?.impl === undefined
            ? {}
            : { "memory-recaller": { implementation: "app-supplied" as const } }),
          ...(input.slots?.["context-compaction"]?.impl === undefined
            ? {}
            : { "context-compaction": { implementation: "app-supplied" as const } }),
          ...((input.slots?.["document-parser"]?.impl ?? []).length < 1
            ? {}
            : { "document-parser": { implementation: "app-supplied" as const } }),
          ...(input.slots?.exporter?.impl === undefined
            ? {}
            : { exporter: { implementation: "app-supplied" as const } }),
          ...(declaredRails.length > 0
            ? { guardrail: { implementation: "app-supplied" as const } }
            : {}),
        },
        input.slots,
      ),
    },
    capabilities: Object.entries(receipt.manifest.capabilities)
      .filter(([, state]) => state === "present")
      .map(([name]) => name),
  });
  /** 真正要跑的那一份。**不 ready 就是没有**——关掉的槽不该还在跑。 */
  const guardrails = (slotImpl(assembly, input.slots, "guardrail") ?? []) as readonly Guardrail[];
  const defaults: RuntimeDefaults = Object.freeze({
    ...DEFAULT_RUNTIME_DEFAULTS,
    ...(input.defaults ?? {}),
  });

  return Object.freeze({ guardrails, assembly, defaults });
}

/**
 * 握手之前先把判据算完，握手之后冻住身份、按槽回执和运行默认。
 *
 * 这是整条装配链上**唯一先碰 Host 的一相**：它之后的每一次检查失败，都必须让
 * 后续 Host 命令次数为零——所以预设、档位、配置、规则、密钥扫描模式先全部核完，
 * 再握手，再把放行和沙箱档位落到 Host 上，最后才交出身份。
 */
export async function assembleOpening(
  input: CreateRuntimeInput,
): Promise<Pick<
  RuntimeScope,
  | "assembled"
  | "posture"
  | "runtimeConfig"
  | "rules"
  | "secretScanner"
  | "receipt"
  | "guardrails"
  | "assembly"
  | "defaults"
  | "identity"
  | "cells"
  | "report"
>> {
  const app = validateAppIdentity(input.app);
  if (input.host === undefined || input.host === null) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A Host is required.");
  }

  // 握手是这条链上唯一先发的命令。它之后的每一次检查失败都必须
  // 让后续 Host 命令次数为零——所以先全部核完，再交出 Runtime。
  // 预设与档位先解析：想关硬边界、或给出非法档位组合，都在**握手之前**
  // 失败，Host 命令次数为零。
  const assembled = resolvePreset(
    input.preset ?? "model-only",
    input.disable ?? [],
  );
  /*
   * 判据这一相：姿态、权限模式、按模块分组的配置、规则。
   *
   * **全在碰 Host 之前算完。** 非法组合（例如「几乎不问」叠在只读沙箱
   * 上）要在握手之前就失败——那样外部副作用是真的为零，而不是「握过
   * 手之后才发现不该建」。
   */
  const judgement = resolveJudgement(input);
  const { posture, config: runtimeConfig, rules } = judgement;
  /*
   * 写前扫密钥：内置名单 + App 配的额外模式。模式在**这里**核——不合法
   * 或会灾难性回溯的让建 Runtime 失败，不留到写盘那一刻。
   */
  const secretScanner = createSecretScanner(runtimeConfig.workspace.secretPatterns);
  assertAppMaySetSlots(input.slots);
  if (!Number.isFinite(runtimeConfig.workspace.leaseWaitMs) || runtimeConfig.workspace.leaseWaitMs < 0) {
    throw createPrologueError(
      "RUNTIME_OPTIONS_INVALID",
      "config.workspace.leaseWaitMs must be a finite number of milliseconds, zero or more.",
    );
  }
  const receipt = await input.host.handshake({ app });
  assertProtocol(receipt.manifest);
  assertCapabilities(receipt.manifest.capabilities, input.require ?? []);
  // 放行声明必须在交出 Runtime 之前落到 Host 上，否则会出现
  // 「Runtime 已 ready 但闸还没设」的空窗。
  await input.host.allowNetwork(input.network ?? DENY_ALL);
  /*
   * 沙箱档也要落到 Host 上，而且**在交出 Runtime 之前**。
   *
   * 不落的话，Host 那侧永远停在最严的默认档——JS 这边以为自己是
   * `workspace-write`，Host 那边照样拒。更要紧的是反过来：档位只活在
   * JS 里的话，「已隔离」就是 JavaScript 自己宣布的，而需求写着这一条
   * 不成立。落下去之后 Host **每一次执行前再核一遍**。
   */
  await input.host.declareSandbox({
    posture: posture.sandbox,
  });

  /*
   * 按槽解析并冻住。**和 Host 能力求交**——一槽要的能力不在就是
   * `unavailable`，而不是「先装上，用到再说」。
   */
  /*
   * 装配这一相：护栏、按槽的回执、运行默认。
   *
   * 它要**握手回执**才算得出来——槽和 Host 能力求交，缺一样就
   * `unavailable`。所以它排在握手之后，和上面那一相分开。
   */
  const { guardrails, assembly, defaults } = resolveAssemblyPhase(
    input,
    receipt,
  );
  const identity: RuntimeIdentity = {
    app,
    ownerSubjectId: receipt.ownerSubjectId,
    runtimeInstanceId: receipt.runtimeInstanceId,
  };
  /**
   * 运行期会变的三样：Runtime 的状态、最近一次 Host 读数、id 计数器。
   *
   * 收成一个对象，是因为它们被好几处闭包和成员**共享着读写**——分到不同的文件
   * 以后，局部变量就没法再这么共享了。其余局部都是装配完就不再变的 `const`。
   */
  const cells: { state: RuntimeState; lastClock: ClockReading; nextId: number } = {
    state: "ready",
    lastClock: receipt.clockBaseline,
    nextId: 0,
  };
  const report = buildCapabilityReport(
    receipt.manifest.capabilities,
    input.require ?? [],
  );
  return {
    assembled,
    posture,
    runtimeConfig,
    rules,
    secretScanner,
    receipt,
    guardrails,
    assembly,
    defaults,
    identity,
    cells,
    report,
  };
}
