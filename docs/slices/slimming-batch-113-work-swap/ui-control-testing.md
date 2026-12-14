# ui-control-testing（R4-18：`PL-34` 余项、`D-46` 截图缩图、`PL-35`）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

（无）

## B. 行为变了

1. **观察缺省新鲜两分钟**（原 10 秒）：`DEFAULT_UI_LIMITS.observationTtlMs` 为 `120_000`。照旧经 `createRuntime({ config: { "ui-control": { observationTtlMs } } })` 改；过了新鲜期仍然不准备、不点。
2. **超了字节上限的 PNG 截图整张缩小**（原 `UI_OBSERVATION_DENIED`）：脱敏之后按整数倍取块平均（带透明度的按透明度加权）缩到放得下，脱敏器的遮罩须是不透明覆盖，`Observation.shrunkBy` 写着倍数，图上的坐标乘它才是界面坐标；`surface-observe` 给模型的结果里多一行说明。认不出的格式（JPEG、调色板、16 位、隔行）、解压后字节（含每行过滤字节）超过 256 MiB 的，仍是 `UI_OBSERVATION_DENIED`。文字类观察超界照旧整份失败。
3. **浏览器上追踪参数不再算换页**：执行前比身份时，http(s) 身份里 `utm_*`、`gclid`、`fbclid`、`msclkid` 这类参数不算差别。片段 `#…` 按原文比（`#inbox`→`#sent` 仍算跳走），别的查询参数、路径变了也仍算跳走，动作次数为零。交给驱动的 `UiExpectedTarget.identity` 仍是原文。
4. **`createMemorySurface` 换页时身份写在查询串里**（浏览器：`<scope>/?view=<n>`，原 `<scope>#<n>`）。只断言过这个字符串的测试要改。
5. **`createMemoryHost` 出网与 Node Host 同一份判据**：认不出的方法（如 PUT）报 `MODEL_NETWORK_FAILED`；网页 / MCP 通道收 GET；模型通道的改图下载（`imageDownloadOf`）照真 Host 那几条核，能走通（原一律 `HOST_CAPABILITY_MISSING`）；模型通道不是改图下载的 GET 报 `MODEL_REQUEST_INVALID`，非 MCP 的 DELETE 报 `MODEL_NETWORK_FAILED`；给了 `maxResponseBytes` 而帧超了报 `MODEL_RESPONSE_INVALID`。

## C. 新增

- `Observation.shrunkBy?: number`。
- `UiControl.observe` 入参多三个可选项：`gate?: EffectGate`、`now?: ClockReading`、`clockMs?: () => Promise<number>`。规则对这一眼说「问」时，带了 `gate.awaitApproval` 和 `now` 就照常问一次（一笔 `read` 进副作用链，人批了才拿字节；派出前再核 scope 原样相等、页面身份没变、按此刻 scope 规则不是拒，否则 `UI_OBSERVATION_DENIED`、零字节；再问时驱动说了为什么（锁屏、人接手）就按那个理由报 `UI_SURFACE_REFUSED`；传了 `clockMs` 时新鲜期从拿到字节那一刻算）；不带照旧当场 `UI_OBSERVATION_DENIED`。`gate.restrict` 只能加严。

## D. 注意事项

- 模型那条路（`surface-observe` 工具）**还没接上「问」**：只读工具在调用器里走不造 Effect 的那条路，手里没有等人的门，所以规则对看这一眼说「问」时模型那边仍是当场拒。要接上得改 `tool/core/invoke.ts` 的只读路径（不在这一刀的文件范围里）。
- `MemoryStorage.purge` 仍要求先墓碑：两台真 Host 都这样，替身不比它们宽。
