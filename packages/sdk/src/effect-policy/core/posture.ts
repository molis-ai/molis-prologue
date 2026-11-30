/**
 * 沙箱档位。**这是能不能逃出去**，和「问不问人」（`ApprovalPolicy`）是两根独立的轴。
 *
 * - `read-only`：写和命令一律失败。
 * - `workspace-write`：授权根内可写，**默认不开网络**。
 * - `danger-full-access`：仍受硬拒绝和授权根约束——不是「什么都行」。
 */
export type SandboxPosture = "read-only" | "workspace-write" | "danger-full-access";

/** 沙箱这一根轴冻住之后的样子：能逃到哪、开不开网。 */
export interface Posture {
  readonly sandbox: SandboxPosture;
  /** `workspace-write` 下默认无网；要出网得显式打开。 */
  readonly network: boolean;
}

/** 默认只读、无网。要写就由 App 显式打开——这是目录能力，不是审批档。 */
export const DEFAULT_POSTURE: Posture = {
  sandbox: "read-only",
  network: false,
};

export interface PostureInput {
  readonly sandbox?: SandboxPosture;
  readonly network?: boolean;
}

/**
 * 冻住沙箱这一根轴。**不再拒任何组合**：问不问人归 `ApprovalPolicy`，两根轴互不牵制。
 * 认不得的档位安全夹紧到只读，不让一次拼写错误放宽磁盘。
 */
export function resolvePosture(input: PostureInput = {}): Posture {
  const sandbox: SandboxPosture =
    input.sandbox === "workspace-write" || input.sandbox === "danger-full-access" || input.sandbox === "read-only"
      ? input.sandbox
      : DEFAULT_POSTURE.sandbox;
  // workspace-write 默认无网。要出网只能显式打开，不靠继承。
  const network = input.network ?? (sandbox === "danger-full-access");
  return Object.freeze({ sandbox, network });
}
