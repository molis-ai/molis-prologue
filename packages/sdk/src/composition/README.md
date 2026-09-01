# composition

装配口：把 App 身份、Host、要开的模块和策略槽收成**一个 Runtime 实例**。启动本身不调模型、不跑工具。进程在对象在；shutdown 或进程退出后这次实例就没了。

旧代码实际在做这些事：

- **createRuntime。** 输入是 app、host、composition plan、模块 adapter、启动时限。先和 Host 握手，钉死 Runtime 身份（appId + ownerSubjectId），对时钟、租约、schema 迁移。失败就 starting → failed，不会假装 ready。
- **这台引擎开了哪些模块。** capability presets（`model_only` / `finite_ai_workflow` / `local_agent`）加上 enable/disable。每个模块相对 Host 能力是 ready、disabled 还是 unavailable（缺实现或缺 Host 能力）。capability-truth 是一张对账收据：计划、模块登记、Host manifest 各自的摘要，以及真正生效的模块。
- **生命周期。** runtime-lifecycle：starting → ready → stopping → stopped / failed。adapter 按模块挂上，关机时按期限拆掉；超时或拆不干净会诚实说 shutdown incomplete。
- **策略槽，不是随便换内核。** strategy-registry 有固定槽：agent-loop-driver、context-pack-assembler、model-resolution、refinement、tool-scheduler 等。standard-preset 给出默认装填。strategy-resolution 算出这次 run 实际用哪套；core-gate 卡住不许越过的硬边界。缺的槽记 unavailable / fallback，不静默换成别的内核。
- **把 Host 侧的把手收齐。** m2-runtime / m3-runtime 把 start、agent-loop、effect、authorized-root、checkpoint、policy、tool、skill 这些 Host source 接到同一个 Runtime 上。item04 的 result-resource 存储缝也在这里装配。

## 现役怎么拆

- `core/`：握手之后怎么把模块装齐、能力清单和生命周期怎么算。
- `api/`：`createRuntime` 和装配结果的公开入口。
- `plugin/`：策略槽和模块挂接。App 只能替换允许的槽，不能绕过 Host。

现役尚未实现。不从 Archive 迁回源码。
