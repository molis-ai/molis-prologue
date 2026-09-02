# WO-ITEM-14-006-A 只读 file builtin（无 write / execute）

> 本页是 ACT-ITEM-14-006 的 **006-A** 唯一开工入口。实现者只读本页、CTR-ITEM-14-015、CTR-ITEM-14-007 的 `read-file` / `search-files` 行、以及第 3.1 节 listed source。不得从 WO-006 整页、14-004～011、ITEM-13 patch/command 或 Adeptify executor 补猜 write/edit/command/script。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-006` 切片 `14-006-A` / `CTR-ITEM-14-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | T-04b/T-05 的只读子集；BEH-ITEM-14-002 的 schema-invalid / Policy 投影；BEH-ITEM-14-007 的无 path/callback。**不覆盖** write/edit/command/script、broker execute、checkpoint |
| 已完成前置 | `WO-ITEM-14-001` / `002` / `003`（003-A）`done/accepted`。`WO-ITEM-13-001` / `002` / `003` / `010` `done/accepted`。`WO-ITEM-12-002` `done/accepted` |
| 直接后继 | 006 整页仍 blocked。write/edit 等 13-004 + 16 + 10-002。不得把 006 / 13-004 / 12-005 / 10-002 标 ready |
| 迁移分类 | `借鉴`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 13-003 FileReadPort 四方法 | **closed** |
| `02` 14-001/002/003-A registry/broker | **closed**；本刀不改它们 |
| `03` 12-005 sandbox Host | **N/A**（与 13-003 同口径：`sandboxLeaseRef` 只 own-key，Port 内 `assert_active` + `assert_path`） |
| `04` 13-004 / 10-002 / write/command | **out of scope** |
| `05` 本刀 CTR-015 | **closed**（本轮写入） |

**最终验收：`ACCEPT`。** focused 16/16；001/002/003-A 回归 23/23；13-003 file-read 6/6；allowlist tsc 0；write-owner `scan=clean`。主 Session scoped self-review Blocker/P1=`0/0`。006 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 write/edit/command/script。不得把 006 / 13-004 / 12-005 / 10-002 标 ready。

## 1. 功能与目标

给已验收的 `FileReadPort` 两份 source-internal 薄 builtin：`read-file` 只调 `readText`；`search-files` 按 `mode` 调 `list` / `find` / `grep`。测试注入 scripted Port，零真实写盘、零 Host command。

用户结果：合法闭集输入恰好一次对应 Port 调用并得到 frozen 页/正文；畸形输入 `TOOL_INPUT_INVALID` 且 Port=0；Port 的 `FILE_*` / `PATH_*` / `ROOT_*` 原样抛出。

### 1.1 非目标

`write-file` / `edit-file` / `run-command` / `script` / `web-fetch`；`preparePatch` / `commitPatch`；broker `execute` / fence / Effect persist / observation / ResultResource；第五 Host command；13-004 secret-scan；12-005 整页；`@prologue/sdk/tool`；改 001/002/003 产品文件。

## 2. 必要背景与系统边界

X-03：ITEM-13 拥有 FilePort；ITEM-14 拥有 `tool/adapters/builtin/**`。13-003 已冻四只读方法与 closed parse。12-005 不必等待：lease 只 own-key，Policy/path 仍在 Port 内。

Adeptify 合并 search 不得收回四方法。本刀 `search-files` 必须显式 `mode`，list 禁止 `query`，grep 只匹配正文。

## 3. 架构位置与调用链

```text
createReadFileBuiltin({ files })
  → parseReadTextInput(input)
  → files.readText(parsed)

createSearchFilesBuiltin({ files })
  → strip `mode` ∈ {list,find,grep}
  → parseList/Find/GrepFilesInput(rest)
  → files.list|find|grep(parsed)
```

Adapter 不 import `policy/**`、`host/**`、`tool/application/**`。fingerprint 复算已在 13-003 parser。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 13-003 | `agent/ports/file-port.ts`、`file-port-input.ts` | `FileReadPort` + 四个 `parse*` |
| 14-001 | `tool/domain/tool-manifest.ts` | 只读 `safe_read` 字面；不改 decode |
| kernel | `kernel/identity.ts` | type-only `ExactRef` |

路径漂移则零产品写入并 `contract_review_required`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/plan.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-006.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-006-A.md
packages/sdk/src/tool/adapters/builtin/read-file.ts
packages/sdk/src/tool/adapters/builtin/search-files.ts
packages/sdk/test/fixtures/item-14/builtin-read.v1.json
packages/sdk/test/item-14/p0/builtin-read.test.ts
```

禁止改 001/002/003 七+四+四文件、ITEM-13 Port/parser/Host、`crates/**`、`public/**`、006 整页页首。

| 文件 | 职责 |
|---|---|
| `read-file.ts` | `createReadFileBuiltin`；`builtinId="read-file"`；`effectClass="safe_read"` |
| `search-files.ts` | `createSearchFilesBuiltin`；`builtinId="search-files"`；同一 `effectClass` |
| fixture/test | `FX-ITEM-14-009`；scripted `FileReadPort` |

Factory 闭集键仅 `files`。`files` 必须具备四个 function own-key；允许超集（完整 FilePort），但本刀永不调用 `preparePatch` / `commitPatch`。

`search-files` 输入 = FilePort 闭集 **外加** required `mode`。strip `mode` 后交给对应 `parse*`。`mode="list"` 且 rest 含 `query` → parse 失败 → `TOOL_INPUT_INVALID`，Port=0。

Adapter 本地只抛 `TOOL_INPUT_INVALID`（frozen POJO，`name="ToolBuiltinError"`）。Port 错误不改写。

## 5. Contract

### CTR-ITEM-14-015

**Surface：** `createReadFileBuiltin` / `createSearchFilesBuiltin`。无 public export。无 Host command。

**输入 / 输出：** factory `{ files: FileReadPort }` → frozen `{ builtinId, effectClass, invoke }`。`read-file.invoke` 输入 = `ReadTextInput`，输出 = `BoundedText`。`search-files.invoke` 输入 = `{ mode:"list"|"find"|"grep" } ∪` 对应 FilePort 输入，输出 = `OpaquePathPage` 或 `GrepResultPage`。全部 deep-frozen。

**稳定错误：** adapter 形状/mode/parse 失败 = `TOOL_INPUT_INVALID`，Port 调用次数 = 0。FilePort 码原样抛出。无新码。

**Mock / 消费方：** focused test 注入 scripted `FileReadPort`。后继 broker execute。Memory/scripted ≠ Host 安全。

**版本：** `1` / fixture `FX-ITEM-14-009`。把 write/command 放进本切片、合并 Adeptify search、或把 006 整页标 ready，均须 review。

## 6. 行为与边界

适用 BEH-002 的 invalid=0 Port；BEH-007 的 error/output 无绝对路径、callback、secret。N/A：execute、checkpoint、fence、ResultResource。源码标识符不得出现 `createWriteFile` / `createEditFile` / `createRunCommand` / `createScriptBuiltin` / `preparePatch` / `commitPatch`。无 `Date` / `fs` / `fetch`。

## 7. 验收

`builtin-read.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-14-009",contractVersion:1,cases:[...]}`。每行 `{id,operation,input,expected}`。`expected` 只冻 `code` 或 `kind` 与 `calls`。禁止手写 fingerprint hex；测试用 `fingerprintPolicyTarget` 填 `targetFingerprint`。

| id | operation | expected |
|---|---|---|
| `read-ok` | read-file | `kind=text`；`readText=1` 其余 0 |
| `list-ok` | search-files `mode=list` | page；`list=1` 其余 0 |
| `find-ok` | search-files `mode=find` | page；`find=1` 其余 0 |
| `grep-ok` | search-files `mode=grep` | grep page；`grep=1` 其余 0 |
| `read-empty-segments` | read-file 空段 | `TOOL_INPUT_INVALID`；Port=0 |
| `list-with-query` | list + query | `TOOL_INPUT_INVALID`；Port=0 |
| `find-without-query` | find 无 query | `TOOL_INPUT_INVALID`；Port=0 |
| `unknown-mode` | `mode=search` | `TOOL_INPUT_INVALID`；Port=0 |
| `extra-key` | 多一个键 | `TOOL_INPUT_INVALID`；Port=0 |
| `fingerprint-mismatch` | 坏 digest | `TOOL_INPUT_INVALID`；Port=0 |
| `file-policy-denied` | scripted `FILE_POLICY_DENIED` | 原码；对应方法=1 |
| `factory-missing-files` | factory 无 `files` | `TOOL_INPUT_INVALID` |

hostile：Array/object getter trap 调用=0。error/output JSON 扫绝对路径 / `callback` / `execute` =0。并发：同 input 两次 invoke，call count=2（无 memo）。

`cwd=/Users/yijunwang/code/prologue`，`CI=1,NO_COLOR=1`，exit `0`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-read.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/manifest-attachment.test.ts packages/sdk/test/item-14/p0/tool-registry-catalog.test.ts packages/sdk/test/item-14/p0/tool-broker-prepare.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/tool/adapters/builtin/read-file.ts packages/sdk/src/tool/adapters/builtin/search-files.ts packages/sdk/test/item-14/p0/builtin-read.test.ts
git diff --check -- packages/sdk/src/tool/adapters/builtin/read-file.ts packages/sdk/src/tool/adapters/builtin/search-files.ts packages/sdk/test/fixtures/item-14/builtin-read.v1.json packages/sdk/test/item-14/p0/builtin-read.test.ts
```

DoD：仅本切片文件；Port 调用与 `mode` 一一对应；write/command/Host=0；006 整页仍 `incomplete/blocked`；review Blocker/P1=0。

## 8. 失败与恢复

无 durable 状态。验证失败只在本切片文件内修。需要 write、execute、fence、Host command，或把 006/13-004/12-005/10-002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写两 adapter + fixture + focused test。
3. 跑 §7。
4. 不得改 006 整页页首。
