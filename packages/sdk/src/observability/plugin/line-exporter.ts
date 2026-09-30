import type { AuditEntry, AuditExporter } from "../core/audit.js";

/**
 * 内置的 JSON Lines exporter：**只做序列化与成批**，一行一条 `AuditEntry`。
 *
 * I/O 由 App 的 `emit` 出——写文件、打 HTTP、送 OTLP 都不在这里；SDK 自己不碰
 * 文件和网络。`emit` 抛出去就是这一批没送出去，装配根记一条 `exporter-failed`。
 */
export interface LineExporterInput {
  /** 一次交一批行（已带换行）。抛错就是没送出去。 */
  readonly emit: (lines: string) => void | Promise<void>;
  /** 一行最长多少字符，超了截断并标明。默认 4000。 */
  readonly maxLineChars?: number;
}

export function createLineExporter(input: LineExporterInput): AuditExporter {
  const max = input.maxLineChars ?? 4_000;
  const line = (entry: AuditEntry): string => {
    const text = JSON.stringify(entry);
    return text.length <= max ? text : `${text.slice(0, max)}…(truncated)`;
  };
  return {
    async export(entries) {
      if (entries.length === 0) return;
      await input.emit(`${entries.map(line).join("\n")}\n`);
    },
  };
}
