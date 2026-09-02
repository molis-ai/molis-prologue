# WO-ITEM-03-005-B Credential layer / Admin Port owner correction

> Accepted Credential 业务语义不变。本 correction 只让 Application 通过同域 Port 消费 Admin，并把 secret-bearing command 与内存清零逻辑从 Domain 收回 Application，关闭 architecture layer violation。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-005-B` |
| Design anchor / revision | `credential-layer-owner-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 唯一前置 | `WO-ITEM-03-005` 已 `done/accepted` |
| 直接消费者 | `WO-ITEM-03-007-A`、ITEM-01 WO-007 architecture gate |

## 1. 功能与目标

创建 `model/ports/credential-admin.ts` 作为 `CredentialAdminRegistration` 的唯一声明 owner；composition 和 Credential Application共同消费该 Port。Domain 删除 Host `SecretIngress` 依赖与 secret-bearing command/helper；Application 由现有 `CredentialHostPort.writeSecret` 参数派生同一 secret type，并继续执行 validate/copy/finally-zeroize。

## 2. 必要背景与系统边界

Current scanner 将 `model/admin-registration.ts` 分类为 composition `other`，Application direct import违反层级；`model/domain/credential.ts` direct import Host也违反Domain规则。Host Contract、SecureContent wire、Credential状态机、24-case fixture、Admin ledger与public shape均已accepted，不得改变。

非目标：不移动 Host `SecretIngress` owner；不新增secret alias/codec/cache；不改ITEM-02/06；不新增public export或兼容shim。

## 3. 架构位置与调用链

```text
kernel identity/admin types
→ model/ports/credential-admin.ts
→ model/admin-registration.ts
→ model/application/credential-admin.ts
→ model/domain/credential.ts
```

## 4. 技术逻辑

- Port完整保留create/update/delete/get/list exact signatures；声明从composition物理迁移，原处删除且不re-export。
- Application的`CredentialCreateInput`/`CredentialReplaceInput`与secret helper只在Application拥有；`secret` type从`CredentialHostPort["writeSecret"]`输入派生，不复制Host declaration。
- Domain继续拥有credential definition/phase/snapshot/receipt/error/ref/digest；不得import Host、Ports或Application。
- 现有secret buffer identity、working copy、finally zeroize、Host call顺序、same-key recovery与error projection语义等价。

## 5. Contract

### CTR-ITEM-03-002

- **Surface：** internal Credential Admin Port唯一位于`model/ports/credential-admin.ts`；public/runtime surface不变。
- **输入 / 输出：** Credential command与receipt字段、Host SecretIngress identity和Admin signatures不变。
- **稳定错误：** Credential/Admin/Runtime error code、priority、retry/recovery不变。
- **Mock / 消费方：** accepted Credential focused tests、registration composition、ITEM-01 architecture scanner。
- **版本：** source-owner correction `1`；Credential protocol/fixture版本不变。

## 6. 行为与边界

Exact write allowlist：

```text
packages/sdk/src/model/ports/credential-admin.ts
packages/sdk/src/model/admin-registration.ts
packages/sdk/src/model/application/credential-admin.ts
packages/sdk/src/model/domain/credential.ts
packages/sdk/test/item-03/credential-admin.test.ts
```

禁止改Host/Function/ITEM06/public/package/lock/docs/status；禁止复制SecretIngress或保留旧Port declaration。Proxy/error/secret scan、24 cases、restart/CAS/zeroize必须原样通过。

## 7. 验收

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/credential-admin.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/ports/credential-admin.ts","packages/sdk/src/model/admin-registration.ts","packages/sdk/src/model/application/credential-admin.ts","packages/sdk/src/model/domain/credential.ts","packages/sdk/test/item-03/credential-admin.test.ts"]
```

```json
["node","scripts/check-architecture.mjs","--verify-only"]
```

```json
["git","diff","--check","--","packages/sdk/src/model/ports/credential-admin.ts","packages/sdk/src/model/admin-registration.ts","packages/sdk/src/model/application/credential-admin.ts","packages/sdk/src/model/domain/credential.ts","packages/sdk/test/item-03/credential-admin.test.ts"]
```

DoD：focused、strict、scoped diff通过；该WO对应两个finding消失；Port唯一；Domain无Host edge；无行为/API/secret语义漂移。

## 8. 失败与恢复

若派生type无法保持exact input或helper迁移触发public/API变化，保持产品diff为0并回owner review；不得在Domain复制SecretIngress或通过type alias隐藏Host edge。中断没有durable state。

## 9. 开工顺序

先建立旧layer edge红灯；迁移Port declaration，再迁移Application secret command/helper，最后删除Domain edge；跑四门并独立review。accepted后才执行共享`admin-registration.ts`的007-A。

Final acceptance：`ACCEPT`；Blocker/P1/P2=`0/0/0`。Focused `24/24`、strict、scoped architecture、diff均绿；nested plaintext revoked Proxy/hostile constructor也稳定投影`CREDENTIAL_INVALID`，Domain无Host edge，secret copy/finally-zeroize与registration oracle保持。
