/**
 * Tauri Host 子入口。
 *
 * 桌面 WebView 里用这个。它只依赖 `@tauri-apps/api` 的 `invoke`，
 * **不碰任何 Node 内建模块**——所以浏览器侧打包是干净的。
 */
export { createTauriHost } from "./host/plugin/tauri.js";
