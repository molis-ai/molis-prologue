# Prologue Requirements Traceability 机器审计

> 本文件是 [`traceability-manifest.yaml`](./traceability-manifest.yaml) 的人类可读投影，不是第二份状态源。机器判定、逐行映射、source digest、Work Order revision、validation/evidence ref 与 release verdict 均以 manifest 为唯一真相源；本报告与 manifest 冲突时，以 manifest 为准并重新生成本报告。

## 1. 审计结论

固定点已形成完整的设计到执行单元链路：`Requirement → primary/consumer Item → exact CTR → exact BEH → exact Work Order@revision → validation/evidence refs → release gate`。当前设计追踪没有缺 owner、缺 Contract、缺 Behavior、缺 exact Work Order、来源漂移、优先级错配、发布目标错配、过期 predecessor 或依赖环。

这不是实现完成声明。388 个 Work Order 全部仍为 `draft`，406 条链路的 evidence 全部为 `missing`，因此 193 个 P0 的通过数为 0。当前 release verdict 为 `blocked-decision`，同时还受 accepted implementation evidence 与 `gpt-5.6-luna/max` capability 阻塞。

| 维度 | 当前固定点 |
|---|---:|
| §5 functional requirements | 279 |
| 优先级 | P0 193 / P1 74 / P2 12 |
| Goals / Non-goals | 10 / 9 |
| Security / Acceptance Criteria | 15 / 26 |
| Decisions | 13（1 confirmed / 12 unconfirmed） |
| Item 文档 | 90（30 个 Item × plan/contract/behavior） |
| Actions / Work Orders | 346 / 388 |
| Trace links | 406 |
| Evidence Manifests | 0 |
| P0 pass | 0 / 193 |
| Release verdict | `blocked-decision` |

Work Order 按交付优先级分布为 governance 12、P0 258、P1 96、P2 22；全部是 `draft` 且 evidence state 为 `missing`。406 条 link 中 functional 353、goal 10、security 15、acceptance 28；owner role 为 primary 351、composite 41、consumer 14。一个 requirement 可以因多 CTR/BEH 或显式 consumer gate 产生多条 link，因此 link 数不等于 requirement 数。

## 2. Gap 分类

编译器在固定 source snapshot 上完成解析和语义校验。禁止进入最终 manifest 的 gap 均为 0：

| Gap 类别 | 数量 | 判定 |
|---|---:|---|
| 设计语义/primary owner 不明确 | 0 | PASS |
| 缺 exact CTR / BEH | 0 | PASS |
| 缺 exact Work Order | 0 | PASS |
| consumer-only 未显式建链 | 0 | PASS |
| source snapshot / digest drift | 0 | PASS |
| priority mismatch | 0 | PASS |
| release-target mismatch | 0 | PASS |
| predecessor stale / missing | 0 | PASS（648 refs） |
| predecessor cycles | 0 | PASS |

manifest 只保留两个真实、聚合后的阻塞 gap：

1. `missing-evidence` × 1：所有 Work Order 仍为 draft，所有 validation/evidence state 为 missing；没有 requirement 可以标记为 pass。
2. `decision` × 1：D-01、D-02、D-03、D-05～D-13 共 12 个决策尚未确认；D-04 已确认。

`gpt-5.6-luna/max` 未完成 capability preflight 记录在 `release.blockingCapabilityIds`，不是伪装成已分发或已实现的 evidence gap。P0 fail-closed：缺 accepted evidence 时保持 0/193，不以 draft Work Order、mock success 或设计文档代替实现证据。

## 3. 关键聚合与跨 Item Gate

- `G1` 与 `AC-2` 使用 `aggregate-all-P0-links`：必须同时满足全部 193 个 P0 的 required links、accepted evidence、ITEM-01 public API report、测试、文档和 package gate。
- `AC-5` 固定到 ITEM-01 / CTR-ITEM-01-008 / BEH-ITEM-01-015 / WO-ITEM-01-013。
- `AC-13` 以 ITEM-06 为 primary、ITEM-01 为 consumer；`AC-24` 以 ITEM-01 为 primary、ITEM-30 为 consumer，均要求所有 required links 关闭。
- `MIG-05` 同时绑定 ITEM-21 与 ITEM-30，并投影到 M6/M8；`MIG-06` 同时绑定 ITEM-04、ITEM-13 与 ITEM-30，并投影到 M2/M3/M8。manifest 不允许用一个较早 milestone 覆盖后续 migration gate。
- `KIT-*`、`A-35`、`SYNC-01` 等跨 Item requirement 均保留显式 primary/consumer 行；不通过 prefix、范围或字符串提及制造覆盖。

每条 link 的稳定主键是五元组：

```text
requirementId::ownerItem::ctrId::behId::workOrderId
```

这允许同一 requirement 在同一 Item 下由不同 CTR/BEH/Work Order 分别举证，同时禁止 broad Work Order coverage 被自动拼接为 exact tuple。

## 4. Nexus 248 closure

Nexus capability mine 以 [`../migration/nexus-feature-disposition.yaml`](../migration/nexus-feature-disposition.yaml) 为封闭清单。manifest 验证 exact `NX-*` feature 总数为 248，并固定 index/file digest：

```text
sha256:42e25aa1d645dfe27ada703f94e52bd14cb1fc805b9b27f4cddf38c4ed12e08e
```

`MIG-07` 与 `AC-23` 均绑定该 exact digest、ITEM-30、CTR-ITEM-30-005、BEH-ITEM-30-003 与 WO-ITEM-30-003。这里的 closure 表示 248 个 feature 的设计处置与追踪清单闭合，不表示 vendor/reshape/app-owned/drop 的实现证据已经 accepted；实现关闭仍受 `missing-evidence` 阻塞。

## 5. 固定 source snapshot

| Source | 固定值 |
|---|---|
| requirements | `sha256:44e977a0fb9bfc5006815a67be6f6b1b72317e1353a96d735ef184b50df3606a` |
| architecture | `sha256:ea02a2d418ba5e049e4ea89f2457f53c24b118344c7f01bae2698cf0fd0f6ea2` |
| delivery SSOT | `sha256:7530318be570a00753046c31adf3376b2645c6768b1cdaefe4a8b3d7be922545` |
| traceability schema | `sha256:48eb245cfa11eef29d2ccf8d00e1db461165c78d88379777ebd4f11298377f97` |
| compiler | `sha256:5e28a68c06b136931710fb2bcc1bc5f44c7ca56e3d964a3427cea7461121857d` |
| 90 Item docs set | `sha256:c851b8c64853b4170043ed7eff8b5469828eadea3ee533f3234479b95990718c` |
| 388 Work Orders set | `sha256:3f83bb7b525b5878185079fb53f16210772494cadd2da6e33ef694c0d7fc8b02` |
| evidence manifest set（0 files） | `sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| traceability manifest | `sha256:c4a6e41d327852ae9007a179303abd6ef1a216d6e6a2842e0b8414d383f04e44` |

集合 digest 按 manifest 的 `canonicalization` 规则计算，不能用目录 mtime、glob 的平台顺序或手工拼接代替。

## 6. 可复现验证

在仓库根目录运行：

```bash
ruby -c docs/coverage/generate-traceability.rb
ruby docs/coverage/generate-traceability.rb --check

npm exec --yes --package=ajv-cli@5 -- ajv validate \
  --spec=draft2020 \
  --strict=true \
  -s docs/development/schemas/traceability-manifest.schema.json \
  -d docs/coverage/traceability-manifest.yaml

ruby docs/coverage/generate-traceability.rb > /tmp/prologue-traceability-a.yaml
ruby docs/coverage/generate-traceability.rb > /tmp/prologue-traceability-b.yaml
cmp -s docs/coverage/traceability-manifest.yaml /tmp/prologue-traceability-a.yaml
cmp -s /tmp/prologue-traceability-a.yaml /tmp/prologue-traceability-b.yaml
shasum -a 256 docs/coverage/traceability-manifest.yaml \
  /tmp/prologue-traceability-a.yaml \
  /tmp/prologue-traceability-b.yaml
```

固定点验证结果：manifest 通过 JSON Schema Draft 2020-12 strict validation；连续两次编译与仓库文件 byte-identical，三者 digest 均为 `c4a6e41d327852ae9007a179303abd6ef1a216d6e6a2842e0b8414d383f04e44`。

后续新增/修改 requirement、Item Contract/Behavior、Work Order revision、Decision 或 Evidence Manifest 后，必须重跑编译器并提交新的 manifest；不得手工只改本 audit 来宣称追踪状态变化。
