import { fingerprintJson } from "../../kernel/core/index.js";
import type { SteerSource } from "./types.js";

/**
 * 一条输入的内容指纹：同一个键下「是不是同一条」只看它。
 *
 * 控制面的键表（一跑之内）和 Session 的键表（跨 Run、落盘）**用同一个算法**——算法写两份，
 * 迟早一边改了另一边没改，同一句话就会在一处算「同一条」、在另一处算「冲突」。
 * 落盘的是指纹不是正文：键表要留得比正文久。
 */
export function inputFingerprint(text: string, source: SteerSource, about: string | undefined): string {
  return fingerprintJson(["input", text, source, about ?? null]);
}
