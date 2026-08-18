# WO-ITEM-03-012-K networkRequestDigest 公式半边

> 本页是 ACT-ITEM-03-012 的 **012-K** 唯一开工入口。实现者只读本页、CTR-ITEM-03-038、已验收 012-C/D/E/F、010-C、012.md §4.3 已写死 tag。这是一份可独立观察的组合切片：闭集 prepare 身份 + 已冻 route/header/profile/timeout → `networkRequestDigest`。**不得把 012 整页标 ready。** 不得调 Host，不得发网，不得消费 token，不得发明第二套 digest tag，不得把 origin / path 放进 JS，不得占用 `012-G`。不得再拆 008 航海词孪生。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-K` / `CTR-ITEM-03-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `computeNetworkRequestDigestV1`。**不覆盖** Host execute、token consume、guardDigest、dispatchFingerprint、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-C`～`F` / `WO-ITEM-03-010-C` / `WO-ITEM-03-012-J` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-012-L`](./WO-ITEM-03-012-L.md) 已冻 `ready/ready`。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 012.md §4.3 tag + 19/06 `FRAME` 字节姿势 + 010-C 三界；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012.md §4.3 tag + 012-C/D/E/F + 010-C | **closed** |
| `02` Host execute / token consume / ledger / HTTP / 012-G | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-012-06` 的 **networkRequestDigest 公式半边**。Host 原子比较 / single-use consume 仍开。execute 仍不可达。

## 1. 功能与目标

012.md §4.3 已写死：

```text
networkRequestDigest = SHA256(
  UTF8("prologue-model-network-request-v1\0")
  || FRAME(runtimeInstanceRef) || FRAME(operationRef) || FRAME(attemptRef)
  || FRAME(resolutionUseReceiptDigest)
  || FRAME(adapterRef) || FRAME(routeProfileRef) || FRAME(routeKey)
  || FRAME("POST") || FRAME(canonicalPublicHeaders)
  || FRAME(requestBodyDigest)
  || FRAME(connectTimeoutMs) || FRAME(idleTimeoutMs) || FRAME(totalTimeoutMs)
)
```

`FRAME(bytes)` 与已验收 19/06 相同：4-byte unsigned big-endian length + exact bytes。本刀不发明 tag。

根闭集 14 键：

`schemaVersion, runtimeInstanceRef, operationRef, attemptRef, resolutionUseReceiptDigest, adapterRef, routeProfileRef, routeKey, headerName, headerValue, requestBodyDigest, connectTimeoutMs, idleTimeoutMs, totalTimeoutMs`

- `schemaVersion=1`
- 四个 ExactRef：`runtime-instance` / `operation` / `attempt` / `provider-adapter`；id UTF-8 1..256，`revision` 整数 `1..2147483647` 且非 `-0`
- `routeProfileRef` 必须是 012-F 已冻三元组：`kind="model-network-route-profile"`，`id="mnrp:"+routeKey`，`revision=1`
- `routeKey` 闭集：`openai.chat-completions.v1|anthropic.messages.v1`
- `headerName="content-type"` 且 `headerValue="application/json"`（012-E）
- digest 键：`sha256:`+64 小写 hex
- 三 timeout 走已验收 `classifyModelCallTimeoutsV1`；失败则本刀 `MODEL_INPUT_INVALID` 且 SHA=0
- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date`：`MODEL_INPUT_INVALID`，SHA=0
- 合法：一次交出 `{schemaVersion:1,networkRequestDigest}`
- 编码：
  - 字符串（`routeKey`、`"POST"`、digest 字面）：`FRAME(UTF8(s))`
  - ExactRef / headers：`FRAME(encodeCanonicalJsonValueV1({schemaVersion:1,value,limits}).bytes)`
    - ref value 键序 `kind,id,revision`
    - headers value 恰好 `[{headerName,headerValue}]`，键序声明序
  - timeout：`FRAME(UTF8(base-10 无 + / 无前导 0))`
- limits 写死 `{maxDepth:4,maxNodes:16,maxObjectProperties:8,maxArrayItems:8,maxStringUtf8Bytes:256,maxCanonicalBytes:1024}`
- SHA 只调 kernel `sha256Digest`；输出带 `sha256:` 前缀
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`

### 1.1 非目标

Host execute / token consume / guardDigest / dispatchFingerprint / HTTP / ledger；改 012-H/I/J 产品；012 整页；008 航海词；占用 `012-G`。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。可调用 010-C，不得改它。无 Host。

## 3. 架构位置与调用链

```text
computeNetworkRequestDigestV1(闭集 14 键)
→ 010-C 三 timeout
→ 012-F profileRef 对
→ FRAME 链
→ sha256Digest
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-J.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-K.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/network-request-digest.ts
packages/sdk/test/fixtures/item-03/model-network-request-digest.v1.json
packages/sdk/test/item-03/model-network-request-digest.test.ts
```

禁止改 `network-host.ts` / `network-host-inspect.ts` / `network-host-cancel.ts` / 012-A～F / Host / ACL。fixture `FX-ITEM-03-030`。禁止占用 `FX-ITEM-03-022`。

## 5. Contract

### CTR-ITEM-03-038

**Surface：** `packages/sdk/src/model/domain/network-request-digest.ts#computeNetworkRequestDigestV1`。无 public export。

**输入 / 输出：** 14 键闭集 → `{schemaVersion:1,networkRequestDigest}` 或 `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-03-030`。010-C 回归。不要冻 012 整页。

**版本：** `1`。改 tag / FRAME 序 / Host consume / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 tag。Provider effect=0。

## 7. 验收

`model-network-request-digest.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-030",contractVersion:1,cases:[...]}`。至少：合法 openai；extra-key；`origin` 非法。组合：010-C 失败 SHA=0；012-F `profileRef` 不匹配非法。012-J / 012-I / 012-H 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-request-digest.test.ts packages/sdk/test/item-03/model-call-timeouts.test.ts packages/sdk/test/item-03/model-network-host-cancel.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要改 012-H/I/J / 发明第二 tag / 把 012 / 008 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。03-012 整页保持 blocked。
