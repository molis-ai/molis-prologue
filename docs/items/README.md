# Item 文档约定

Item 是 Prologue 唯一能力设计单位；真正派发给执行 Runtime 的最小单位是 Item 内一个 Action 对应的 Work Order。目录必须包含：

| 文件 | 规范内容 | 不应包含 |
|---|---|---|
| `plan.md` | 目标、范围、依赖、Action、文件落点、测试、退出门 | 重复的实时状态 |
| `contract.md` | input/output/error/mock/consumer/version、public/port surface | 未经设计的实现细节 |
| `behavior.md` | 正常、失败、取消、超时、恢复、幂等、并发、安全场景 | 只写 happy path |

状态、依赖、里程碑和关闭证据只维护在 [`../development/ssot.md`](../development/ssot.md)。

三文件回答“能力应如何工作”；[`../development/work-order-schema.md`](../development/work-order-schema.md) 回答“一次实现授权精确允许做什么”。Item 未冻结、Work Order 未通过 preflight、或 Luna Max 不可用时均不得进入产品代码实现。

## 状态机

```text
proposed → design → ready → implementing → verifying → done
                    ↘ contract_review ↗
任意非终态 → blocked
```

- `ready`：三份 Item 文档已由 Sol XHigh 冻结、跨 Item 冲突关闭、依赖 Contract 稳定，可生成原子 Work Order。
- `done`：Contract、Behavior、Mock parity、文档、需求覆盖与消费者证据全部通过。
- `blocked`：必须在 SSOT 写明具体阻塞、已尝试方案和解除条件。
