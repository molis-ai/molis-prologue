# 原生应用的单次模型请求与图片授权

消费方是 DropAgent。使用原有 model-only、Host 协议、ResourceStore 与模型附件绑定。只提供模型收发、凭据引用检查、时钟和存储的原生桥接，未装配的方法不产生副作用。现有 Node 和 Tauri 接口无需修改。

图片来自本次原生界面确认的副本。应用提供只能领取一次的短期票据，Host 返回摘要、类型、字节数、截止时间与销毁操作。JS 只拿资源引用。过期、撤销、取消、跨实例或重复派发时，Host 拒绝替换占位符，并释放暂存。原生层对目标地址、模型、凭据、票据和占位符逐一核对。领域层不读本机路径，也不能经读块接口取得图像字节。

拒绝未选图片及过期引用直接保护隐私和跨域隔离。只能在派发现场验证，开发期检查或默认授予不能代替。其他材料按原有入口处理。无需工作区、命令、静默重试或新增授权弹窗。

验收通过 pnpm build、公开接口和资源生命周期用例、原生 WebKit 宿主、真实模型和受控图像请求分别记录。保持 Tauri 和 Node 原有运行方式。原生入口拒绝宣告沙箱、工作区、导入和提权能力。无效回执、过期或运行时已关闭时不发布资源，释放已领取的原生暂存。

## 本地验证记录

在 654115d8280d1aefe64ec27f1a79730feb25c058 的独立工作树中增加 @prologue/sdk/native、createNativeModelHost 和 resources.claimModelImage。原生宿主不装配工作区、沙箱、资源导入和命令。图片使用限时票据，Swift 只在已授权的原生模型请求里替换占位符，SDK 检查回执和附件归属。保留既有 Node、Tauri 入口。本次未提取通用 Rust 宿主。

- pnpm build、pnpm exec tsc -p tsconfig.typecheck.json、node scripts/public-api.mjs 均通过。
- Vitest 的原生模型、Tauri、握手时钟、资源发布及网络定向检查 197 项通过。边界、调用点、占位符和资源来源检查另 40 项通过。
- node scripts/clean-consumer.mjs 在干净消费端通过公开子路径、内部封装、Node 和 Memory Host 启动及重启恢复检查。
- DropAgent 本地 Review 包在 macOS 26 上通过 WebKit 与合成流检查，实际调用 deepseek-flash 完成文字任务、两轮对话和两张红点位置不同的测试图。完整上游全量、最低系统与公开分发条件仍待核对。此记录对应首次本地试验，未发布 SDK。

## 主线同步后的复核

同步 c3065671a 后重新生成公开 API 清单。执行 pnpm build、pnpm exec tsc -p tsconfig.typecheck.json、node scripts/public-api.mjs、node scripts/clean-consumer.mjs，均通过。13 个测试文件共 239 项通过，覆盖模型以外的请求零转发、能力误报、无效和过期回执、运行时关闭后的迟到回执、资源释放及 Tauri 兼容性。干净安装后可从包名导入原生入口并完成启动和关闭。内存端口只验证组装，真实模型的证据以对应消费应用的验收记录为准。
