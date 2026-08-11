# WO-ITEM-04-003-A Operation ExactRef value validator amendment

> 这是 `ACT-ITEM-04-003` 与 `ACT-ITEM-02-007` 的共同纯前置。它只闭合 operation ref 的唯一 value owner，不实现 Operation 状态机、repository 或 Runtime lifecycle。

> **后置 import-only amendment：** validator grammar/verdict仍由本任务唯一拥有；`WO-ITEM-04-001-A` 在 accepted `WO-ITEM-02-002-D` 后只把 `ExactRef` type import从Host compatibility path改为 `kernel/identity.ts`。本文凡称 generic type位于 `host/contract.ts` 的历史描述不再是 current source owner，不得据此保留 Domain→Host edge。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-003-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | `WO-ITEM-02-002`（`ExactRef<K>` 唯一结构类型 source 已验收） |
| 后继 | `WO-ITEM-02-007`、`WO-ITEM-04-003`；本任务验收前二者 execution 保持 `blocked` |

## 1. 功能与目标

为所有 Runtime gate 与 Operation repository 提供同一份 `ExactRef<"operation">` value verdict：合法输入得到 fresh frozen ref；任意 shape、ID 或 revision 歧义得到 frozen invalid verdict且没有 partial ref、throw、I/O 或 active/persistence mutation。

## 2. 必要背景与系统边界

- `packages/sdk/src/host/contract.ts` 只拥有 generic `ExactRef<K>` TypeScript 结构；它明确把资源 value validator留给资源 owner。
- ITEM-04 是 Operation identity/state 的唯一 owner，因此 grammar 不能由 ITEM-02 lifecycle、Model/Function/Agent consumer 或 repository各自定义。
- 本任务只 type-import `ExactRef`。它不 import Host/Runtime error factory，不验证 owner/existence/state，不接触 Session、Clock、storage、Provider、Tool 或 package entrypoint。

唯一调用链：

```text
unknown ref
→ validateOperationRef（ITEM-04 unique pure source）
→ valid frozen ExactRef 或 frozen invalid verdict
→ consumer-owned mapping
   ├─ Runtime gate: RUNTIME_OPTIONS_INVALID / active set unchanged
   └─ Operation command/query: ITEM-04 input error / persistence unchanged
```

## 3. 架构位置与调用链

| 组件 | 输入 → 输出 | 副作用 |
|---|---|---|
| `session/domain/operation-ref.ts` | unknown → `OperationRefValidationResult` | pure、同步、non-throwing |
| `operation-ref-v1.json` (`FX-ITEM-04-014`) | hand-authored value/descriptor cases | oracle only |
| `operation-ref.test.ts` | fixture + adversarial descriptors → exact verdict | 无生产状态 |

## 4. 技术逻辑

source exports 恰好为：

```ts
export type OperationRefValidationResult =
  | Readonly<{ readonly status: "valid"; readonly ref: ExactRef<"operation"> }>
  | Readonly<{ readonly status: "invalid" }>;

export function validateOperationRef(input: unknown): OperationRefValidationResult;
```

控制顺序与 value contract：

1. 在 try boundary 内检查 outer 是 `Object.prototype` plain object；own keys恰好三个 string key且无 symbol，三字段均为 own enumerable data property。任何 Proxy trap/accessor/class/array/missing/extra/inherited case直接返回 invalid，getter不得执行。
2. `kind === "operation"`。
3. `id` 是 UTF-8 1～256 bytes safe ASCII，regex exact `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；不 trim/coerce，slash/backslash/space/control/Unicode拒绝。
4. `revision` 是 primitive integer `1..2147483647` 且拒绝 `-0`、float、string、bigint、NaN、Infinity。
5. valid 时新建并 freeze ref，再新建并 freeze outer verdict；invalid verdict也为fresh frozen exact one-key object。输入事后 mutation不能改变结果。
6. 本 validator不比较 owner、查询 repository或创建 error。tuple等值/排序由 consumer使用 `kind,id,revision`，string逐 code unit，revision numeric；不得 delimiter join或 `localeCompare`。

## 5. Contract

### CTR-ITEM-04-002

- **Surface：** internal `validateOperationRef` 与 `OperationRefValidationResult`；不从 `@prologue/sdk` 或 session public subpath export。
- **输入 / 输出：** `unknown` → valid 时 copied/deep-frozen exact operation ref，invalid 时只有 frozen `{status:"invalid"}`；non-throwing、无 I/O。
- **稳定错误：** 本纯 validator 不创建 public error；任意非法值、descriptor 或 trap 一律返回 exact invalid verdict，由 consumer 映射自己的稳定错误。
- **Mock / 消费方：** fixture/test 是 oracle；ITEM-02 Runtime gate 与 ITEM-04 Operation command/query 必须消费这一唯一 verdict，不得复制 grammar。
- **版本：** grammar、verdict shape 或 source path 变化需 Contract review；generic `ExactRef` 结构仍由 ITEM-02 唯一拥有。

## 6. 行为与边界

- 对任意 invalid/ref trap，validator finite settle且无 throw、getter执行、partial ref、Host/storage/clock call。
- Runtime gate只能消费 verdict，不能重新检查另一套 grammar；invalid时 active set不变。
- `ACT-ITEM-04-003` 的 Operation create/query、snapshot和retry也必须导入同一 validator；不得为 repository复制 validator。

唯一允许修改：

```text
packages/sdk/src/session/domain/operation-ref.ts
packages/sdk/test/fixtures/item-04/operation-ref-v1.json
packages/sdk/test/item-04/operation-ref.test.ts
```

禁止修改 `host/contract.ts`、Runtime lifecycle、Operation state files、package/API report、docs、其他 fixture、额外结果目录或任何产品代码。

## 7. 验收

至少覆盖：valid 1/256-byte ID与revision 1/max；wrong kind；0/-0/max+1/float/string/bigint revision；empty/257-byte/slash/backslash/space/control/Unicode ID；missing/extra/symbol/accessor/inherited/class/array/Proxy；caller mutation；同ID不同revision保持不同 tuple；code-unit order literal oracle。

Definition of Done：

- [ ] exact 3-file patch；唯一两个 source exports；无第二 `ExactRef` declaration/error owner。
- [ ] valid/invalid output fresh frozen且无 alias；所有 adversarial descriptor case finite、non-throwing、getter count 0。
- [ ] focused Vitest、strict TypeScript与 scoped whitespace exit 0。

必跑命令：

```text
VAL-ITEM-04-011: corepack pnpm exec vitest run packages/sdk/test/item-04/operation-ref.test.ts
corepack pnpm exec tsc --noEmit --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --types node,vitest/globals packages/sdk/src/session/domain/operation-ref.ts packages/sdk/test/item-04/operation-ref.test.ts
git diff --check -- packages/sdk/src/session/domain/operation-ref.ts packages/sdk/test/fixtures/item-04/operation-ref-v1.json packages/sdk/test/item-04/operation-ref.test.ts
```

## 8. 失败与恢复

- generic ExactRef source/signature漂移、需要 owner/existence/Clock/error/public export、或三文件外改动时，零产品写入并进入 Contract review。
- pure validation没有 partial commit；测试失败修 source/oracle construction，不放宽 grammar、不删除 negative case。
- 本任务未验收时，两个后继不得各自实现临时 validator。

## 9. 开工顺序

1. 核对 `host/contract.ts` accepted `ExactRef<K>`；物化 hand-authored fixture。
2. 实现 closed descriptor reader、exact values与fresh frozen verdict。
3. 完成所有 descriptor/value/alias/sort案例并运行三条命令。
4. 交付只报告三文件、命令结果和未决 Contract冲突；不生成额外结果目录。
