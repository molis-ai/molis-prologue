import type { Runtime, Session } from "../../src/index.js";
import { boardOf } from "./boards.js";

/**
 * 协作要绑任务图的节点：给一条会话备一块常驻板和一个归它的根节点，回来的 `{ session, collaboration }`
 * 直接铺进 `startAgentRun({ ...(await bound(runtime)), ... })`。
 *
 * 同一条会话再来一次会得到一块新板；要复用同一个节点就自己存下 `collaboration`。
 */
export async function bound(
  runtime: Runtime,
  existing?: Session | { readonly ephemeral?: boolean },
): Promise<{ readonly session: Session; readonly collaboration: { readonly board: string; readonly node: string } }> {
  const session = existing !== undefined && "ref" in existing ? existing : await runtime.sessions.create(existing);
  const board = await boardOf(runtime.boards, {
    keepFinished: 5,
    nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }],
  });
  return { session, collaboration: { board: board.ref.id, node: "root" } };
}

/**
 * 两个会话在任务图上相邻：`parent` 持有一个步骤，`child` 持有它底下的一个步骤。回来的位置可以直接放进信封
 * （`parent` 发给 `child`）；要反过来发就把 `from` 与 `to` 对调。
 */
export async function neighbours(
  runtime: Runtime,
  parent: Session,
  child: Session,
): Promise<{ readonly board: string; readonly from: string; readonly to: string }> {
  const board = await boardOf(runtime.boards, {
    keepFinished: 5,
    nodes: [
      { id: "p", title: "parent", dependsOn: [], onFailure: "block-for-human", assignee: parent.ref },
      { id: "c", title: "child", dependsOn: [], onFailure: "block-for-human", parent: "p", assignee: child.ref },
    ],
  });
  return { board: board.ref.id, from: "p", to: "c" };
}
