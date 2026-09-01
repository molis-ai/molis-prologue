# headless

没有窗口时，定时任务碰到「错过了、夏令时把钟拨乱了」该怎么办。旧代码还没有后台 Runtime 本身，只有这三条调度策略合同。cron、时区库、回调都不许写进这份合同。

旧代码实际在做这些事：

- **错过了怎么办。** missed-run-policy：skip（跳过）、run_latest（只补最近一次）、catch_up_bounded（有界补跑）。
- **这个本地时间根本不存在。** dst-nonexistent-policy：夏天拨快后空掉的那一小时，skip 或推到 next_valid。
- **这个本地时间出现两次。** dst-repeated-policy：拨慢后重复的那一小时，跑 first、second 还是 both。

这三条是调度语义，不是心跳实现。真正的后台调度器要另接；这里只防止「错过了就随便补一百次」。

## 现役怎么拆

- `core/`：错过、夏令时缺口、重复时刻这三条策略。
- `api/`：打开或关闭后台调度时要带上的策略入口。
- `plugin/`：调度器实现可换，不得绕过取消、超时和这些策略。

现役尚未实现。不从 Archive 迁回源码。
