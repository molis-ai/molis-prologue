# ITEM-13 Authorized Root、File、Command 与 Script Host Behavior

| Behavior ID | 场景 | 验收测试 |
|---|---|---|
| BEH-ITEM-13-001 | valid root/Policy/lease/Effect/fence/checkpoint/secret-scan decision读改测 | 每touch Host reassert；patch atomic；command receipt 固定 input/registry fingerprint 与 observed≥retained≥returned byte truth；refs opaque且关联完整 |
| BEH-ITEM-13-002 | absolute/`..`/NUL/device/outside symlink/hard-deny executable/free-form或产品 Command DTO/`-e` script | file/process/script dispatch=0；stable policy/validation error；invalid patch不创建Effect |
| BEH-ITEM-13-003 | queued mutation cancel、command/script timeout/cancel；captured stream 超 cap 或含 invalid UTF-8 | queued item移除write=0；process tree终止；truncate/lossy 与三层 byte count 精确；known no-effect→failed，unknown→reconcile |
| BEH-ITEM-13-004 | repeated patch/execution key + same input；same key changed input | terminal原receipt/fingerprint不变；异input conflict；write/process count不增 |
| BEH-ITEM-13-005 | replace/fence/process/receipt kill windows；journal locked/corrupt 或 TS/Rust terminal frame 不合法 | replace前旧file；replace后按journal+fingerprint对账；locked 可重试但不 dispatch，corrupt/protocol invalid fail closed并对账；unknown不重写/重跑；checkpoint 或 secret-scan decision failure write=0 |
| BEH-ITEM-13-006 | same canonical path mutations并发、different path并发 | same path FIFO且后项复验fingerprint；different可并行；不宣称cross-file atomic |
| BEH-ITEM-13-007 | path/env/argv/output含secret | event/error/audit只opaque ref/basename/class/size/resource；absolute path/env/raw sensitive argv泄漏0 |
| BEH-ITEM-13-008 | Policy后target rename/symlink swap | execution canonicalization/assert拒绝；old PolicyReceipt不可绕过；actual I/O count=0 |
| BEH-ITEM-13-009 | queue holder crash/lease expiry | unstarted可reclaim；started无receipt→reconcile；后续queue可进展且无duplicate write |
| BEH-ITEM-13-010 | Git/LSP adapter未装配 | `CAPABILITY_UNAVAILABLE`；不fallback command/full-disk scan；process/read count=0 |
| BEH-ITEM-13-011 | Opaque native file source stream | 128MiB file、512MiB/Host cap越界、grant revoke、identity replacement、device/sensitive source、cancel与每chunk/receipt crash | Host只把bounded chunks直送opaque staging sink；JS/IPC bytes/path=0；越界/漂移在publish前拒绝；cancel/partial/unknown有receipt且不自动重读；ITEM-13从不publish resource |
| BEH-ITEM-13-012 | Skill/Plugin Host-only secret injection | matching frozen requirement + current Host binding + current Effect/Policy/grant/lease/fence；以及 missing/stale/wrong owner/kind/name/revision、env/argv literal secret、credential-file cleanup/crash | valid 时只由 Host 向单个 child attempt 注入，receipt 仅 fingerprint/status；SDK/Skill/Plugin/Tool/model value/path=0。invalid 时 process=0 且 stable setup/policy error；optional missing 不继承环境/空串；dispatch 后 unknown 只对账不自动再注入 |

## ScriptTool behavior (T-16)

- Valid：source resource fingerprint/MIME/size验证→private temp file→allowlisted interpreter exact fingerprint→`tempFile + argv`；stdout/stderr resource-bound，temp path不公开。
- Invalid source、unsupported interpreter、`-e/-c`、stdin code、dynamic path、timeout/output overflow在dispatch前或受控execution内产生精确error；不得切到shell。
- Script默认Effect=`unknown`、network denied。任何declared output少一个matching checkpoint，整次script dispatch=0；执行后发现undeclared mutation时receipt failed/reconcile并触发security audit，不能把改动当成功。
- Temp cleanup失败仅记录Host-private diagnostic ref；不能在public error泄漏path，也不能把workspace file删除作为cleanup补偿。

## Checkpoint and non-rollbackable rules

Checkpoint create/ready/scope/fingerprint验证是file mutation dispatch前硬门；missing/stale/mismatch均无写。Atomic replace完成后checkpoint可用于后续rewind，但command/network/external process effects永不由checkpoint回滚。Command/script unknown属于不可回滚fact，由ITEM-10 reconcile。

Command inspect/replay 只读 journal terminal fact：同一 operation 若 input 或 registry fingerprint 不同必须 conflict；`running|interrupted|unknown` 不能推导成功，也不能触发第二个 process。任何 Host/TS decoder 对 byte count、truncate、UTF-8 loss、timestamp、exit-code/status 或 operation identity 校验失败都返回 `COMMAND_PROTOCOL_INVALID`，不得把 malformed frame 投影成普通 command failure。

Secret scan 是另一个独立硬门：ITEM-13 只消费 ITEM-24 owner 的 exact decision receipt，不自行实现或缓存扫描器。Receipt 必须绑定当前 proposal/content fingerprint、Runtime-derived owner 与 policy version；missing、blocked、expired、stale 或 fingerprint drift 均在 dispatch fence 前拒绝且 write count=0。Warning 是否可继续由 ITEM-24 policy 归一为明确 allow/block decision，Host 不解释自由文本。

Secret injection 与 file secret scan 是两个不同边界：前者只在受权 child process attempt 内把 Host-held credential 映射为 allowlisted env 或 Host-private credential file；后者判断待写 workspace 内容是否可提交。任一能力不得复用另一方 receipt、缓存 secret value、暴露真实 path 或绕过 Effect/Policy/lease/fence。测试必须使用 canary 并扫描 stdout/stderr/event/error/audit/resource/Mock state 均无值或 path。

任何实现引入public filesystem/process API、builtin adapter、shell/eval、把checkpoint改为可选、JS path authority、automatic unknown replay或隐藏partial multi-file success，必须停止并进入`contract_review`。
