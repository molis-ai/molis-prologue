//! 子进程输出窗口：两台 Host 必须说同一句的那几个数（`HP-27`）。
//!
//! **和 JS 侧 `packages/sdk/src/host/core/process-io.ts` 一一对应**（`tauri-contract.test.ts` 对账）。

/// 后台命令、交互进程每一路输出（stdout、stderr 各一份）最多留多少字节，只留最新的。
///
/// 这是 Host 的选项（Tauri 插件配置 `processOutputWindowBytes`），这里只是缺省值。4 MiB：stdio MCP 的
/// 一条大答复在读的人来得及取走之前整条装得下——子进程那头抽得比读快，窗口小于一条答复就会把它切断。
pub const DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES: usize = 4 * 1024 * 1024;

/// 窗口夹紧的下限：一行输出、一个完整字符装得下。
pub const PROCESS_OUTPUT_WINDOW_MIN_BYTES: usize = 4 * 1024;

/// 窗口夹紧的上限：内存地板（`L5`）。每一路输出各占一份，一台 Host 上可以同时开着许多个进程。
pub const PROCESS_OUTPUT_WINDOW_MAX_BYTES: usize = 64 * 1024 * 1024;

/// 配的窗口夹进范围；没配用缺省。超限不报错，夹紧。
pub fn clamp_process_output_window(bytes: Option<u64>) -> usize {
    match bytes {
        None => DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES,
        Some(one) => usize::try_from(one).unwrap_or(usize::MAX).clamp(
            PROCESS_OUTPUT_WINDOW_MIN_BYTES,
            PROCESS_OUTPUT_WINDOW_MAX_BYTES,
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_into_the_range_and_defaults_when_absent() {
        assert_eq!(
            clamp_process_output_window(None),
            DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES
        );
        assert_eq!(
            clamp_process_output_window(Some(1)),
            PROCESS_OUTPUT_WINDOW_MIN_BYTES
        );
        assert_eq!(
            clamp_process_output_window(Some(u64::MAX)),
            PROCESS_OUTPUT_WINDOW_MAX_BYTES
        );
        assert_eq!(clamp_process_output_window(Some(65_536)), 65_536);
    }
}
