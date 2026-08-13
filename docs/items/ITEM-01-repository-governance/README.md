# ITEM-01-repository-governance

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Item 附属资料

- [Roadmap：里程碑、Item 依赖和状态](./roadmap.md)
- [Core Release Profile](./core-release-profile.yaml)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-01-001](./work-orders/WO-ITEM-01-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-01-002](./work-orders/WO-ITEM-01-002.md) | `ready` | `done` |
| 2A | [WO-ITEM-01-002-A](./work-orders/WO-ITEM-01-002-A.md) | `ready` | `done` |
| 3 | [WO-ITEM-01-003](./work-orders/WO-ITEM-01-003.md) | `ready` | `done` |
| 4 | [WO-ITEM-01-004](./work-orders/WO-ITEM-01-004.md) | `ready` | `done` |
| 4A | [WO-ITEM-01-004-A](./work-orders/WO-ITEM-01-004-A.md) | `ready` | `done` |
| 5 | [WO-ITEM-01-005](./work-orders/WO-ITEM-01-005.md) | `ready` | `done` |
| 6 | [WO-ITEM-01-006](./work-orders/WO-ITEM-01-006.md) | `ready` | `blocked` |
| 7 | [WO-ITEM-01-007](./work-orders/WO-ITEM-01-007.md) | `ready` | `blocked` |
| 8 | [WO-ITEM-01-008](./work-orders/WO-ITEM-01-008.md) | `ready` | `blocked` |
| 9 | [WO-ITEM-01-009](./work-orders/WO-ITEM-01-009.md) | `ready` | `blocked` |
| 10 | [WO-ITEM-01-010](./work-orders/WO-ITEM-01-010.md) | `ready` | `blocked` |
| 11 | [WO-ITEM-01-011](./work-orders/WO-ITEM-01-011.md) | `ready` | `done` |
| 12 | [WO-ITEM-01-012](./work-orders/WO-ITEM-01-012.md) | `ready` | `blocked` |
| 13 | [WO-ITEM-01-013](./work-orders/WO-ITEM-01-013.md) | `ready` | `blocked` |
| 14 | [WO-ITEM-01-014](./work-orders/WO-ITEM-01-014.md) | `ready` | `blocked` |
| 15 | [WO-ITEM-01-015](./work-orders/WO-ITEM-01-015.md) | `ready` | `blocked` |
| 16 | [WO-ITEM-01-016](./work-orders/WO-ITEM-01-016.md) | `ready` | `blocked` |

`WO-ITEM-01-001` 的 `bootstrap-anchor-v5` 与 `WO-ITEM-01-002` 的 `entrypoint-generation-v4` 均已完成实现，页内必跑命令和代码审查通过。WO-002 的 frozen 21-entry package truth、atomic emitter、current/foreign race、fault/crash、Proxy/redaction/path 与 environment decision oracle 均由当前代码和测试保留；generated wire `generatorContract` 仍为 v3。

`WO-ITEM-01-002-A` 是两份 governance test 的唯一 source-conformance amendment，现为 `done`：只移除 dependency-position nonliteral import，WO-001/002 各自的 focused、strict、source-conformance 与 zero-drift 回归均通过；它未改 production、scanner 或原行为。

`WO-ITEM-01-003` 的 `architecture-scanner-v2` revision 5 已 `done`：TypeScript 5.9.3 AST、五条 dependency rule、21-entry resolution-only 边界、canonical report/CLI、独立 rule-set digest 与 abort-fence mutation tests 均通过；production scan 为 48 sources / 2 manifests / 0 findings。

`WO-ITEM-01-004` revision 3 的 `api-surface-compat-v3` 已 `done`：current producer 自行签发两棵互异、never-reused 的 OS tmpdir 直属根，只有 emitter 根进入 current emitter；TypeScript 5.9.3 两阶段 closed graph、schema-2 report/compatibility/Markdown、18-case oracle 与 no-write direct validation 均通过，`P1=[]`、`unresolved=[]`。它已满足 WO-006/009 各自的 ACT-004 前置；两者仍分别等待 WO-005 以及 WO-005/006，不单独转为 ready。

`WO-ITEM-01-004-A` revision 2 已 `done`：唯一实现改动是 `api-report.test.ts`。Static-literal child runner 已补齐 closed descriptor/envelope、bounded recovery journal + unique token discovery、所有 child 结局的 strict `rm + lstat(ENOENT)`、raw/transport failure 脱敏 oracle，以及 string/number 各 fresh child 的 transitive projection；原18-case与API/architecture/package-integrity回归均通过，scanner/rule/fixture/Contract/Behavior未改。

`WO-ITEM-01-005` revision 3 已 `done`：真实 one-member gzip、USTAR/local-PAX、package/policy/VENDOR binding、四类 finding、完整 bounds、final read-window 与 canonical CLI 均已实现；22/22 cases、13 个 semantic mutants + 1 个 shallow-tar mutant、strict TypeScript、architecture、docs 与 scoped review 全部通过。最终复审额外关闭了 BOM、VENDOR HTML、错误对象注入脱敏、final reread 后 inode/path swap 和 PAX 负例真实性缺口，结论为 Blocker/P1/P2 均 0。WO-006/009仍须分别满足自身current设计与其他前置，不能仅凭本行`done`自动开工。

`WO-ITEM-01-011` revision 3 已 `done/accepted`：exact 四文件交付 15-row current all-unavailable registry、隔离的 synthetic preset/dependency/Host truth、30-row `FX-ITEM-01-009`、13 mutants 与三类独立 digest oracle；focused `34/34`、strict TypeScript、source/public boundary 和 scoped diff 均通过，fresh review Blocker/P1=`0/0`。唯一非阻塞 P2 是 truth 通过 source-internal resolver 复用 registry validation 的未来维护耦合，留作 later；本 WO 未激活领域 subpath，也未替代后继 ITEM-02 lifecycle 的 Runtime 拒绝与 effect 验收。

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。
