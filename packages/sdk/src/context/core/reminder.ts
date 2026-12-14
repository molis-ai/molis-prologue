import type { ExactRef } from "../../kernel/core/index.js";

/**
 * 工具跑完之后，**引擎主动**把几件模型该知道的事写成有界提醒。
 *
 * 不拥有：打包本身、压缩、钩子、通知 App。
 *
 * **它是确定性的**：条件成立就一定附上，不靠模型记得问。参考做法多是
 * 在系统提示里写一句「记得检查诊断」——那句话在第二十轮上早就被挤没了，
 * 而且它是一句请求，不是一条保证。
 */

/**
 * 来源闭集。**不在这几种里的东西不许塞进来。**
 *
 * 开成一个任意字符串的口子，下一步就是有人拿它往模型眼前塞话——而
 * 提醒是以引擎的身份出现的，看起来比工具输出可信。
 */
export type ReminderKind =
  /** 刚写完的东西上报出来的新诊断。 */
  | "diagnostic"
  /** 新发现**而且已启用**的 Skill。没启用的提了也用不了。 */
  | "skill"
  /** 后台命令或子任务走到终态。 */
  | "background"
  /** 被打断的工具占位：那一次没跑完。 */
  | "interrupted";

export const REMINDER_KINDS: readonly ReminderKind[] = Object.freeze([
  "diagnostic",
  "skill",
  "background",
  "interrupted",
]);

export interface Reminder {
  readonly kind: ReminderKind;
  readonly text: string;
  /** 它引用的那件真实事件。**事件账里记的是这个**，不是提醒正文。 */
  readonly ref?: ExactRef<"resource"> | undefined;
}

export interface ReminderLimits {
  /** 一条最多多长。 */
  readonly maxCharsPerReminder: number;
  /** 全部加起来最多多长。 */
  readonly maxTotalChars: number;
  /** 最多几条。 */
  readonly maxCount: number;
}

export const DEFAULT_REMINDER_LIMITS: ReminderLimits = Object.freeze({
  maxCharsPerReminder: 500,
  maxTotalChars: 2_000,
  maxCount: 8,
});

/**
 * 拼出来的那一段。**空的时候是 `undefined`**，不是一个空字符串——
 * 后者会在观察后面留一截空白，看起来像内容没了。
 */
export interface ReminderBlock {
  readonly text: string;
  readonly used: readonly Reminder[];
  /** 有几条没放下。**说出来**，不当只有这么几条。 */
  readonly dropped: number;
  /** 有没有哪一条被截断了。 */
  readonly truncated: boolean;
}

function clip(text: string, max: number): { readonly text: string; readonly cut: boolean } {
  if (text.length <= max) {
    return { text, cut: false };
  }
  /*
   * **截断要标明。**
   *
   * 一段悄悄截短的诊断看起来和完整的一样，而模型会照着「就这两条」
   * 往下走——真正要紧的那条可能在被切掉的那一半里。
   */
  const suffix = "… [truncated]";
  if (max < suffix.length) return { text: max > 0 ? "…" : "", cut: true };
  let end = max - suffix.length;
  if (end && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;
  return { text: text.slice(0, end) + suffix, cut: true };
}

/**
 * 把提醒拼成一段。
 *
 * **有界在这里执行**：每条和总量都有上限，超了截断并标明，不是把整段
 * 输出搬过来。
 */
export function buildReminders(
  reminders: readonly Reminder[],
  limits: ReminderLimits = DEFAULT_REMINDER_LIMITS,
): ReminderBlock | undefined {
  const used: Reminder[] = [];
  const lines: string[] = [];
  let total = 0;
  let truncated = false;
  let dropped = 0;

  for (const one of reminders) {
    // **闭集之外的一律不要。** 这一条是这一册的门。
    if (!REMINDER_KINDS.includes(one.kind)) {
      dropped += 1;
      continue;
    }
    if (used.length >= limits.maxCount) {
      dropped += 1;
      continue;
    }
    const prefix = `[${one.kind}] `;
    if (prefix.length >= limits.maxTotalChars) { dropped++; continue; }
    const clipped = clip(one.text, Math.min(limits.maxCharsPerReminder, limits.maxTotalChars - prefix.length));
    const line = prefix + clipped.text;
    if (total + line.length > limits.maxTotalChars) {
      /*
       * 总量到顶了。**剩下的整条不放**，不是把最后一条切一半——
       * 半条提醒读起来像一条完整的、只是内容很短的提醒。
       */
      dropped += 1;
      continue;
    }
    total += line.length;
    truncated = truncated || clipped.cut;
    lines.push(line);
    used.push(one);
  }

  if (lines.length === 0 && dropped === 0) {
    return undefined;
  }
  const tail = dropped > 0 ? [`[${dropped} more not shown]`] : [];
  return {
    text: ["<system-reminder>", ...lines, ...tail, "</system-reminder>"].join("\n"),
    used: Object.freeze(used),
    dropped,
    truncated,
  };
}

export interface RunReminderSources extends ReminderSources {
  /** The Session owns unread exits. A later explicit wait can acknowledge them between observations. */
  readonly unreadBackground?: () => readonly { readonly id: string; readonly text: string; readonly acknowledge: () => void }[];
}

/** Each Run owns the items waiting for space in a later observation. Never persist reminder prose. */
export function createReminderFeed(sources?: RunReminderSources, limits = DEFAULT_REMINDER_LIMITS) {
  let pending: Reminder[] = [];
  const selected = new Map<string, () => boolean>();
  return (observation: string, includeSkills: boolean, defer?: (acknowledge: () => void) => (() => boolean) | void): string => {
    if (!sources || !limits.maxCount || !limits.maxCharsPerReminder || !limits.maxTotalChars) return observation;
    try {
      const fresh = collectReminders(includeSkills ? sources : { ...sources, skills: () => [] });
      for (const item of fresh) pending.push(item);
      const exits = sources.unreadBackground?.() ?? [];
      if (!pending.length && !exits.length) return observation;
      const eligible = pending.filter(item => includeSkills || item.kind !== "skill");
      const offered = new Map<Reminder, typeof exits[number]>();
      for (const exit of exits) {
        const active = selected.get(exit.id);
        if (active !== undefined) {
          if (active()) continue;
          selected.delete(exit.id);
        }
        const item: Reminder = { kind: "background", text: exit.text };
        eligible.push(item);
        offered.set(item, exit);
      }
      const block = buildReminders(eligible, limits);
      if (!block) return observation;
      const text = observation + "\n" + block.text;
      for (const item of block.used) {
        const exit = offered.get(item);
        if (!exit) continue;
        if (!defer) exit.acknowledge();
        else {
          const stillPending = defer(() => {
            selected.delete(exit.id);
            exit.acknowledge();
          });
          selected.set(exit.id, typeof stillPending === "function" ? stillPending : () => true);
        }
      }
      const delivered = new Set(block.used);
      pending = pending.filter(item => !delivered.has(item) && item.kind.length + 3 < limits.maxTotalChars);
      return text;
    } catch {
      return observation;
    }
  };
}

/** 这一轮的提醒从哪儿来。**装配根接上**——这一册不认识那几个主人。 */
export interface ReminderSources {
  /** 刚才那一次工具调用之后**新出现**的诊断。 */
  diagnostics?: () => readonly string[];
  /** 新发现**而且已启用**的 Skill 名字。 */
  skills?: () => readonly string[];
  /** 走到终态的后台命令或子任务。 */
  background?: () => readonly string[];
  /** 被打断的工具占位。 */
  interrupted?: () => readonly string[];
}

/**
 * 收一轮。
 *
 * **拼提醒失败不影响工具结果本身。** 每个来源单独兜住：一个来源抛了，
 * 少的是那一类提醒，而不是这一次工具观察——提醒是附加物，不是主体。
 */
export function collectReminders(sources: ReminderSources): readonly Reminder[] {
  const out: Reminder[] = [];
  const take = (kind: ReminderKind, from: (() => readonly string[]) | undefined): void => {
    if (from === undefined) {
      return;
    }
    try {
      for (const text of from()) {
        out.push({ kind, text });
      }
    } catch {
      /*
       * **吞在这里，而且只吞这一类。**
       *
       * 往上抛的话，一个坏掉的诊断源会把这次工具结果整个吃掉；不分
       * 来源地吞，则一个坏掉的源会连累另外三类。
       */
    }
  };
  take("diagnostic", sources.diagnostics);
  take("skill", sources.skills);
  take("background", sources.background);
  take("interrupted", sources.interrupted);
  return Object.freeze(out);
}

/**
 * 附在观察后面。
 *
 * **拼提醒本身失败不能让这次工具结果丢掉。** 所以这一句吞得彻底：
 * 出了任何事，回的都是原样那份观察。
 */
export function withReminders(
  observation: string,
  sources: ReminderSources,
  limits: ReminderLimits = DEFAULT_REMINDER_LIMITS,
): string {
  return createReminderFeed(sources, limits)(observation, true);
}
