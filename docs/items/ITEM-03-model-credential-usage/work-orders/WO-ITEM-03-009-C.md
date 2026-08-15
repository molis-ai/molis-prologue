# WO-ITEM-03-009-C Shared kernel model-input declaration owner amendment

> 把accepted runtime-zero Model input types的物理owner迁至kernel；ITEM-03继续拥有语义，ITEM-05后继只消费唯一声明。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-009-C` |
| Design anchor / revision | `shared-kernel-model-input-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 唯一前置 | `WO-ITEM-03-009-A/B` 已 `done/accepted` |
| 直接消费者 | `WO-ITEM-05-006-C`（唯一implementation owner）、ITEM-01 WO-007 architecture gate |

## 1. 功能与目标

冻结`packages/sdk/src/kernel/model-input.ts`为三个accepted declarations的新物理owner，并把原子迁移委托给`WO-ITEM-05-006-C`。本WO是docs-only owner correction，不提前创建kernel source、不删除旧source，避免shared worktree出现broken consumer窗口。

## 2. 必要背景与系统边界

ITEM-05 Function Domain当前从Model Domain type-import，scanner正确拒绝cross-domain Domain。复制type会产生第二owner；给scanner加type-only例外会破坏规则。Kernel是唯一中性依赖方向。旧source删除与两个Function imports切换必须原子完成；若本WO单独执行原三文件，会在后继开始前破坏current consumers，因此产品allowlist必须为空。

非目标：不加runtime validator/codec/public export；不改ExactRef；不实现ModelCall/structured output；不保留旧路径re-export shim。

## 3. 架构位置与调用链

```text
kernel/identity.ts → kernel/model-input.ts
                       ↑             ↑
          model consumers       function consumers（后继）
```

## 4. 技术逻辑

- declarations AST shape与accepted 009-A/B exact相同，只改变物理路径。
- source只type-import`ExactRef`，无runtime emission/value export/I/O。
- `WO-ITEM-05-006-C`的shared exact union必须同时创建kernel source、更新compile-time test、删除旧owner并切换两个Function consumers；任何partial state均不验收。

## 5. Contract

### CTR-ITEM-03-001

- **Surface：** internal shared-kernel named type owner；无package public/runtime export。
- **输入 / 输出：** accepted role/part/StructuredMode union完全等价。
- **稳定错误：** 无runtime错误；invalid literals由strict gate拒绝。
- **Mock / 消费方：** compile-time declaration test、ITEM-05 Product Function/PromptBuilder。
- **版本：** owner amendment `1`；declaration schema不变。

## 6. 行为与边界

本WO产品write allowlist为空。Delegated implementation exact union逐字冻结为：

```text
packages/sdk/src/kernel/model-input.ts
packages/sdk/src/model/domain/model-input.ts
packages/sdk/test/item-03/model-input-declaration.test.ts
packages/sdk/src/function/domain/prompt-builder.ts
packages/sdk/src/function/domain/product-function.ts
```

该union只由`WO-ITEM-05-006-C`串行执行。旧source必须删除；禁止re-export、barrel、public/package/API改动或runtime code。

## 7. 验收

本docs-only correction验收：`node scripts/check-docs.mjs`、本页九章/Contract parser、scoped `git diff --check`通过；delegated exact union与`WO-ITEM-05-006-C`逐字一致。产品strict/owner/architecture/diff gates全部由006-C运行。

## 8. 失败与恢复

任何执行者不得按旧三文件切片写产品。若delegated union或consumer inventory漂移，006-C保持零产品diff并回到本owner review；不得留broken shared tree。

## 9. 开工顺序

本页docs-only accepted后，`WO-ITEM-05-006-C`获得唯一串行implementation ownership；它必须一次性完成exact union并运行全部产品gates。
