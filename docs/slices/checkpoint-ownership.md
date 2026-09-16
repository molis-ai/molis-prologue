# 重启后检查点仍属于原目录

状态：2026-09-11 本合同的 Host 目录归属与默认持久化前置已验收并集成，原仓 SDK 已重建。Flyleaf 回退界面、批准绑定和重启执行恢复仍未完成；检查点需求项保持待重新验收，不推进新场景。

## 目标与证据

恢复用户重新打开并授权同一真实目录后找回自己的检查点，同时拒绝其他目录使用旧检查点。依据 [检查点需求](../product/requirements/modules/workspace/checkpoint.md)、[Host Contract](../../packages/sdk/src/host/README.md) 和 [Workspace Contract](../../packages/sdk/src/workspace/README.md)。这是 Flyleaf 命令/控制/压缩/检查点/恢复父项的一段 SDK 前置，不代表 Flyleaf 恢复界面完成。

公开 SDK 真实磁盘复现：先授权 A 并 applyPatch，shutdown 后共享原存储重建 Runtime，先授权 B。A 再授权后列不到自己的检查点；B 可列出、预览并 rewind A 的旧检查点，实际把 B untouched 写成 A before。测试 /private/tmp/flyleaf-run-commands-m9vdrcnt/acceptance/checkpoint-root-preflight.test.ts 的两个约束均失败。Native 真实程序已证明持久检查点随随机授权 id 丢失；实际 Tauri init 另使用 Mutation::new，未接持久检查点目录。

根因：授权引用只活在当前 Host，检查点跨 Host 生命周期持久；把前者当持久目录归属，既导致丢失，也导致 Node 编号重用后跨目录恢复。

## 保留与改变

保留公开 JavaScript Host/Runtime/Mutator 的调用形状、审批/Effect/Receipt、Session/Run 字段、按早到晚的列表顺序、预览基线和路径解析硬边界。检查点仍只保存实际跟踪文件的原文。

改变 Host 内部归属：当前授权引用与持久目录身份分开。每次检查点创建、列表、预览和确认都先由当前有效授权解析真实根；持久身份在 Host 内从规范路径和文件系统目录身份（设备与 inode）取得。比较时用同一身份，实际读写始终使用当前授权。Node 授权引用使用不可跨重启重用的新随机 id，旧引用不能因新授权顺序碰巧生效。

持久目录身份只留 Host 私有索引，不进 JS 公共回执、日志、模型、事件或错误。当前目标是 macOS/Unix 上同一目录在原位置重新授权；移动目录、同一路径换成另一目录和复制目录不猜测继承。新身份缺失/不匹配的旧索引不可用，列表排除、按 id 请求返回 CHECKPOINT_NOT_FOUND；不根据原短期 id 自动迁移。记录文件不删除。

Native 默认装配使用当前 App 的私有数据目录下 store/checkpoints；解析不到 App 数据目录则 STORAGE_UNAVAILABLE，不落公共临时目录。现有无持久目录的 Native Mutation 仍能用于明确的内存 Host 组合，不宣称其支持重启恢复。

## 主人、调用链和四层

调用：App → 公开 Runtime/Mutator → 既有 Host 窄口 → 当前授权解析 → Host 私有检查点索引 → 真实文件。Node 和 Tauri 执行同一归属语义。目录权限归 Host；workspace 只拿原检查点引用，不新增身份映射或恢复账。

- 硬边界：当前授权必须有效；持久身份不是权限；其他目录、替换目录和旧授权不能访问检查点；错误不暴露真实根；回退不重放命令。
- 可替换：原有 host 槽。没有持久存储的替身保持会话内语义，不冒充桌面恢复。
- App 配置：Node 沿用 storageRoot，Tauri 沿用 App 私有数据目录；不加新阈值、registry 或全局设置。
- 用户可调：是否重新授权目录和是否确认回退，继续由消费 App 的 UI 决定。

## 范围与文件

单 Grok CLI / grok-4.6 / xhigh writer，只在独立候选副本修改以下生产路径：

- packages/sdk/src/host/plugin/node-workspace.ts：仅授权 id 不重用；不重构读取/搜索。
- packages/sdk/src/host/plugin/node-mutation.ts：私有持久身份、创建/加载/匹配和当前根回退。
- crates/prologue-host-tauri/src/mutation.rs：同一私有身份及检查点方法的真实根入参。可将 Native 内部公开方法的短期 root_id 参数换成受信任的根 Path；不能改 JavaScript IPC 协议或让 IPC 调用者提供私有身份。
- crates/prologue-host-tauri/src/lib.rs：各检查点调用先按当前 ref 解析根，接通 App 私有持久目录。

测试允许 packages/sdk/test/checkpoint-durable.live.test.ts、packages/sdk/test/checkpoint-root-ownership.live.test.ts、crates/prologue-host-tauri/tests/mutation.rs、crates/prologue-host-tauri/tests/checkpoint_ownership.rs。其他路径须先回报具体理由，主会话先改合同。共享需求、Contract、队列由主会话维护。

不实现回退正文资源、新的 prepare/approve API、Session 消息回退、Pending/未知 Effect 恢复、压缩或 Flyleaf UI。保留现有 Session 列表筛选；完整受控预览的 Session 绑定在下一份合同核对。不新增通用迁移、同步或文件身份服务，不改命令执行代码。

## 行为和验收

1. 原目录重启后以不同授权顺序重新授权，列表保留原 checkpointId/Session/Run；预览和回退实际恢复原正文。
2. 新进程先授权另一目录，列表为空，旧 id 预览和确认 CHECKPOINT_NOT_FOUND，两个目录磁盘均不受影响。
3. 旧授权 ref 在新 Host 中不可用，已重新授权的原目录以新 ref 可用；同路径替换为另一目录不能继承原检查点。
4. 缺持久目录身份的旧记录不猜测迁移，不能匹配新的授权；坏记录不拖垮其他有效检查点。测试基于实际存储输入和业务访问结果，不断言实现私有字段或随机 id 格式。
5. Session/Run 归属和顺序不变，原正常写、空文件、新建回退与过期预览拒绝不退化。确认仍走既有审批，拒绝零写入。
6. Node 与 Native 均用真实磁盘，Native 包含实际 authorize/丢弃授权表/重新 authorize。构建完整 Tauri Host，后续 Flyleaf 桌面回退/重启必须用最终装配验收，本前置不替代它。

主会话独立复现、验收、审查 diff 后才集成。验证：SDK tsc 与相关 vitest；cargo test --offline --manifest-path crates/Cargo.toml -p prologue-host-tauri --test mutation --test checkpoint_ownership；cargo check --offline --manifest-path crates/Cargo.toml -p prologue-host-tauri。构建和测试的可用目标目录沿用当前隔离环境。拒绝、身份不匹配、缺根和重启本身均零目标写入、零模型请求和零命令。

2026-09-11 本次检查点修复源码、合同和测试向已配置 Grok 服务外发已获用户明确授权。主会话另通过公开 Node Host 复现：旧授权在新 Host 上可列出 B 的文件；同路径被另一目录替换后，原检查点仍可覆盖新目录。独立验收现有四个约束均在未修复 SDK 上失败，目标目录均为已清理的合成临时目录。

## 本合同验收（2026-09-11）

| 约束 | 结果 |
|---|---|
| 原目录重启、改变授权顺序仍找回并恢复 | 通过。独立公开 SDK/真实 Node 磁盘与 Native 授权/真实磁盘均恢复原正文，Session/Run 元数据仍在。 |
| 另一目录及失效授权不得访问 | 通过。独立公开 SDK 和 Tauri 命令层的列表、预览、确认拒绝；两边磁盘无错误写入。 |
| 同路径替换目录不得继承检查点 | 通过。保留原目录后重新创建同名目录，旧检查点不可用；原文件和替换目录都保留预期内容。 |
| 旧记录及损坏记录不误用、不删除、不影响有效记录 | 通过。独立验收先复现损坏 baseline 被解释成删除，修复后整条坏记录被拒，其他检查点仍能恢复；Native 同样验证整条拒绝。 |
| 原正常修改、空/新建文件、Session 筛选和顺序、过期预览拒绝 | 通过。SDK checkpoint-durable/ownership/session-rewind 24 项、workspace-root/grant-adopt/mutate 28 项；Native mutation/ownership 21 项通过。 |
| 默认 Tauri 装配真正持久化 | 通过。独立无可见窗口的 Tauri 插件 IPC 程序使用 init()，写入唯一测试 App 私有 store/checkpoints，重建相同 App 后重新授权并实际恢复文件。此证据不替代后续 Flyleaf 可见窗口验收。 |

独立公开 SDK 五个场景均通过，前四个已在旧版本失败，损坏记录场景已在修正前失败。程序：/private/tmp/flyleaf-run-commands-m9vdrcnt/acceptance/checkpoint-root-preflight.test.ts；原生 IPC：同目录 checkpoint-native-ipc。仅合成测试目录，已清理，无模型请求和用户项目写入。

SDK build、完整 Native cargo check 通过；原仓 SDK 重建通过。全量测试类型检查仍有 13 处既有诊断，原仓与候选逐项一致，未涉及本次改动；不标成全量通过。单次合并审查已处理 P1 损坏记录误删和测试语法问题，最终仅约定的 7 个生产/测试文件变化并合回原仓，既有脏文件未覆盖，未进行 Git 提交或发布。

下一段仍需修复完整正文审查、预览/根/Session 与批准绑定，以及未完成执行的持久恢复。现役 rewind 仅以 checkpointId 作为 Effect 身份：同 Runtime 先对错误根请求回退再对正确根请求，会命中已占用派出槽；旧批准还能覆盖新的预览。这些公开消费缺口已登记在 Flyleaf 恢复前置合同，未夹入本次 Host 修复。
