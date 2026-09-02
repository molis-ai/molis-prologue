# ITEM04 ResultResource semantic core

## 背景与目标

实现 `WO-ITEM-04-007` 冻结的 ResultResource semantic core：有界内存 producer 把 bytes 写入不可见 stage，在一个 authoritative Store Port publish 后得到 immutable exact resource；消费者可按 exact ref/Session page获取metadata并做verified full/range read；regenerate以source CAS与distinct dispatched Attempt fence创建revision+1。

## 当前行为和问题证据

- WO007 已 `ready/ready`，前置 WO004 已 `done/accepted`。
- 六个实现路径当前全部不存在，没有旧candidate可修补。
- AtomicStore/SecureContent不能组合成chunk/index/manifest transaction；Application必须只依赖本WO的semantic `ResourceStorePort`。
- native encrypted adapter尚未实现，归ACT-011；本WO不能用fake声称encryption或process-crash durability。

## 范围与非目标

范围严格为WO exact6：Domain、Application、Store Port、prerequisite Ports、literal fixture、focused test。

非目标：Rust/Host adapter、IPC/SQL/filesystem、retention/purge/GC、Operation mutation、Event/Usage、Host opaque intake、public facade、consumer集成、package/API report、ITEM33/34。

## 用户或调用场景

1. create：closed metadata + required declared/max/digest + bounded async chunks → invisible stage → immutable published snapshot。
2. replay/recovery：same key/same fingerprint join或返回原snapshot；changed conflict；response loss先inspect，unknown reconcile。
3. query/read：exact get、Session-bound stable list、lazy full/range iterator；corrupt proof终止且不伪装complete。
4. regenerate：exact source current head → source-relative lineage去重/总量预检并读取additional truth → distinct dispatched Attempt fence → revision+1；CAS loser不rebase。已知65-ref总量只读source，missing additional在Attempt bind前关闭。
5. cancel/concurrency/security：pre-I/O abort、mid-stage orphan、publish race、one pending next、return cleanup、Proxy/alias/malformed Port fail closed。

## 方案与关键决策

- Domain只做closed validation、canonical proposal、snapshot projection，无I/O/Clock/owner。
- prerequisite Ports只返回readonly verified Session/Attempt fences，不泄露repository。
- Store Port在composition中绑定owner；`publish`是visibility/head/idempotency唯一linearization point。
- new stage把accepted `ClockReading`作为durable command fact的一部分保存；`inspectWrite(staging)`与`beginStage` receipt返回fresh validated `acceptedClock`。restart复用它构造同一manifest，Clock calls=0；只存不可逆digest或重新采样均禁止。
- Application按descriptor → guards → inspect → stage → stream → index → publish顺序执行；不使用第二ledger/cache/Map truth。
- error implementation只在resource-service.ts，结构符合ITEM04统一错误surface；raw dependency error不透传。
- fake只实现semantic contract和corruption/fault schedule；真实物理安全证据后置ACT-011。

## 输入、输出与依赖

输入：Runtime-bound owner、accepted Clock validator、ExactRef、closed commands、AsyncIterable/AbortSignal opaque capabilities、Session/Attempt prerequisite Ports、ResourceStorePort。

输出：fresh recursively frozen published manifest/snapshot/page、fresh byte copies、stable errors、consumer metadata/read capabilities。

## 文件或模块边界

允许写入恰好：

1. `packages/sdk/src/session/domain/result-resource.ts`
2. `packages/sdk/src/session/application/resource-service.ts`
3. `packages/sdk/src/session/ports/resource-store.ts`
4. `packages/sdk/src/session/ports/resource-prerequisites.ts`
5. `packages/sdk/test/fixtures/item-04/result-resource-v1.bundle.json`
6. `packages/sdk/test/item-04/result-resource.test.ts`

其他路径全部只读。实现完成前不修改WO/README/Plan/Contract/Behavior/Roadmap状态。

## 验收标准

- fixture loader从unknown closed解析，exact136 rows：28/24/24/24/20/16，全局sorted unique IDs。
- 每row含closed `given`，至少冻结accepted Clock、Session/Attempt binding、initial manifests/directory、inspect sequence、Store/read fault与race barrier；fake只能从`given`配置。`caseId`仅label，`expectedCode`/expected calls/state不得反向配置candidate或fake。
- expected digest/state/call/race由hand-authored literals和independent Node SHA/model生成，不从candidate生成。
- create/get/list/read/regenerate及每个stream、idempotency、CAS、cancel、recovery、corruption、Proxy/alias边界按WO逐项通过。
- Operation/Event/Usage/retention/Host/native/out-of-scope调用为0。
- exact6无额外文件、依赖、public export或native安全假声明。

## 验证命令或测试

执行WO §7.6全部八条direct argv：focused Vitest、Operation regression、Session regression、strict TypeScript、fixture counts、source ownership、constant/zero-call gate、scoped diff-check。

补充：`node scripts/check-docs.mjs`、architecture owner scan和untracked effective whitespace检查。

## 假设与开放问题

- semantic `publish`原子性由Port Contract与fake relation证明；真实SQLite/AEAD durability必须由ACT-011另行验收。
- production composition在ACT-011 accepted前不得发布可用ResultResource capability。
- 若实现必须改变Port、preimage、error、state、allowlist或owner，立即停止并先修订WO/Contract，不在代码中补猜。
