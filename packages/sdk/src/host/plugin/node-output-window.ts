/**
 * 后台命令、交互进程的一路输出（stdout 或 stderr）：**只留最新字节的滑动窗口**（`HP-27`）。
 *
 * 拥有：留哪些字节、按绝对字节位置读出完整字符、读得太慢时丢了多少。
 * 不拥有：窗口多大（Host 的选项，`clampProcessOutputWindow` 夹紧）、谁什么时候读（`NodeProcesses`）。
 *
 * 子进程的输出全速抽进来，**从不因为没人读而反压卡住子进程**；超出窗口的旧字节滑出去，读的人从
 * `skipped` 知道丢了多少。和 Tauri Host 的 `OutputWindow`（`processes.rs`）同一条算法。
 */

/** 去掉末尾不完整的那个 UTF-8 字符后的长度。前台命令的留头留尾也用它。 */
export function completeEnd(bytes: Buffer): number {
  for (let index = bytes.length - 1; index >= Math.max(0, bytes.length - 4); index -= 1) {
    const lead = bytes[index] as number;
    if ((lead & 0xc0) === 0x80) continue;
    // Only a possible prefix of a Unicode scalar needs more bytes.
    if (lead < 0xc2 || lead > 0xf4) return bytes.length;
    const second = bytes[index + 1];
    if (second !== undefined && ((lead === 0xe0 && second < 0xa0) || (lead === 0xed && second >= 0xa0) ||
      (lead === 0xf0 && second < 0x90) || (lead === 0xf4 && second >= 0x90))) return bytes.length;
    const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : 2;
    return index + need <= bytes.length ? bytes.length : index;
  }
  return bytes.length;
}

export interface WindowRead {
  readonly text: string;
  /** 下一次从这里读：读出来的最后一个完整字符之后。 */
  readonly next: number;
  /** 从请求的位置到读出来的第一个字节之间丢了多少字节：滑出窗口的，加上窗口起点切坏的那半个字符。 */
  readonly skipped: number;
}

export class OutputWindow {
  private chunks: Buffer[] = [];
  private size = 0;
  /** 窗口里第一个字节的绝对位置。 */
  private start = 0;

  constructor(private readonly limit: number) {}

  /** 到目前为止一共来过多少字节。 */
  get end(): number {
    return this.start + this.size;
  }

  /** 窗口里现在留着多少字节。 */
  get retained(): number {
    return this.size;
  }

  /**
   * 现在读得出的末尾：去掉末尾还没凑齐的那半个字符。等新输出的读拿它比，不拿 `end`——
   * 否则只来了半个字符就当「有新的了」，醒来却读不出东西。
   */
  get readableEnd(): number {
    const tail: number[] = [];
    for (let index = this.chunks.length - 1; index >= 0 && tail.length < 4; index -= 1) {
      const chunk = this.chunks[index] as Buffer;
      for (let at = chunk.length - 1; at >= 0 && tail.length < 4; at -= 1) tail.unshift(chunk[at] as number);
    }
    return this.end - (tail.length - completeEnd(Buffer.from(tail)));
  }

  push(chunk: Buffer): void {
    if (chunk.length === 0) return;
    this.chunks.push(chunk);
    this.size += chunk.length;
    if (this.size > this.limit) this.dropFront(this.size - this.limit);
  }

  /** 放掉 `at` 之前的字节：读的人确认过了，不再留着。 */
  release(at: number): void {
    const upTo = Math.min(at, this.end);
    if (upTo > this.start) this.dropFront(upTo - this.start);
  }

  /**
   * 从绝对位置 `from` 读到现在。只交完整字符：末尾半个字符等下一块，进程已结束（`final`）才按替换符交出。
   * `from` 不是非负整数按 0 读，超过末尾按末尾读。
   */
  read(from: number, final: boolean): WindowRead {
    const wanted = Number.isFinite(from) ? Math.min(Math.max(0, Math.floor(from)), final ? this.end : this.readableEnd) : 0;
    const at = Math.max(wanted, this.start);
    if (at === this.end) return { text: "", next: at, skipped: at - wanted };
    const window = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks, this.size);
    const offset = at - this.start;
    let bytes = window.subarray(offset);
    /*
     * 窗口滑过请求的位置时，起点可能切在一个字符中间：那半个字符（至多 3 个续字节）算丢掉的。
     * 没滑过时开头的续字节是子进程自己写出的坏字节，照常按替换符交出，不算丢。
     */
    let lead = 0;
    if (at > wanted || completeEnd(window.subarray(0, offset)) < offset) {
      while (lead < Math.min(3, bytes.length) && ((bytes[lead] as number) & 0xc0) === 0x80) lead += 1;
    }
    bytes = bytes.subarray(lead);
    const take = final ? bytes.length : completeEnd(bytes);
    return {
      text: bytes.subarray(0, take).toString("utf8"),
      next: at + lead + take,
      skipped: at - wanted + lead,
    };
  }

  private dropFront(count: number): void {
    let left = count;
    while (left > 0) {
      const first = this.chunks[0] as Buffer;
      if (first.length <= left) {
        this.chunks.shift();
        left -= first.length;
      } else {
        this.chunks[0] = first.subarray(left);
        left = 0;
      }
    }
    this.size -= count;
    this.start += count;
  }
}

/** 一份完整输出（后台命令的回执）：滑出去过就在最前面写明丢了多少，和前台命令的说法一样。 */
export function windowText(window: OutputWindow): { text: string; dropped: number } {
  const read = window.read(0, true);
  return {
    text: read.skipped === 0 ? read.text : `…[${String(read.skipped)} bytes of output omitted]…\n${read.text}`,
    dropped: read.skipped,
  };
}
