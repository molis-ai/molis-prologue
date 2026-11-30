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

/// 已经结束的后台命令，输出合起来最多留几扇窗口那么多（`L5`）：超了从最早结束的那一条起放掉。
/// 没有这一条，每一条结束了的命令都一直占着 2 × 窗口。交互进程不归它管。
pub const FINISHED_BACKGROUND_OUTPUT_WINDOWS: usize = 8;

/// 配的窗口夹进范围；没配或不是数用缺省。超限不报错，夹紧（和 JS 侧 `clampProcessOutputWindow` 同一条）。
pub fn clamp_process_output_window(bytes: Option<f64>) -> usize {
    match bytes {
        Some(one) if one.is_finite() => {
            let floored = one.floor();
            if floored <= PROCESS_OUTPUT_WINDOW_MIN_BYTES as f64 {
                PROCESS_OUTPUT_WINDOW_MIN_BYTES
            } else if floored >= PROCESS_OUTPUT_WINDOW_MAX_BYTES as f64 {
                PROCESS_OUTPUT_WINDOW_MAX_BYTES
            } else {
                floored as usize
            }
        }
        _ => DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES,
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
            clamp_process_output_window(Some(1.0)),
            PROCESS_OUTPUT_WINDOW_MIN_BYTES
        );
        assert_eq!(
            clamp_process_output_window(Some(-5.0)),
            PROCESS_OUTPUT_WINDOW_MIN_BYTES
        );
        assert_eq!(
            clamp_process_output_window(Some(1e300)),
            PROCESS_OUTPUT_WINDOW_MAX_BYTES
        );
        assert_eq!(
            clamp_process_output_window(Some(f64::NAN)),
            DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES
        );
        assert_eq!(clamp_process_output_window(Some(65_536.7)), 65_536);
    }
}
