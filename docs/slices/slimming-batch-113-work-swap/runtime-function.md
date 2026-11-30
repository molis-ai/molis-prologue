# Runtime / 函数解锁（113-7 `PL-04`、`PL-05`（余项，部分）、`PL-06`（部分）、`PL-07`、`PL-08`、`PS-04`（部分））

## A. 必须改

- **App 用 `runtime.idempotent` 包一条命令、并用抛错表示结果未知的，必须改抛 `outcomeUnknown(message)`（根入口导出，见 [errors-exports](./errors-exports.md)），否则键会被放开、同键再来会重跑。**
- `createRuntime` 删除入参 `disable`。传了会被类型挡住；这个开关原本只会在点到硬边界时报错，别的名字什么也不做。
- 删除错误码 `RUNTIME_HARD_BOUNDARY_LOCKED`（只有 `disable` 抛它）。
- `SLOT_NAMES` / `SlotName` 去掉 `"host"`；`runtime.assembly.slots` 不再有 `host` 这一行，读 `assembly.slots.host` 的代码要删掉。Host 仍只经 `createRuntime({ host })` 传入。删除导出 `ASSEMBLED_ONLY_SLOTS`、类型 `AssembledOnlySlot`。
- `HARD_BOUNDARIES` 去掉 `"system-tool-atoms"`（剩 `effect-chain`、`pending-approval`、`host-enforcement`、`single-writer`），`HardBoundary` 随之收窄。
- 删除 `runtime.inspectFunction`、`FunctionEngine.inspect`、类型 `FunctionPhase`。`FunctionAttempt` 去掉 `phase`、`deadlineAtMs`，`receipt` 变为必有（只记成功的结果）。查「这把键有没有结果」改用 `runtime.replayFunction(key)`（没有就报 `FUNCTION_RUN_NOT_REPLAYABLE`）。
- `FunctionRunInput.idempotencyKey` 与 `FunctionReceipt.idempotencyKey` 变为可选（`readonly idempotencyKey?: string`）。读回执里的键要处理 `undefined`（不带键跑的那次没有）。
- `createFunctionEngine` 删除依赖 `now`（只有直接用这个底层构造的代码受影响）。
- `runtime.idempotent` 不再接受命令名 `agent-start`（SDK 自己的 Agent 开跑账，单一写主人），报 `RUNTIME_OPTIONS_INVALID`。Work 若用这个命令名包自己的命令，要换个名字。`inspectIdempotent` 照旧能读；`releaseIdempotent` 只能放开卡住的 `agent-start` 键（见 B4）。

## B. 行为变了

1. **`runtime.idempotent` 回调抛错时自动放开键**，原错照样交回，下一次（含重开后）照常执行。原来一次失败就把键永久锁在 `pending`，此后同键一律 `STORAGE_RECONCILE_REQUIRED`。回调里真正改外界的动作各走副作用链与它自己的对账。结果没存上（回调成功但完成记录提交失败）或进程崩在回调中途，仍是 `pending` / `STORAGE_RECONCILE_REQUIRED`、不自动重放，出口见 C。`agent-start` 那一笔（开跑解析）卡在 `pending` 时（结果没存上、崩在中途），同键再开跑和 `findAgentStart` 都报 `STORAGE_RECONCILE_REQUIRED`，出口同样是 `releaseIdempotent`（见 B4）。**例外**：回调抛 `outcomeUnknown(...)`，或 SDK 自己的「需对账」码（以 `_RECONCILE_REQUIRED` 结尾）从回调里冒出来时不放开，键留在 `pending`——那是结果真的未知。自动放开只对 `runtime.idempotent` 的回调；`agent-start` 那一笔的回调不会抛错。
2. **函数执行不再强制幂等键**：不带键就是一次普通调用，每次都真跑、不进缓存。带键时只缓存成功结果：同键同内容回原回执、不打模型（跨重启），同键不同内容仍 `FUNCTION_IDEMPOTENCY_CONFLICT`。失败（超时、模型报错、不是 JSON、输出校验不过）什么也不留，同一个键直接重试。原来派出后失败的键永远停在 `dispatched`，再跑报 `FUNCTION_RUN_FAILED`（「Reconcile it before running it again」），没有任何出口。
3. **同一 `id` 同一 `version` 的函数约定再登记就地覆盖**（热重载）：引用不变，`label` 换新；带了校验器就换上，没带就留着原来的。原来报 `FUNCTION_CONTRACT_CONFLICT`。改形状仍应发新版本；结果回放照旧按版本号核对。带着校验器登记时，校验器不全（缺 `validateInput` 或 `validateOutput`）当场报 `RUNTIME_OPTIONS_INVALID`。
   - 缓存的结果回放时，挂着校验器就要过**现在这份**输出校验：`replayFunction(key)` 过不了报 `FUNCTION_OUTPUT_INVALID`；没挂校验器就原样交回（产出时已经验过），不新增拒绝。同键同内容再 `runFunction` 时过不了就丢掉这条缓存、真跑一次。
   - 约定换了版本：同键同内容用新版本 `runFunction` 时丢掉旧版本的缓存、真跑一次（原来每次都报 `FUNCTION_CONTRACT_CONFLICT`，这把键就废了）。同键不同内容仍 `FUNCTION_IDEMPOTENCY_CONFLICT`。
4. **`runtime.releaseIdempotent` 拒绝放开本 Runtime 里正在跑的键**（`RUNTIME_IDEMPOTENCY_CONFLICT`），从占位提交发出前就算在跑。别的进程或别的 Runtime 里还在不在跑，SDK 看不见，由 App 判断后再放。命令名 `agent-start`：卡在 `pending` 或读不出的键可以放（放开后同键可以重新开跑），已完成的解析不能放（`RUNTIME_OPTIONS_INVALID`）。
5. **`slots: { host: … }` 现在报「not a known slot」**（`RUNTIME_OPTIONS_INVALID`，在握手之后、交出 Runtime 之前，与其他不认识的槽名一样）。原来在握手之前报「filled in by assembly」。类型上本来就没有这个位子。
6. 登记表清除后留下的墓碑：不点名版本的写照旧 `STORAGE_CONFLICT`（迟到的写不会把删掉的东西写回来），错误文案改为提示点名版本。Work 若通过公开面直接用 Registry（一般不会）才受影响，见 C。
7. `runtime.assembly.fingerprint` 的取值变了（少了 `host` 一行），同样的装配算出的指纹与之前不同。
8. 读不出的一条函数结果缓存在建 Runtime 时单独跳过（那把键下次真跑），不再让建 Runtime 失败；每跳过一条记一笔审计诊断 `stored-row-skipped`（不带键）。回放要用的字段（约定引用、可还原的输入指纹）坏了也算读不出。

## C. 新增

- `runtime.releaseIdempotent({ command, key }): Promise<void>`：放开一把幂等键，之后同一键照常执行。用于 `pending`（崩在回调中途、结果没存上、回调报了需对账）和读不出的坏条目；放开已完成的键等于让下一次重新执行。键不在也算成功（幂等）；本 Runtime 里还在跑的键拒绝；`agent-start` 只放卡住的（见 B4）。
- `AuditKind` 新增 `"stored-row-skipped"`：启动时读回的一条缓存记录读不出、已跳过。按 `AuditKind` 穷举的代码要加这一支。
- `FunctionContractInput.validators?: FunctionValidators`：`runtime.functions.register({ id, version, label, validators })` 一步登记加挂上，拿回的引用直接能跑。
- Registry `put` 在点名墓碑那一版时（`expectedAt` = `identity()` 读到的 `at`）按原身份重建已清除的行。只许新建（`expectedAt: 0`）的写仍被墓碑挡住，所以记忆「删除后原键不能复活」不变。

## D. 注意事项

- 没做：Registry 键的双射编码（`acme` 与 `acme.sub` 前缀歧义）。改键编码等于换存储格式，牵动记忆一侧十余个测试的固定键与旧格式夹具，且与并行的记忆切片冲突；`scanValidated` 遇到真歧义仍报 `STORAGE_RECONCILE_REQUIRED`（原样）。见未做清单。
- 没做：去掉 Registry 单行读的第三次读（读正文后再读一次索引）。没有一致快照的 Host（内存 Host、Tauri Host）上，它是「正文和版本号来自同一版」的唯一证明；去掉会让调用方拿旧正文配新版本号去 CAS。要省，得让 Tauri Host 提供一致快照（`observations`），不在本刀范围。
- 没做：`assertAssembled` 与 `assertSlotReady` 合并（调用点在 `composition/core/agent-run-admission.ts`，归 R4-10）。
- 函数结果缓存只记成功：一次超时后同键重试会再打一次模型（再花一次钱）。要限制花费，用预算与 App 自己的重试策略。
