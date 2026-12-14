# 一、受检代码盘点、多轮 PR 退化接缝与 D-59 防腐排查

本分册覆盖受检树盘点销账、跨语言易漏语义、**多轮迭代退化与跨层接缝五类排查**，以及 [`CODE-QUALITY-AND-ANTICORRUPTION.md`](../../../docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md) 的 D-59 限制前移、`L5` 护栏与零死代码核查。

---

## 1. 全树盘点与可续审进度账本（模式 A / 模式 B 通用）

1. **固定受检提交与工作树**：
   - 记录受检分支与完整 40 位 SHA（默认 `origin/main`），说明是否存在未提交改动；需要运行命令验证时在独立 Git worktree 中执行。
2. **全树清单交叉核对**：
   ```sh
   REV=$(git rev-parse --verify 'origin/main^{commit}')
   git -c core.quotepath=false ls-tree -r --name-only "$REV"
   ```
   - 交叉核对 `packages/sdk/package.json`（5 个公开 `exports`）、封闭 29 模块（[`packages/sdk/src/README.md`](../../../packages/sdk/src/README.md)）、`crates/Cargo.toml`（`prologue-host-contract` + `prologue-host-tauri` 及伴随二进制）、`scripts/`（含 `linux-seccomp.c`）、`evals/`、`.github/workflows/quality.yml` 与全仓活文档。
   - **特别检查冷门路径**：仅在 macOS / Linux / Windows 触发的隔离分支、失败回滚、离线重启恢复、关机清理与干净安装消费脚本。
3. **分批销账规则（模式 A）**：
   - 按模块或 Crate 记录 `应审文件数 | 已通读 | 仅检索 | 待读 | 排除及依据`；跨角色文件只计一次。
   - 仅当全部应审文件均为「已通读」时才可宣称完成全仓源码审查；中途输出必须标为阶段报告并给出精确续审锚点。

---

## 2. 逐模块阅读法与跨语言易漏语义

阅读每个模块/Crate 时，从 `README.md` + `api/index.ts` / `core/index.ts` + 关键写/裁决符号入手，为每条分支与组合约束构造失效反例，并重点核查以下跨语言盲区：

- **TypeScript（`packages/sdk/`）**：
  - 未 `await` 或未挂载错误处理的浮空 Promise（尤其在异步取消、事件回调、后台任务清理路径）；
  - 增量类型安全债（`explicit-any`、`as unknown as`、`@ts-ignore`/`@ts-nocheck`——虽有 `quality-ratchet.mjs` 守增量，仍须审视借类型窄化或 `Record<string, unknown>` 绕过契约校验的语义退化）；
  - 合同把必填语义字段标为可选（`?`）纵容写入方漏填；顶层参数校验漏审嵌套数组/对象元素类型；异步 `await` 后复用过期快照或未重核撤权状态；
  - 领域层直取 `Date.now`/`Math.random`/`randomUUID`、字面 NUL 字节、裸 `setTimeout`/`AbortSignal.timeout`（须走 `armBoundedTimeout`）；所有对外抛错须保真 `PrologueError` 身份，绝不将未脱敏的原始 `error.message` 拼入 `safeMessage`。
- **Rust（`crates/prologue-host-contract` & `crates/prologue-host-tauri`）**：
  - 生产路径滥用 `unwrap()`/`expect()` 导致宿主 panic；跨 IPC 边界传递错误时吞掉稳定错误码或泄漏内部绝对路径/原始响应正文/密钥；
  - 密钥与存储主密钥未用 `zeroize`/`Zeroizing` 擦除；文件操作缺 `O_NOFOLLOW` 或存在 check-then-use 路径逃逸；锁跨越长阻塞 I/O 或子进程生命周期导致死锁/阻断收紧（如 `SYS-17`）；
  - `cargo clippy --all-targets --locked -- -D warnings` 与 `cargo fmt --check` 零豁免。
- **SQLite WAL（Node `node:sqlite` 与 Rust `rusqlite`）**：
  - `NULL` 参与比较和唯一约束的三值语义、CAS `UPDATE ... WHERE version = ?` 并发竞态、批量提交半途失败原子回滚、辅助索引/锁表与主表一致配置 `busy_timeout` 及进程内互斥协调、损坏单行按 `decodeMetadata` 隔离而非拖垮整库。
- **C / JSON 策略模板 / Node 脚本（`scripts/`、`seatbelt.json`、`linux-isolation.json`）**：
  - `scripts/linux-seccomp.c` 架构（`x86_64`/`aarch64`）与系统调用过滤器边界；策略模板参数化注入防路径转义逃逸；脚本失败清理临时目录且不静默吞退出码。

---

## 多轮迭代退化与跨层接缝检查

单层测试与静态门禁全绿并不能证明多轮 PR 叠加后整体未退化。审 PR、重构瘦身或多轮演进窗口时，除通读现行代码外，**必须沿差异增量逐项排查以下五类退化**（第六类测试断言侵蚀见[第四分册](04-public-api-consumer-and-testing.md#多轮迭代下的测试断言侵蚀排查)）：

1. **跨层载荷与契约接缝碰撞**：
   - *典型模式*：上游钩子（如 `tool-before`）、适配器或中间层修改了参数、载荷或协议形态，下游校验/指纹/`replayKey`/序列化/Rust IPC 解码器仍按旧形态处理，导致合法载荷被拒、指纹失配或字段被误覆写。
   - *核验动作*：凡改动公开类型、钩子形态、Host IPC 命令/结构体或配置解析，沿完整运行期链路（消费 App → `@prologue/sdk` 入口 → 领域状态机 → `effect-policy` → Host 适配器 → 原生 Rust/OS）拼出真实载荷端到端对账。
2. **冷启动、初始化时序与旁路预建竞态**：
   - *典型模式*：只读查询、日志打开、缓存预热或恢复扫描早于正式初始化执行，提前创建目录、SQLite 空库、租约文件或哨兵状态，导致主路径「干净目标/未初始化」守卫误判，或留下无法自愈的半初始化现场。
   - *核验动作*：按冷启动、重启恢复、首次授权、空会话路径通读调用时序，确认所有只读与探测入口在目标缺失时严格零写入副作用。
3. **跨边界无码报错与错误身份丢失**：
   - *典型模式*：跨模块、异步队列、流式事件或 TS↔Rust IPC 边界抛无码裸 `new Error(...)`，或在 `catch`/适配器转换时剥离 `PrologueErrorCode`、`HostError` 或 `details.providerReason`，使出口退化成笼统内部错，或把权限拒绝/存储损坏/瞬时故障伪装成「不存在/空结果」。
   - *核验动作*：逐处核对差异中新增或改动的 `throw`、`catch` 与 IPC 错误映射，确认拒绝、缺失、未知、失败四态全程保真且零敏感信息外泄。
4. **重构 / 瘦身顺手丢功能与半迁移双轨残留（「删行必追活路」）**：
   - *典型模式*：清理、收窄公开面或合并模块时，把仍在服务消费方或兄弟 Host 的分支、回退、取消监听、清理逻辑顺手删除（无新增违规代码故静态门禁不会红）；或只迁了 `NodeHost` / 前台命令，漏迁 `TauriHost` / 后台与交互进程，造成双轨失步。
   - *核验动作*：对差异中每一段非平凡删除块、收紧条件或重命名字段，逐一回答「原先哪条真实路径或消费方依赖它？现在由谁承接？有何运行期证据证明它仍成立？」并用 `rg` 或 `git grep` 横扫全部兄弟路径（Node / Tauri / Memory、foreground / background / interactive）。
5. **多 PR 叠加与热区接缝漂移**：
   - *典型模式*：多个各自通过单分支门禁的 PR 修改了相邻前提（身份键、配置优先级、关闭/排空顺序、存储格式），合入后在交叉点出现断链、死锁或竞态。
   - *核验动作*：审多轮提交窗时先用 `git log --stat <base>..HEAD` 定位反复修改的热区文件及跨「`composition` + 域模块 + `host` + `crates`」的组合改动，按合入后完整启停与恢复链路联合走查。

- **放行边界**：已在权威合同/决定中明确批准的拆除或公开面收窄，且全部消费方、双端 Host、文档与快照已同步迁净的，不记为退化。

---

## 3. D-59 防腐、限制前移、`L5` 与零死代码核查

逐条对照 [`CODE-QUALITY-AND-ANTICORRUPTION.md`](../../../docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md)：

1. **D-59 运行期限制三问过堂**：任何新增运行期拦截报错、超时强杀、确认门、只读锁、冷却死区或拒存/拒装规则，未能同时答「是」于三问（守五条底线或防不可逆损毁 / 无法前移至类型或开发期诊断 / 无法改为宽松+夹紧或交消费 App 权限层）即按越权干涉检出。
2. **零业务硬上限、零墙钟强杀与 `L5` 对账**：
   - 严查业务大小/条数/字数/速率硬顶、静默截断、对命令/查询设机械墙钟强杀、对重复调用/连续失败做自动中止熔断器（`D-32` 已永久废除）、恢复假测试密钥正则硬拦（`D-31` 已永久废除）或写前强迫全读整文件。
   - 核查所有保留上限是否在 [`CODE-QUALITY-AND-ANTICORRUPTION.md` §4](../../../docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md#prologue-现役-l5-物理与-dos-护栏唯一登记表) `L5-01..L5-10` 登记并有真实物理/DoS 依据；存盘持久产物绝不得计入运行时内存资源池。
3. **Postel 宽容、长期授权与 UUID 无版本**：
   - 非安全偏差、未知扩展键、单条损坏历史记录是否经 `decodeMetadata` / `onUnreadable` / `stored-row-skipped` 宽容隔离并提供核销出口，而非整机拒启动；**启动后的二次 `.list()` 扫描/恢复读口同样须与 `hydrate()` 保持同等单行坏数据容错**；
   - 是否严守授权默认长期有效（无 TTL、无无关环境/inode/可选参数失效、`disable()`/`uninstall()` 绝不撤长期权）、`scope_default` 同域默认有权、UUID 无版本与去运行期签名/Schema 硬锁（仅留 Tauri IPC 5.0 握手校验）；检索 D-59 信号时须区分合法的 `L5` 物理常量、不可信输入防原型污染与可选格式元数据，重抓真实业务硬锁与严苛 Schema 拒收（如工具 Schema 中的 `additionalProperties: false`）。
4. **协议明确、输入原文保真与反正则猜状态**：
   - 不猜模型协议、不静默 fallback、不改写数据档与用户原文、用量缺报记未知不填 `0`；
   - 除硬安全名单与第三方有限状态码兜底（`PROVIDER_REASON_PHRASES`）外，严禁用自然语言正则猜状态或把自家写出的文本再正则读回。
5. **零死代码与剥离自测孤岛**：
   - 用 `rg` 或 `git grep` 反查可疑符号的实际调用方，区分「生产可达 / 公开导出供外部消费 App / 仅剩自测调用的废弃孤岛 / 确已废弃」；
   - 凡裁撤旧限制或替换机制，核查死实现、胶水、空开关、死错误码、旧文档与旧负面脆测是否同 PR 清净；对同义重复实现先证真实分叉与维护风险，未满三处或分层互补者保持克制不强抽空壳。
