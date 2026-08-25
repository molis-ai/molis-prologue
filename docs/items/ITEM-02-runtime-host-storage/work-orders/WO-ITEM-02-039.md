# WO-ITEM-02-039 SecretIngress Kernel core type owner

> 把 ITEM-02 唯一拥有、runtime-zero 的 `SecretIngress` declaration 从 Host composition contract 归入 Kernel core，让 Host 与 module-local core 消费同一类型 owner；不改变任何 secret shape、身份、copy、zeroize 或 Host 行为。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-039` / `CTR-ITEM-02-005`（owner correction） |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级review `Blocker/P1/P2 = 0/0/0` |
| 直接前置 | `WO-ITEM-02-035`、`WO-ITEM-06-011` 均 `done/accepted` |
| 迁移分类 | `机械归位`；vendor copy=`0` |
| 风险 / 完成等级 | `A`：secret type owner与跨层安全边界；runtime/public成熟度不变 |

## 1. 功能与目标

当前 `SecretIngress { readonly plaintext: Uint8Array }` 由 ITEM-02 唯一拥有，但物理声明位于 `host/contract.ts`。新的 module-core 规则禁止 Model core 反向依赖 Host；在 Model 再声明同构类型又会产生第二 owner。本 WO 只移动唯一 declaration：ITEM owner仍为 ITEM-02，物理 source改为 `kernel/core/domain/secret-ingress.ts`，Host SecureContent Port与Model Credential同时从Kernel core消费。

非目标：不改SecretIngress名字、字段、readonly、字节边界、对象/Uint8Array身份、validation、copy/zeroize、transport/native命令、public package/API Report；不新增Model-owned structural alias。Application现有从`CredentialHostPort`参数派生的`CredentialSecretIngress` helper不是结构owner并允许原样保留；不保留Host旧路径type re-export，不实现03-032或03-029。

## 2. 必要背景与系统边界

CTR-ITEM-02-005与CTR-ITEM-03-002均要求全仓只有一个SecretIngress owner。Kernel core是Host与各module core都可正向依赖的稳定类型层；该类型没有I/O或Host capability语义，迁移后仍由ITEM-02 Contract约束。`host/contract.ts`继续拥有`SecureContentHostPort`和全部Host执行语义，只import该共享type。

## 3. 架构位置与调用链

```text
kernel/core/domain/secret-ingress.ts  # 唯一 declaration，runtime zero
          ↑                   ↑
host/contract.ts              model Credential Port/Application
          ↓                   ↓
SecureContent Host      credential-host-tauri adapter
```

所有旧 consumer 在同一切片换向；`host/contract.ts` 不re-export `SecretIngress`，避免第二可依赖路径。

## 4. 技术逻辑

新文件只声明并导出：

```ts
export interface SecretIngress {
  readonly plaintext: Uint8Array;
}
```

`kernel/core/index.ts`使用named type export。`host/contract.ts`删除本地interface并type-only import；SecureContent method签名逐字符保持 `secret: SecretIngress`。Model当前Credential Port、adapter以及ITEM-02/03 direct tests全部改为Kernel core import。不得新增validator、wrapper、constructor、brand、clone、cast helper或runtime value。

## 5. Contract

### CTR-ITEM-02-005

- **Surface：** 唯一source-level `SecretIngress` declaration从Host contract移到Kernel core并由core index named type export；`SecureContentHostPort`方法与Credential public input仍引用同一named type。
- **输入 / 输出：** exact `{ readonly plaintext: Uint8Array }`；无string/base64/path/env alias，无plaintext output。
- **稳定错误：** 本WO无runtime行为；既有Host/Model validator错误码与调用数完全不变。
- **Mock / 消费方：** production SecureContent Host、Credential Host adapter、Credential Application及ITEM-02/03 direct tests。
- **版本：** schema/protocol/package SemVer均不变；只纠正物理type owner。

## 6. 行为与边界

迁移前后TypeScript双向assignability成立，emit runtime bytes为零。Credential working-copy与Host transport-copy的既有边界不动；adapter传入Host的secret外层对象与`Uint8Array`身份断言继续通过。Host/file/network/storage无新增调用，日志/error/fixture无secret正文。

## 7. 验收

Allowlist：

```text
packages/sdk/src/kernel/core/domain/secret-ingress.ts
packages/sdk/src/kernel/core/index.ts
packages/sdk/src/host/contract.ts
packages/sdk/src/model/ports/credential-host.ts
packages/sdk/src/model/adapters/credential-host-tauri.ts
packages/sdk/test/item-02/secure-content.contract.test.ts
packages/sdk/test/item-02/shared-kernel-type-owner.test.ts
packages/sdk/test/item-03/credential-admin.test.ts
packages/sdk/test/item-03/credential-host.test.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
docs/product/architecture.md
docs/items/ITEM-02-runtime-host-storage/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-039.md
docs/items/ITEM-03-model-credential-usage/{plan.md,contract.md,behavior.md}
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-032.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/secure-content.contract.test.ts packages/sdk/test/item-02/shared-kernel-type-owner.test.ts packages/sdk/test/item-03/credential-admin.test.ts packages/sdk/test/item-03/credential-host.test.ts packages/sdk/test/item-03/model-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

DoD：全仓名为`SecretIngress`的declaration恰好一个且位于Kernel core；Host旧declaration/re-export、Model重复`{plaintext:Uint8Array}`结构声明和名为`SecretIngress`的alias为零；从Port参数派生的既有helper不算第二owner；Kernel core无Host/Model依赖；Host/Model method/input type identity双向成立；runtime value/export为零；credential object/bytes identity、copy/zeroize与secret scan回归通过；fresh A级review Blocker/P1为零。

## 8. 失败与恢复

若API Report改变、declaration emit出runtime、任何consumer必须保留Host旧re-export、或身份/copy/zeroize测试漂移，立即停止并回到Contract。回滚只恢复type owner路径，不改Host/Model运行时实现。

## 9. 开工顺序

1. 固定API与SecretIngress唯一owner基线；2. 建Kernel core type owner/index export；3. 原子更新Host/Model/tests并删除Host declaration；4. 更新current Item/architecture事实；5. 跑focused/strict/architecture/API/docs/diff；6. fresh A级review；7. 主Session验收checkpoint后把03-032执行状态改ready。

## 10. 验收结果

唯一declaration已归位Kernel core，Host无local declaration/re-export，Host/Model三处production consumer均type-only指向Kernel core，runtime emit与API digest不变。Focused `5 files / 96 tests`、strict TypeScript、architecture、API baseline、docs与diff均通过；fresh A级review最终`Blocker/P1/P2=0/0/0`。`model-core-boundary.test.ts`同时补回accepted WO-ITEM-03-030已存在的`validateCanonicalModelResult` export期望，只修正pre-existing stale test，不改production/API。03-032的type-owner前置现已关闭。
