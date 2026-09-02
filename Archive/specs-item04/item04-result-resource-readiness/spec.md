# ITEM04 ResultResource readiness

## 背景与目标

`WO-ITEM-04-007` 仍把已完成的 WO-004、尚未实现的 native Host adapter，以及本 Work Order 自己能够定义的 Domain/Application/Port 设计混列为 28 个 blocker。目标是按当前 accepted source 重新裁决这些前置，形成一份可执行、单 owner、可直接验证的 ResultResource semantic-core Work Order。

## 当前行为和问题证据

- WO-004、WO-005、WO-006 已 `done/accepted`，但 WO-007 仍写 WO-004 `incomplete/blocked`。
- 当前 Host 没有 encrypted ResultResource adapter；但 ACT-011 明确拥有 Rust/native adapter，ACT-007 只应声明并消费 semantic `ResourceStorePort`，因此 native adapter 缺失不应反向阻塞 semantic core。
- Session 与 Operation 当前已有 accepted durable source；ACT-007 可通过本 WO 定义的窄、只读 prerequisite Ports 消费验证后的 binding/fence，不得 deep-import repository。
- 六个候选实现路径均不存在，能保持 exact create-only 范围。

## 范围与非目标

本任务只修订 ITEM04 自有设计文档与 WO007 readiness，不实现产品代码。冻结后续 execution 的 exact six-file allowlist、semantic Port、Domain/Application 行为、closed fixture 与 direct gates。

不实现或修改：Rust/Host adapter、IPC/SQL/filesystem、ACT-008 retention/purge/GC、ACT-011 native codec、ACT-016 opaque intake、public facade、其他 Item consumer、ITEM33/34。

## 用户或调用场景

- 有界 JS producer 把正文/二进制按 canonical chunks 写入 invisible stage，成功后一次 semantic publish，公开只得到 immutable exact ref 与 metadata。
- caller 按 exact ref 或 Session-bound list 获取 metadata，并用 full/range iterator 读取已验证 bytes。
- regenerate 从 exact source generation + distinct Attempt fence 产生 revision+1；旧 generation 永不覆盖。
- response loss、cancel、crash、CAS race 与 corrupt Port 都 fail closed，并由 retained command/stage inspection 恢复或进入 reconciliation。

## 方案与关键决策

1. ACT-007 是 semantic core owner：Domain、Application、semantic Store Port、prerequisite Ports、fixture/test。
2. ACT-011 后置实现同一 Store Port 的真实 encrypted native adapter；ACT-007 测试只证明 semantic state/error/recovery，不声称 encryption 或 process-crash durability。
3. Session/Attempt binding 通过 injected readonly Ports；这些 Port 是 consumer contract，不是 repository alias，也不要求在本 WO 接线到 production composition。
4. semantic `publish` 是一个 authoritative Port call；Application 不用多个 Atomic/SecureContent commit 模拟原子发布。
5. public surface 只含 create/regenerate/get/list/read；retention mutation、purge、GC、Host intake 与 public facade 后置。
6. staging inspection必须返回原始accepted `ClockReading`的fresh validated copy，而不是仅返回不可逆digest；restart因此可零采样重建byte-equivalent manifest。

## 输入、输出与依赖

- accepted inputs：ExactRef/OwnerScope/Clock contracts、Session/Operation/Attempt source、WO004 durable operation semantics。
- injected dependencies：Clock、Session binding Port、Attempt fence Port、ResourceStorePort。
- outputs：immutable published manifest/snapshot、stable page、verified read iterator、consumer metadata/read capabilities。

## 文件或模块边界

设计修订仅限 ITEM04 `README.md`、`plan.md`、`contract.md`、`behavior.md`、`work-orders/WO-ITEM-04-007.md`，以及必要的 roadmap 状态句。

后续 implementation exact six files：

1. `packages/sdk/src/session/domain/result-resource.ts`
2. `packages/sdk/src/session/application/resource-service.ts`
3. `packages/sdk/src/session/ports/resource-store.ts`
4. `packages/sdk/src/session/ports/resource-prerequisites.ts`
5. `packages/sdk/test/fixtures/item-04/result-resource-v1.bundle.json`
6. `packages/sdk/test/item-04/result-resource.test.ts`

## 验收标准

- WO007 页首为 `ready/ready`，无虚假 external blocker。
- WO、README、Plan、Contract、Behavior、Roadmap 对 owner、前置、exact6、native-adapter 后置关系一致。
- WO 保留完整 create/read/regenerate、stream、integrity、idempotency、cancel/crash/concurrency、安全与 exact136 oracle。
- direct argv 使用实际 predecessor test path，语法可执行。
- `node scripts/check-docs.mjs`、fenced TS/JSON/argv 检查与 scoped whitespace 全绿。

## 验证命令或测试

- `node scripts/check-docs.mjs`
- 对 WO fenced JSON argv 做 `JSON.parse`
- 对相关 Markdown 的 TypeScript fenced blocks 做语法转译检查
- `git diff --check -- <scoped docs>`
- 检查 exact6 全部 absent 且 path owner 无 collision

## 假设与开放问题

- ACT-007 的 semantic fake 不证明 encryption、native persistence 或真实 Host crash；这些证据留给 ACT-011。
- production composition 在 ACT-011 accepted 前应把 ResultResource capability 判为 unavailable，不得用 Memory fake 替代。
- 本 readiness 任务不启动 implementation；实现将在状态和文档门稳定后按正常顺序单独领取 WO007。
