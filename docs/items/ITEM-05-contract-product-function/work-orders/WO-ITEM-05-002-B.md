# WO-ITEM-05-002-B Compiled JSON schema output provenance kernel owner

> 这是 accepted WO-ITEM-05-001/001-A/002-A 的 source-owner correction，也是 ITEM-27 `BLOCK-27-001-02` 的唯一前置切片。它交付 kernel-safe 的 compiled-output closed read 与 fingerprint 复算；不解释 keyword，不把 Function Domain 暴露给 AppData，也不复制 ITEM-03 caller-digest 自证。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-002-B` |
| Design anchor / version | `compiled-schema-output-provenance-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 7/7；review Blocker/P1=`0/0`。encoder-bytes oracle；无 Function Domain import。
| 优先级 / Milestone | `P0 architecture correction` / `M2` |
| 直接前置 | `WO-ITEM-05-001`、`WO-ITEM-05-001-A`、`WO-ITEM-05-002-A` 均 `done/accepted` |
| Contract / Behavior | `CTR-ITEM-05-014` / `BEH-ITEM-05-016` |
| 迁移分类 | `全新实现`；surface 借鉴 ITEM-27 Contract `1.0.0-draft.2` §0.1.8；禁止复制 ITEM-03 `parseCompiledJsonSchema`；vendor copy=`0` |

## 1. 功能与目标

`kernel/contract-schema.ts` 按 WO-001-A 只声明 `CompiledJsonSchemaV1`。`encodeCanonicalJsonValueV1` 只编码 JSON。`compileJsonSchemaV1` 在 Function Domain，AppData 不得 import。ITEM-03 `parseCompiledJsonSchema` 只闭形拷贝并信任 caller digest，禁止复制。

本任务交付唯一同步、无 I/O、descriptor-safe 的 kernel seam：

```text
packages/sdk/src/kernel/compiled-schema.ts
```

它 closed-read 一份声称为 `CompiledJsonSchemaV1` 的 `unknown`，用 ITEM-05 已冻结算法复算 `schemaCanonicalJson` 与 `schemaFingerprint`，成功返回 detached frozen copy；失败只返回一个 frozen safe issue，不 throw。

明确不做：keyword / `$ref` / combinator 解释、`compileJsonSchemaV1` 调用、metrics 除 `canonicalBytes` 外的重算、CVF、package/public export、API Report、Host/Port、ITEM-03 parser 替换、AppData Domain、第二 fingerprint preimage。

## 2. 必要背景与系统边界

- 产品需求由 `F-01`、`A-12`、`SEC-05` 覆盖。无需新增 requirement，不修改 architecture。
- ITEM-05 仍是 dialect / fingerprint 语义 owner。`compileJsonSchemaV1` 仍是唯一 keyword-interpreting producer。本文件是唯一 kernel-safe **output provenance** owner。
- fingerprint 算法 owner 是 CTR-ITEM-05-001；本 WO 只复算，不得改 domain tag、FRAME、dialect 或 bytes 来源。
- `acceptedSchemaEncodingLimits` 是本模块 private frozen 常量，不 export。exact：`maxDepth=256`、`maxNodes=1000000`、`maxObjectProperties=100000`、`maxArrayItems=100000`、`maxStringUtf8Bytes=8388608`、`maxCanonicalBytes=262144`。与 compiler 的 `schemaEncodingLimits(262144)` 逐项相同。
- ITEM-27 草案把 `metrics.maxDepth` 写成 `1..256`、`maxRefHops` 写成 `0..4096`，那是把 kernel 编码图深度 / `maxSchemaNodes` 误当成 schema metrics。本 seam 按 compiler 真值：`maxDepth∈1..64`、`maxRefHops∈0..64`。合法 `compileJsonSchemaV1` 输出必落入此区间。
- `schemaFingerprint` 只绑定 dialect + schema canonical bytes。`maxDepth` / `nodeCount` / `propertyDeclarationCount` / `maxRefHops` 只做闭集与 range 检查，不进入 preimage。需要受信任 metrics 的 Application 必须自己调用 compiler；AppData Domain 只复验 provenance。
- 正确算法下的自签 raw schema 会通过本 seam。这不是 compiler。禁止把本结果当成 keyword 已验证。

## 3. 架构位置与调用链

```text
Function compileJsonSchemaV1
  → CompiledJsonSchemaV1
    → kernel/compiled-schema.ts#validateCompiledJsonSchemaOutputV1
      → detached frozen copy | one safe issue
        └→ ITEM-27 AppData Domain（只 import 本 kernel path）
```

依赖只允许 `compiled-schema.ts → canonical-json.ts | contract-schema.ts(type) | sha256.ts`。禁止 import Function/Model/AppData/Host/Port/Node。ITEM-27 只 `import { validateCompiledJsonSchemaOutputV1 } from "../../kernel/compiled-schema.js"`。

### 3.1 Exact internal surface

```ts
import type { CompiledJsonSchemaV1 } from "./contract-schema.js";
import { encodeCanonicalJsonValueV1 } from "./canonical-json.js";
import { sha256Digest } from "./sha256.js";

export type CompiledJsonSchemaOutputIssueCodeV1 =
  | "COMPILED_SCHEMA_SHAPE_INVALID"
  | "COMPILED_SCHEMA_DIALECT_UNSUPPORTED"
  | "COMPILED_SCHEMA_METRICS_INVALID"
  | "COMPILED_SCHEMA_CANONICAL_MISMATCH"
  | "COMPILED_SCHEMA_FINGERPRINT_MISMATCH";

export type CompiledJsonSchemaOutputValidationResultV1 =
  | Readonly<{ status: "valid"; schema: CompiledJsonSchemaV1 }>
  | Readonly<{
      status: "invalid";
      issue: Readonly<{
        code: CompiledJsonSchemaOutputIssueCodeV1;
        path: string;
      }>;
    }>;

export function validateCompiledJsonSchemaOutputV1(
  input: unknown,
): CompiledJsonSchemaOutputValidationResultV1;
```

`input` 就是声称的 compiled object，没有 `{schemaVersion,...}` 外包装。不得 `export type` 五个 schema types，不得 export limits / FRAME / digest helper。Invalid 物理上没有 `schema`；valid 物理上没有 `issue`。全部 representable failure 不 throw、不带 schema/canonical/fingerprint/trap/stack/cause。

## 4. 技术逻辑

### 4.1 优先级

全程只经 `Reflect.ownKeys` / `Object.getOwnPropertyDescriptor` 读 compiled wrapper 与 `metrics`；getter invocation exact `0`。`schema` 的 graph 交给 encoder。只返回最早一个 issue。

ordinary plain object（wrapper 与 `metrics` 均适用）冻结为 WO-002-A 同一规则：prototype exact `Object.prototype`；全部 own property 是 enumerable string-keyed data descriptor；`writable` / `configurable` 不影响接受冻结输入；拒绝 symbol / inherited / accessor / class / explicit `undefined` / null-prototype / custom prototype。throwing/revoked Proxy 同样当前 container 的 SHAPE 或 METRICS，不泄 trap。

1. `input` 必须是 ordinary plain object。否则 `COMPILED_SCHEMA_SHAPE_INVALID` `""`。
2. own enumerable string keys closed against exact `schemaDialect,schema,schemaCanonicalJson,schemaFingerprint,metrics`。**extra 永远先于 missing**：first extra 按 code-unit 升序 → SHAPE `childPath("", key)`；否则 first missing 按该声明顺序 → SHAPE `/<field>`。同时缺 `schema` 且多 `zzz` 时 path=`/zzz`，不是 `/schema`。
3. `schemaDialect`：非 string → SHAPE `/schemaDialect`；string 但不是 exact `prologue-json-schema-2020-12@1` → `COMPILED_SCHEMA_DIALECT_UNSUPPORTED` `/schemaDialect`。
4. `schemaCanonicalJson`：非 string、含 unpaired surrogate、或 UTF-8 byte length 不在 `1..262144` → SHAPE `/schemaCanonicalJson`。UTF-8 长度只在 surrogate 检查之后用 `TextEncoder` 计算。
5. `schemaFingerprint`：非 string 或不匹配 `^sha256:[0-9a-f]{64}$`（必须小写）→ SHAPE `/schemaFingerprint`。
6. `metrics`：非 ordinary plain object → `COMPILED_SCHEMA_METRICS_INVALID` `/metrics`。own keys closed against exact `canonicalBytes,maxDepth,nodeCount,propertyDeclarationCount,maxRefHops`。**同一 extra-first 规则**：first extra 按 code-unit → METRICS `childPath("/metrics", key)`；否则 first missing 按该声明顺序 → METRICS `/metrics/<field>`。同时缺 `maxDepth` 且多 `zzz` 时 path=`/metrics/zzz`。各已存在字段须为 safe integer 且：`canonicalBytes∈1..262144`、`maxDepth∈1..64`、`nodeCount∈1..4096`、`propertyDeclarationCount∈0..4096`、`maxRefHops∈0..64`。否则 METRICS `/metrics/<field>`。
7. 调用 `encodeCanonicalJsonValueV1({ schemaVersion:1, value:<schema descriptor>, limits: acceptedSchemaEncodingLimits })`。encoder invalid（含 call/limit 回归）→ SHAPE，path 把 `/value` 映到 `/schema`、`/value/` 映到 `/schema/`，再 `boundPath`。encode 成功但 value 不是 non-array object → SHAPE `/schema`。
8. 对 encoder `bytes` 做 `TextDecoder("utf-8",{fatal:true,ignoreBOM:false})`。decode ≠ `schemaCanonicalJson` → `COMPILED_SCHEMA_CANONICAL_MISMATCH` `/schemaCanonicalJson`。`metrics.canonicalBytes !== bytes.byteLength` → 同码 `/metrics/canonicalBytes`。先比 text，再比 count。
9. 复算 fingerprint，≠ caller → `COMPILED_SCHEMA_FINGERPRINT_MISMATCH` `/schemaFingerprint`。
10. 返回 detached deep-frozen copy：`schema` 用 encoder `value`；`schemaCanonicalJson` 用 decode 文本；其余字段为新 frozen 字面量。不保留 caller alias。

Issue path 必须与 WO-002-A `boundPath` / `childPath` 逐项相同（RFC 6901 `~→~0`、`/→~1`；unpaired surrogate 或 UTF-8>256 回退 parent / 最近安全 ancestor；root=`""`）。实现可复制这两函数，禁止改语义，禁止从 `canonical-json.ts` import 未导出 helper。不回显 value。

### 4.2 Fingerprint 复算（不得改写）

`UTF8(s)` = 无 BOM `TextEncoder().encode(s)`。`FRAME(x)` = 4-byte unsigned big-endian `byteLength` 后接 exact `x`。`SHA256` 只调用 `sha256Digest`。

```text
schemaCanonicalBytes = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: schema,
  limits: acceptedSchemaEncodingLimits
}).bytes

schemaFingerprint = SHA256(
  UTF8("prologue-json-schema-2020-12-v1\0")
  || FRAME(UTF8("prologue-json-schema-2020-12@1"))
  || FRAME(schemaCanonicalBytes)
)
```

必须用 encoder 返回的 bytes 做 FRAME 输入，禁止 `UTF8(caller schemaCanonicalJson)` 在未证明与 encoder bytes 一致时进入 preimage。禁止 `JSON.stringify` / locale sort / 第二 canonicalizer。FRAME 只在本文件局部实现，不新建 kernel helper，不 import Function Domain。

## 5. Contract

### CTR-ITEM-05-014

- **Surface：** internal `packages/sdk/src/kernel/compiled-schema.ts#validateCompiledJsonSchemaOutputV1(input: unknown)` 与本页 §3.1 types；不加入 package/barrel/API Report。
- **输入 / 输出：** 声称的 compiled object → valid detached frozen `CompiledJsonSchemaV1`，或一个 frozen `{code,path}`；同步、无 I/O。
- **稳定错误：** 五个 `COMPILED_SCHEMA_*` codes、§4.1 优先级（wrapper/metrics 均为 extra-first 再 missing）、WO-002-A `boundPath`/`childPath`、wrapper-relative RFC 6901 path；all representable invalid/trap 不 throw、无 partial schema。
- **Mock / 消费方：** literal independent oracle（先 `encodeCanonicalJsonValueV1(input.schema)` 再用 encoder bytes）；`compileJsonSchemaV1` 输出必须通过；ITEM-27 AppData Domain 是直接 runtime consumer；ITEM-03 parser 不是 source，本 WO 不修改它。
- **版本：** provenance schema `1`；closed keys、dialect、limits、metrics range、canonical 等式、preimage tag/FRAME、issue precedence 或 trust boundary 改变均需 breaking/security review。

## 6. 行为与边界

唯一 write allowlist：

```text
packages/sdk/src/kernel/compiled-schema.ts                    # create
packages/sdk/test/item-05/compiled-schema.test.ts             # create
packages/sdk/test/fixtures/item-05/compiled-schema-v1.json    # create
```

开工时三路径必须不存在。禁止改 compiler、`contract-schema.ts`、`canonical-json.ts`、`schema-validation.ts`、ITEM-03/27、package/API、scanner。

`FX-ITEM-05-017` 必须手写、closed、project-owned，实现时逐字写入 fixture 文件。root exact `schemaVersion,fixtureId,dialect,cases` = `1`、`FX-ITEM-05-017`、`prologue-json-schema-2020-12@1`。每 case exact `caseId,input,expected`。valid expected exact `status,schemaCanonicalJson,schemaFingerprint,metrics`；invalid expected exact `status,code,path`。

`valid-scalar-null` 复用 FX-001 `scalar-null` 的 `schemaCanonicalJson` / `schemaFingerprint` / metrics（encoder 输出与那组 accepted 向量一致）。`valid-object-closed-reversed` 复用 FX-001 `object-closed` 的同一组 fingerprint；input.schema 把 `properties` 写成 `name` 再 `enabled`，证明插入序不影响 canonical。`invalid-canonical-tamper-hash-text` 的 claimed fingerprint 复用 FX-001 `scalar-boolean` digest：C=`{"type":"boolean"}` 等于 encode(`{type:boolean}`) 文本，因此 `SHA(...||FRAME(UTF8(C)))` 就是该 accepted digest；S=`{type:null}` 的 encode 文本是 `{"type":"null"}`，C ≠ encode(S)。

冻结 cases（实现不得增删 caseId，不得改 input/expected 字面量）：

```json
{
  "schemaVersion": 1,
  "fixtureId": "FX-ITEM-05-017",
  "dialect": "prologue-json-schema-2020-12@1",
  "cases": [
    {
      "caseId": "valid-scalar-null",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "valid",
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      }
    },
    {
      "caseId": "valid-object-closed-reversed",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": {
          "type": "object",
          "properties": {
            "name": { "type": "string", "minLength": 1, "maxLength": 32 },
            "enabled": { "type": "boolean" }
          },
          "required": ["name"],
          "additionalProperties": false,
          "minProperties": 1,
          "maxProperties": 2
        },
        "schemaCanonicalJson": "{\"additionalProperties\":false,\"maxProperties\":2,\"minProperties\":1,\"properties\":{\"enabled\":{\"type\":\"boolean\"},\"name\":{\"maxLength\":32,\"minLength\":1,\"type\":\"string\"}},\"required\":[\"name\"],\"type\":\"object\"}",
        "schemaFingerprint": "sha256:316083f1e58ceab2b9e5e6e6880ec62ac589038858ae1578de9d0e325175d36e",
        "metrics": {
          "canonicalBytes": 200,
          "maxDepth": 2,
          "nodeCount": 3,
          "propertyDeclarationCount": 2,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "valid",
        "schemaCanonicalJson": "{\"additionalProperties\":false,\"maxProperties\":2,\"minProperties\":1,\"properties\":{\"enabled\":{\"type\":\"boolean\"},\"name\":{\"maxLength\":32,\"minLength\":1,\"type\":\"string\"}},\"required\":[\"name\"],\"type\":\"object\"}",
        "schemaFingerprint": "sha256:316083f1e58ceab2b9e5e6e6880ec62ac589038858ae1578de9d0e325175d36e",
        "metrics": {
          "canonicalBytes": 200,
          "maxDepth": 2,
          "nodeCount": 3,
          "propertyDeclarationCount": 2,
          "maxRefHops": 0
        }
      }
    },
    {
      "caseId": "invalid-wrapper-extra",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        },
        "note": true
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_SHAPE_INVALID",
        "path": "/note"
      }
    },
    {
      "caseId": "invalid-wrapper-missing-schema",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_SHAPE_INVALID",
        "path": "/schema"
      }
    },
    {
      "caseId": "invalid-wrapper-extra-before-missing",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        },
        "zzz": true
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_SHAPE_INVALID",
        "path": "/zzz"
      }
    },
    {
      "caseId": "invalid-dialect",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@0",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_DIALECT_UNSUPPORTED",
        "path": "/schemaDialect"
      }
    },
    {
      "caseId": "invalid-empty-canonical",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_SHAPE_INVALID",
        "path": "/schemaCanonicalJson"
      }
    },
    {
      "caseId": "invalid-uppercase-digest",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:D33065313215BF54AA37C36D7FC9AD239AF26289FA7576DA7958CA6D89AE6AC9",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_SHAPE_INVALID",
        "path": "/schemaFingerprint"
      }
    },
    {
      "caseId": "invalid-metrics-range-max-depth",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 65,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_METRICS_INVALID",
        "path": "/metrics/maxDepth"
      }
    },
    {
      "caseId": "invalid-metrics-extra-before-missing",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 15,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0,
          "zzz": 1
        }
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_METRICS_INVALID",
        "path": "/metrics/zzz"
      }
    },
    {
      "caseId": "invalid-canonical-tamper-hash-text",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "{\"type\":\"boolean\"}",
        "schemaFingerprint": "sha256:e447eb2981ca229905d6a78bdc4b30860d8e4d97f12a7ce0961c63ef8a62eb00",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_CANONICAL_MISMATCH",
        "path": "/schemaCanonicalJson"
      }
    },
    {
      "caseId": "invalid-metrics-canonical-bytes",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
        "metrics": {
          "canonicalBytes": 16,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_CANONICAL_MISMATCH",
        "path": "/metrics/canonicalBytes"
      }
    },
    {
      "caseId": "invalid-fingerprint-tamper",
      "input": {
        "schemaDialect": "prologue-json-schema-2020-12@1",
        "schema": { "type": "null" },
        "schemaCanonicalJson": "{\"type\":\"null\"}",
        "schemaFingerprint": "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac8",
        "metrics": {
          "canonicalBytes": 15,
          "maxDepth": 1,
          "nodeCount": 1,
          "propertyDeclarationCount": 0,
          "maxRefHops": 0
        }
      },
      "expected": {
        "status": "invalid",
        "code": "COMPILED_SCHEMA_FINGERPRINT_MISMATCH",
        "path": "/schemaFingerprint"
      }
    }
  ]
}
```

Proxy / accessor / symbol / frozen-descriptor 由 test-local 对象补充：`Object.freeze` 的 scalar-null compiled wrapper（writable/configurable=false 的 enumerable data descriptor）必须 `status=valid`。禁止用 candidate 生成 expected。

Oracle 必须在 candidate import 之前执行，顺序冻结为：

1. 从 accepted `packages/sdk/src/kernel/canonical-json.ts` import `encodeCanonicalJsonValueV1`。这不是 candidate。
2. 对每个含 `input.schema` 的 case 调用 `encodeCanonicalJsonValueV1({ schemaVersion:1, value:input.schema, limits: acceptedSchemaEncodingLimits })`。
3. valid expected：encoder `status=valid`；fatal UTF-8 decode(encoder.bytes) 必须逐字节等于 `expected.schemaCanonicalJson`；`expected.schemaFingerprint` 必须等于 `SHA256(UTF8("prologue-json-schema-2020-12-v1\0") || FRAME(UTF8("prologue-json-schema-2020-12@1")) || FRAME(encoder.bytes))`。FRAME/SHA 用独立 `TextEncoder` + 4-byte unsigned BE + `node:crypto#createHash("sha256")`。**禁止**把 claimed `schemaCanonicalJson` 做 `UTF8(C)` 再 FRAME/SHA 当作 valid oracle。
4. `invalid-canonical-tamper-hash-text` 另做 mutant-liveness（仍在 candidate 前）：decode(encode(S).bytes) ≠ C，且 claimed fingerprint === `SHA(...||FRAME(UTF8(C)))`。这只证明该行能杀死 hash-text mutant，不是 accepted valid expected。
5. 再 dynamic import `compileJsonSchemaV1`，至少对 FX-001 `scalar-null` 与 `object-closed` 取得 compiler 输出。
6. 然后 dynamic import candidate。compiler 输出必须 `status=valid` 且 fingerprint/canonical 与 FX-001 逐字节相同。

Runner 禁止按 `caseId` 分派 expected、构造 input 或选择断言。每个 fixture case 只把 `case.input` 作为 `unknown` 交给 `validateCompiledJsonSchemaOutputV1`，再用 `case.expected` 做字段比对。禁止 import candidate helper/constant。必须杀死：信任 caller digest、未核验就 `UTF8(canonical text)` 进 preimage、uppercase digest、extra key、非 object schema、不检查 `canonicalBytes`、invalid throw、production import Function Domain。

## 7. 验收

全部 `cwd=/Users/yijunwang/code/prologue`、expected exit `0`。

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/compiled-schema.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/kernel/contract-schema.ts","packages/sdk/src/kernel/canonical-json.ts","packages/sdk/src/kernel/sha256.ts","packages/sdk/src/kernel/compiled-schema.ts","packages/sdk/src/function/domain/contract.ts","packages/sdk/test/item-05/compiled-schema.test.ts"]
```

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';import{checkArchitecture}from'./scripts/check-architecture.mjs';const s=readFileSync('packages/sdk/src/kernel/compiled-schema.ts','utf8');const im=[...s.matchAll(/from\\s+\"([^\"]+)\"/g)].map(x=>x[1]).sort();if(im.join(',')!=='./canonical-json.js,./contract-schema.js,./sha256.js')throw new Error('IMPORT_OWNER:'+im.join(','));if(!s.includes('export function validateCompiledJsonSchemaOutputV1')||!s.includes('encodeCanonicalJsonValueV1')||!s.includes('sha256Digest')||!s.includes('prologue-json-schema-2020-12-v1'))throw new Error('SURFACE');if(/compileJsonSchemaV1|function\\/domain|parseCompiledJsonSchema/.test(s))throw new Error('FUNCTION_DOMAIN');for(const x of ['node:','localeCompare','JSON.parse(','JSON.stringify','crypto.subtle','fetch(','readFile','writeFile','process.env','Date.now','Math.random','eval(','new Function'])if(s.includes(x))throw new Error('FORBIDDEN:'+x);const r=await checkArchitecture({mode:'production'});const bad=r.findings.filter(x=>x.relativeRef==='packages/sdk/src/kernel/compiled-schema.ts');if(bad.length)throw new Error(JSON.stringify(bad));"]
```

```json
["git","diff","--check","--","packages/sdk/src/kernel/compiled-schema.ts","packages/sdk/test/item-05/compiled-schema.test.ts","packages/sdk/test/fixtures/item-05/compiled-schema-v1.json"]
```

DoD：actual diff 恰好三文件；focused 全绿、strict、owner/architecture、diff 全绿；compiler 代表输出通过且 fingerprint 不变；无 package/API/其他 Item 修改。完成后由主 Session 做 scoped review；ITEM-27 不得在本 WO checkpoint 前关闭 `BLOCK-27-001-02`。

## 8. 失败与恢复

无 I/O、durable state、Clock、callback 或 rollback。return 前 crash 无事实，同 input 重跑 byte-identical。任一 invalid 无 partial schema。若必须改 fingerprint preimage、compiler 输出、public API、metrics 语义或 allowlist，停止并回 CTR-ITEM-05-014；不得加 self-proof digest、Function Domain shim 或第二 canonicalizer。

## 9. 开工顺序

1. 核对三份 accepted 前置、target 三路径不存在、CTR-ITEM-05-014 与 BEH-ITEM-05-016 一致。
2. 先写 literal fixture（逐字复制本页 FX-017 JSON）与 candidate-import 前 encoder-bytes oracle，使缺模块的 focused 测试红灯。
3. 实现 kernel owner：只 import encoder/SHA 与 type-only schema cluster。
4. 跑 focused → strict → owner/architecture → diff，并证明 compiler 输出通过。
5. fresh reviewer 只读本 WO、scoped diff 与结果；主 Session accepted 并 checkpoint 后，ITEM-27 才能关 `BLOCK-27-001-02`。
