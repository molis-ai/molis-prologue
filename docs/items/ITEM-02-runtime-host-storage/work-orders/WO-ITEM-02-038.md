# WO-ITEM-02-038 Published-head read relation seam

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-038` / `CTR-ITEM-02-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：focused/integration/all-targets与architecture/API/docs/diff通过；fresh A级review Blocker/P1/P2=`0/0/0` |
| 直接前置 | `WO-ITEM-02-013/014/036` 均 `done/accepted` |
| 风险 / review | `A`；013 canonical head是published relation的单一目录权威，错误读取会把半发布状态暴露给04-024 |
| 迁移分类 | `适配复用`：复用013现有reserved kind、HeadValue codec、Atomic reader与read transaction，不创建第二decoder或SQL owner |

## 1. 功能与目标

为后继`WO-ITEM-04-024`增加唯一crate-private published-head只读关系验证seam。它必须在调用方已有的同一个`StorageReadSession`内验证：canonical head确实存在、未删除、revision/codec/version/value/valueDigest完整，并且解码后的resource、Session、manifest digest、initial retention与调用方期待逐字段一致。

本WO只补013 owner缺失的read assert能力，不实现ResultResource Store，不读取ITEM-04表，不修改public/Host/JS/API，也不改变013既有write/fence/use/purge行为。04-024不得复制HEAD codec、reserved Atomic kind或SQL；只有本WO accepted后才能继续整合published完整关系。

## 2. 必要背景与系统边界

013已拥有published-head的canonical write codec、CAS、idempotency和Atomic row；02-036只增加同一write transaction helper。当前没有能在foreign owner的read transaction内证明exact head relation的owner seam，04-024 candidate因此只验证自身manifest/control/authority，可能在013 head缺失或漂移时仍公开published metadata。

唯一修复位置是`crates/prologue-storage/src/resource_reference.rs`。helper消费`StorageReadSession`，复用现有private reader与`HeadValue` canonical encode/decode；不开放raw transaction、row、bytes或decoded value，不启动nested transaction，也不返回可被其他模块当第二事实源的snapshot。

## 3. 架构位置与调用链

```text
ITEM-04 published relation verifier
→ StorageTransactionHandle.read
→ StorageReadSession                       # existing owner-bound snapshot
→ verify_published_head_in_read_session    # this WO / ITEM-02 owner
→ existing Atomic reader + HEAD codec
→ Ok(()) | stable StorageError
```

04-024在同一read snapshot内继续验证ITEM-04 manifest/current control、014 active authority与必要content/index关系；本helper只证明013 head，不读取或推断外国表。

## 4. 技术逻辑

新增crate-private input：

```rust
pub(crate) struct PublishedHeadReadRelation<'a> {
    pub resource_id: &'a str,
    pub resource_revision: u32,
    pub session_kind: &'a str,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub manifest_digest: &'a str,
    pub retention: &'a RetentionDto,
}

pub(crate) fn verify_published_head_in_read_session(
    session: &StorageReadSession<'_>,
    relation: PublishedHeadReadRelation<'_>,
) -> Result<(), StorageError>;
```

先用013既有grammar校验caller relation，再以`(owner_digest, RESERVED_RESOURCE_HEAD_KIND, resource_id)`读取同一Atomic row。验证row revision等于resource revision、codec/version精确为HEAD v1、`deleted=false`、value与valueDigest同时存在且digest匹配；closed decode后逐字段比较resource revision、Session exact ref、manifest digest与initial retention，再canonical re-encode并要求byte/digest逐字一致。任何既有published relation的缺行、半行、noncanonical bytes或漂移均不得返回部分值。

### 文件范围

允许修改：

```text
crates/prologue-storage/src/resource_reference.rs
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-038.md
```

禁止修改`lib.rs`、Atomic/transaction/schema/014 authority、ITEM-04产品代码、Host/Tauri/TS、Cargo/lock、public/API或既有013 write wrapper。unit test留在`resource_reference.rs`，不为测试扩export。

## 5. Contract

### CTR-ITEM-02-026

- **Surface：** 上述两个crate-private Rust symbol；不进入`prologue-storage` public API、`PrologueHost`、JS package或API Report。
- **输入 / 输出：** owner来自`StorageReadSession`；合法exact relation返回`Ok(())`，不返回head value/raw bytes/SQL。helper不得开启或提交transaction。
- **稳定错误：** caller字段grammar非法=`OptionsInvalid`；期待published但row absent/deleted、codec/version/revision/value/digest/canonical bytes或任一关系漂移=`ReconciliationRequired`；SQLite I/O=`Unavailable`。
- **Mock / 消费方：** source内unit oracle证明owner codec；唯一直接消费者为修订后的04-024 published relation verifier。Memory/JS Mock不新增同名能力。
- **版本：** source-internal relation seam `1`；改变HEAD codec、reserved kind、relation字段或错误分类必须回013 Contract review。

## 6. 行为与边界

exact head成功时effect=0，read transaction内其他验证可继续。missing/deleted/half/corrupt/noncanonical或任一resource/Session/revision/manifest/retention漂移均fail closed，错误不携带owner、resource、Session、bytes、digest或SQL。并发writer只能在read snapshot前或后提交，helper不得跨snapshot重读或拼接两个时刻；reopen继续从同一durable Atomic row验证。

## 7. 验收

source内unit tests至少覆盖exact success、reopen、missing、deleted、wrong row revision/codec/version/value digest、absent value/digest、malformed/noncanonical/extra-field HEAD bytes，以及resource revision、Session kind/id/revision、manifest digest、retention kind/expiry漂移。验证helper只使用传入`StorageReadSession`、不调用`SqliteStore::immediate/deferred`、不复制第二HEAD tag/codec/SQL。

```bash
cargo test --locked --manifest-path crates/Cargo.toml \
  -p prologue-storage --lib \
  resource_reference::tests::published_head_read_relation \
  -- --test-threads=1

cargo test --locked --manifest-path crates/Cargo.toml \
  -p prologue-storage --test resource_reference \
  -- --test-threads=1

cargo check --locked --manifest-path crates/Cargo.toml \
  -p prologue-storage --all-targets

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

fresh A级review只消费本WO、`resource_reference.rs` scoped diff与测试结果；Blocker/P1清零后accepted并单独checkpoint。

## 8. 失败与恢复

helper只读且没有durable effect；任一失败由04-024映射为published relation reconciliation并返回public manifest/plaintext exact 0。caller不能通过重试、换transaction或忽略013 head恢复为success；只能由owner reconciliation修复canonical facts。进程退出不产生partial state，restart从同一durable row重验。

## 9. 开工顺序

先冻结exact relation与错误矩阵，再在013 owner内复用现有private reader/codec实现helper和unit oracle；随后跑013 focused/all-targets、architecture/API/docs/diff与fresh A review。accepted后主Session单独checkpoint并把04-024恢复`ready/ready`。

### 停止线

若实现需要暴露raw transaction/HeadValue/Atomic row，修改HEAD codec或write语义，读取ITEM-04/014表，新增command/Port/API，或必须复制SQL/codec到04-024，立即停止并回Contract review。
