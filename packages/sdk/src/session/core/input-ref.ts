/**
 * 一条输入（补充、带进来的排队输入、回答）的身份，别的模块拿它来「指向」这条输入。
 *
 * - `session`：这条输入所属的 Session id。
 * - `input`：输入编号，即补充的 `steerId` 或排队输入的 `inputId`（两者同一个身份空间，S1、S2）。
 *
 * **只指向，不复制。** 输入的正文、来源、读到、说明、带走都在 Session 的账上，由 Session 说了算；拿着
 * `InputRef` 的一方（任务图的节点与报告）只存这个关系，不存输入的状态，也不另造编号。App 的幂等键
 * （`key`）不是输入的身份，不进这里。
 */
export interface InputRef {
  readonly session: string;
  readonly input: string;
}
