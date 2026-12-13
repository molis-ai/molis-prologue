import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/**
 * 一份资源在下游眼里**是什么**。
 *
 * 这不是标签，是授权：模型被授权看 `preview` 时拿到 `original`，
 * 就是越权，不是元数据不一致。
 */
export type ResourceRole = "original" | "derived";

/** 派生的种类。`preview` 是缩略/低清；`output` 是函数或工具产出的东西。 */
export type DerivationKind = "preview" | "output";

export interface LineageEdge {
  readonly child: ExactRef<"resource">;
  readonly parent: ExactRef<"resource">;
  readonly kind: DerivationKind;
}

export interface LineageNode {
  readonly ref: ExactRef<"resource">;
  readonly role: ResourceRole;
  /** 直接父母。原件没有。 */
  readonly parent: ExactRef<"resource"> | undefined;
  readonly kind: DerivationKind | undefined;
}

/** 从孩子往上走的结果。**断了要看得出来，不能静默停在半路。** */
export interface LineageWalk {
  readonly chain: readonly LineageNode[];
  /** 走到头是不是一份还在的原件。`false` 表示链断了。 */
  readonly rootedInOriginal: boolean;
  /** 断在哪一个引用上。没断就是 `undefined`。 */
  readonly brokenAt: ExactRef<"resource"> | undefined;
  /**
   * 断在**上游**一份已经没了的资源上（撤掉、过期、回收，或重启后找不到）。
   *
   * 这时起点那一份仍是一份完好的派生：能照常当派生用，只是走不到原件了。
   * 断在起点自己身上、或者成环，都不算——那不是「原件没了」。没断时不出现。
   */
  readonly originDeleted?: boolean;
}

export interface LineageGraph {
  /** 登记一份原件。它可以被指向。 */
  recordOriginal(ref: ExactRef<"resource">): void;
  /** 登记一条派生边。父母不在图里就失败——**不允许指向不存在的父母**。 */
  recordDerived(edge: LineageEdge): void;
  /**
   * 一份被撤（密钥作废、过期、删除）。它自己从此用不了；它的孩子照样能当派生用
   * （往上走报 `originDeleted`），但永远装不成原件。
   */
  revoke(ref: ExactRef<"resource">): void;
  walk(ref: ExactRef<"resource">, expired?: (id: string) => boolean): LineageWalk;
  /**
   * 派出前核对：这份资源能不能以 `as` 这个身份被用。
   *
   * **这是硬失败，不是降级**。要原件就得有原件引用；只授权预览时
   * 拿到原件同样不行——那是反过来的越权。
   */
  assertUsableAs(ref: ExactRef<"resource">, as: ResourceRole): void;
}

interface Node {
  readonly role: ResourceRole;
  readonly parent: ExactRef<"resource"> | undefined;
  readonly kind: DerivationKind | undefined;
  revoked: boolean;
}

export function createLineageGraph(): LineageGraph {
  const nodes = new Map<string, Node>();

  const nodeOf = (ref: ExactRef<"resource">): Node => {
    const held = nodes.get(ref.id);
    if (held === undefined) {
      throw createPrologueError(
        "RESOURCE_LINEAGE_BROKEN",
        "That resource is not in the lineage graph; it cannot be bound to a model call.",
      );
    }
    return held;
  };

  const graph: LineageGraph = {
    recordOriginal(ref): void {
      nodes.set(ref.id, { role: "original", parent: undefined, kind: undefined, revoked: false });
    },

    recordDerived(edge): void {
      if (!nodes.has(edge.parent.id)) {
        // 指向不存在的父母就是一条断边。允许它等于允许「孩子自称有来源」。
        throw createPrologueError(
          "RESOURCE_LINEAGE_BROKEN",
          "That parent resource is not published; a derivation cannot point at it.",
        );
      }
      if (edge.child.id === edge.parent.id) {
        throw createPrologueError("RESOURCE_LINEAGE_BROKEN", "A resource cannot derive from itself.");
      }
      nodes.set(edge.child.id, {
        role: "derived",
        parent: edge.parent,
        kind: edge.kind,
        revoked: false,
      });
    },

    revoke(ref): void {
      const held = nodes.get(ref.id);
      if (held !== undefined) {
        held.revoked = true;
      }
    },

    walk(ref, expired): LineageWalk {
      const chain: LineageNode[] = [];
      const seen = new Set<string>();
      let at: ExactRef<"resource"> | undefined = ref;
      while (at !== undefined) {
        if (seen.has(at.id)) {
          // 成环。当成断链报，别在这里转圈。
          return { chain, rootedInOriginal: false, brokenAt: at };
        }
        seen.add(at.id);
        const held = nodes.get(at.id);
        if (held === undefined || held.revoked || expired?.(at.id)) {
          // 断在这里：要么从没登记，要么被撤了。断在上游就是原件那一头没了。
          return chain.length > 0
            ? { chain, rootedInOriginal: false, brokenAt: at, originDeleted: true }
            : { chain, rootedInOriginal: false, brokenAt: at };
        }
        chain.push({ ref: at, role: held.role, parent: held.parent, kind: held.kind });
        at = held.parent;
      }
      const last = chain.at(-1);
      return {
        chain,
        rootedInOriginal: last?.role === "original",
        brokenAt: undefined,
      };
    },

    assertUsableAs(ref, as): void {
      const held = nodeOf(ref);
      if (held.revoked) {
        throw createPrologueError(
          "RESOURCE_LINEAGE_BROKEN",
          "That resource was revoked; it cannot be sent.",
        );
      }
      if (held.role !== as) {
        // 两个方向都挡：预览冒充原件是越权；只授权预览却递上原件，
        // 同样是把模型没被授权看的东西给它。
        throw createPrologueError(
          "RESOURCE_LINEAGE_MISMATCH",
          `This resource is ${held.role}, but the call requires ${as}. The request was not sent.`,
        );
      }
      /*
       * 派生的往上走。原件那一头没了（`originDeleted`）**不拦**：一张缩略图、一份解析出来的
       * 正文本身完好，原图删了不该连带它们用不了；它照旧只能当派生用，上面的身份核对
       * 已经挡住了它冒充原件。只有成环这种走不出来的才拦。
       */
      if (held.role === "derived") {
        const walk = graph.walk(ref);
        if (!walk.rootedInOriginal && walk.originDeleted !== true) {
          throw createPrologueError(
            "RESOURCE_LINEAGE_BROKEN",
            "This derivation's lineage loops back on itself; it cannot be sent.",
          );
        }
      }
    },
  };

  return graph;
}
