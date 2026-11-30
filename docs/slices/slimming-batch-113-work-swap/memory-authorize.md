# 记忆权限口 8 → 1 与读路径瘦身（113-7 `OM-M03` 授权部分 / `OM-M01` / `OM-M05`）

## A. 必须改

- 删除导出：`MemoryRecallAuthorizationRequest`、`MemoryRecallGrant`、`MemoryManagementAuthorizationRequest`、`MemoryManagementGrant`、`MemoryAdoptionAuthorizationRequest`、`MemoryPurgeInspection`、`MemoryPurgeInspectionAuthorizationRequest`。
- `MemoryAuthority` 的 8 个回调合成一个 `authorize(request) → Promise<{ allowed, revoked? }>`（仍可带 `defaultContext`）：
  - `authorize(requests[]) → boolean` 改为每次操作一个封闭请求 `{ appId, action, operation, origin, context, scopes, refs?, purgeSelection? }`，用 `scopes` / `refs` 代替原来的 `target` / `before`；请求里没有正文、分类、证据、来源和 `readMode`。
  - `authorizeRecall`、`authorizeManagement`、`authorizeAdoption`、`authorizePurgeInspection` 删除，并进同一个 `authorize`，按 `operation` 区分（`read` / `manage-read` / `delete` 等）；Session 删除带 `purgeSelection`，预览时 `scopes: []`。
  - `assertCurrent`、`assertPurgeInspectionCurrent` 删除，改为在决定里返回 `revoked: AbortSignal`：撤权时中止它，SDK 在返回结果和每次提交前同步检查，之后零写入。
  - `authorizeEach`、`readInput` 删除。
- `MemoryAuthorizationRequest` 形状改变（见上），`origin` 取值 `"model" | "app" | "policy"`。
- `MemoryPage.scanned` 收窄为 `number`，`MemoryPage.stopped` 去掉 `"unknown"`，`MemoryPage.cost` 改为 `Readonly<MemoryScanCost>`；`RecallResult.stopped` 去掉 `"unknown"`。

## B. 行为变了

1. **每次操作只问 App 一次。** `get` / `getMany` / `history`、写入、删除、引用召回与 Run 携带记忆的复核会点名 `refs`；`list` / `listScopes` / 候选 `list` / `page` / `recall` / 删除预览在读存储前按范围问，不点名 `refs`。App 不再能按分类、namespace 或来源逐条拒绝，逐条判定归 SDK 策略矩阵；App 仍可在点名 `refs` 的操作里拒某个 ref。
2. **范围读被 App 拒时抛 `MEMORY_SCOPE_DENIED`。** `list` / `listScopes` / 候选 `list` 以前在全部条目被拒时返回 `[]`。
3. **模型来源只能读和提议。** `origin: "model"` 的批准、正式写入与删除由 SDK 在问 App 之前拒绝（底线 #5），App 收不到这类问题。
4. **没传 `memoryAuthority` 时记忆仍然不可用**（`RUNTIME_MODULE_UNAVAILABLE`，零调用），与以前相同；`manual` 预设不变（只读 explicit）。App 自带 authority 但不给分类时行为照旧。
5. **物理成本照实报告。** 召回与 `page` 的扫描成本不再脱敏成 `unknown`；`page.scanned` 可能含 Host 层扫到的本 App 其他 owner 的记录槽，返回的条目仍只来自所查范围。只有中断的 I/O 仍报 `unknown`。
6. **删除预览与恢复检视问的是 `operation: "delete"`**（删除准备），不是 `manage-read`；恢复句柄打开时问一次固定 scopes 的 `manage-read`（没有 scopes 不问）。
7. **已完成的 Session 删除用另一个子 `operationId` 重试**，答 `already-absent`（App 看不到子 `operationId`）。
8. **读一次。** 返回前不再重读盘去发现别的进程刚做的修改，以读出那一刻为准；同进程的并发修改仍由内存规范缓存拦下（`STORAGE_CONFLICT` / `MEMORY_NOT_ACCEPTED`）。
9. **坏行单条跳过。** 整范围读取（list、page、recall 扫描、hydrate、候选 hydrate）遇到读不了或形状坏的单行跳过、不改写，也不用该行的旧缓存正文顶替；点名读取同一行仍报错。不再逐行重算业务 key 摘要、候选创建 ID，也不再逐行校验 meta / lastOperation / 创建意图；修订历史在 `history` / `restore` 时才校验。历史上 `sessionRef` 不规范的行按 Session id 匹配。
10. **App 的决定可以带只收窄的读限制 `restrictions`。** 用户在 App 里随时改的记忆偏好（某类「只在点名时读」或「不读」、某来源不读）由 App 在当次 `authorize` 的回答里带上，SDK 逐条施加在自己的策略矩阵之上，只作用于这一次读操作。范围读跳过被限制的条目，点名读被限制的条目报 `MEMORY_SCOPE_DENIED`；正在跑的 Run 里被新限制挡住的记忆在下一次派发前从上下文退下（`memory-recalled` 记 `unavailable`），Run 不失败。写、删除与范围清除不受限制影响（包括它们为自己做的读）。不带 `restrictions` 时行为与以前相同。

## C. 新增

- `createLocalMemoryAuthority(defaultContext?)`：可选的单用户本机授权。显式传 `memoryAuthority: createLocalMemoryAuthority()` 才生效；不给 `config.memory.taxonomy` 时只在这时套用 `DEFAULT_MEMORY_TAXONOMY`（默认配方读 explicit + task），调用上下文默认 `{ consumer: LOCAL_MEMORY_CONSUMER, currentScene: 分类默认场景, purpose: "management" }`。
- `LOCAL_MEMORY_CONSUMER`、`DEFAULT_MEMORY_TAXONOMY`。
- 类型 `MemoryAuthorizationDecision`、`MemoryAuthorizationScope`、`MemoryRequestOrigin`。
- `MemoryAuthorizationDecision.restrictions?: readonly MemoryReadRestriction[]` 与类型 `MemoryReadRestriction`：

  ```ts
  interface MemoryReadRestriction extends MemoryClassFilter { // scenes? / kinds? / lifecycles? / extra?
    readonly sources?: readonly string[]; // MemoryMeta.source
    readonly read: "none" | "explicit";   // 不读 / 只在点名时读
  }
  ```

  只收窄：取「不带限制」与 SDK 自己策略矩阵两者更严的一边，给不出矩阵没给的读法；未知键丢掉（只会圈住更多条目）；形状坏（含空洞、非对象元素）按拒绝处理（这次读操作 `MEMORY_SCOPE_DENIED`）。只作用于面向调用方的读：只认 `read` / `manage-read` 操作回答里的限制，且只管该操作自己的请求；写、批准、删除的回答里带了也忽略，写 / 删除 / 范围清除为自己做的读（修改前读、重放查找、`previewScope` / `removeScope`、批量 `preview`）不收窄。模型来源的批准、正式写入、删除与管理读仍在问 App 之前被拒（底线 #5），与限制无关。

## D. 注意事项

- `revoked` 只认 `AbortSignal`；返回别的值会被忽略。
- Work 的统一权限服务挂在 `authorize` 后面时，按 `(scopes, operation, origin, purgeSelection)` 映射能力；SDK 不依赖 Work 的名字。
- **范围读被拒现在抛 `MEMORY_SCOPE_DENIED`**（见 B2）。调用方必须把它当作「没能读」，绝不能当作「没有记忆」：捕获后不要按空列表继续、不要据此新建一条「补上」的记忆，也不要告诉用户「没有相关偏好」。
- 用户的记忆偏好（某类只在点名时读 / 不读、某插件能读哪几类）放进当次回答的 `restrictions`，按 `request.context`（`consumer`、`facts.plugins` 等）与 `operation` 挑出该给的那几条；类别用 Work 在 `config.memory.taxonomy` 里登记的 id。通常只在 task 读（`origin: "model"`、`operation: "read"`）的回答里带；管理读（`manage-read`，记忆管理界面）要不要带由 Work 决定，带了的话用户在管理界面里也看不到这些条目（暂停、编辑、删除、清空范围仍不受影响）。
