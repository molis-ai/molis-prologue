# ITEM-13 Authorized Root、File、Command 与 Script Host Contract

Contract version `1`. Host adapter types are under `@prologue/sdk/host/tauri`; file/process/script ports are internal application boundaries consumed by ITEM-14. No public App bypass. Refs use `authorized-root`、`opaque-path`、`patch-proposal`、`checkpoint`、`script-interpreter` lower-kebab kinds。

## CTR-ITEM-13-001 Root lifecycle

```ts
type RootPurpose = "agent-workspace" | "read-context";
type RootCapability = "read" | "write" | "execute";
interface RootGrantV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; readonly purpose: RootPurpose; readonly capabilities: readonly RootCapability[]; readonly safeDisplayName: string; }
type RootSelectionOutcomeV1 = Readonly<{kind:"selected"; grant:RootGrantV1}> | Readonly<{kind:"cancelled"}>;
interface RequestRootGrantInputV1 { readonly schemaVersion: 1; readonly purpose: RootPurpose; readonly capabilities: readonly RootCapability[]; readonly idempotencyKey: string; }
interface ReauthorizeRootInputV1 extends RequestRootGrantInputV1 { readonly rootRef: ExactRef<"authorized-root">; readonly expectedRevision: number; }
interface InspectRootInputV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; }
type RootSnapshotV1 = Readonly<{kind:"active"; grant:RootGrantV1}> | Readonly<{kind:"reauthorization-required"; rootRef:ExactRef<"authorized-root">; reason:"revoked"|"host-restarted-or-unknown"}>;
interface RevokeRootInputV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; readonly expectedRevision: number; readonly idempotencyKey: string; }
interface RootRevocationReceiptV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; readonly revokedRevision: number; readonly state:"revoked"; }
interface AuthorizedRootPort {
  requestGrant(input: RequestRootGrantInputV1): Promise<RootSelectionOutcomeV1>;
  reauthorize(input: ReauthorizeRootInputV1): Promise<RootSelectionOutcomeV1>;
  revoke(input: RevokeRootInputV1): Promise<RootRevocationReceiptV1>;
  inspect(input: InspectRootInputV1): Promise<RootSnapshotV1>;
}

// Internal runtime source; not a package/public export.
function parseRequestRootGrantInputV1(input: unknown): RequestRootGrantInputV1 | undefined;
function parseReauthorizeRootInputV1(input: unknown): ReauthorizeRootInputV1 | undefined;
function parseInspectRootInputV1(input: unknown): InspectRootInputV1 | undefined;
function parseRevokeRootInputV1(input: unknown): RevokeRootInputV1 | undefined;
```

`read-context`只允许exact `["read"]`；`agent-workspace`只允许canonical `["read"] | ["read","write"] | ["read","write","execute"]`。Trusted native Rust picker是唯一path authority，JS只收到detached/deep-frozen ref/safe display/purpose/capability/revision，never absolute path/native handle。

Grant与idempotency outcome只存在于当前Host process。Same-process reauthorize selected后same id revision+1，cancel不改old row；restart后unknown old ref只能返回`host-restarted-or-unknown`并重新picker，成功时new random id revision1，不能恢复old path/authority。Revoke linearize tombstone并立即使future I/O fail；same-key same fingerprint replayoriginal outcome，changed fingerprint=`ROOT_IDEMPOTENCY_CONFLICT`。Shared Tauri topology的长期Contract owner仍是ITEM-02，但accepted WO-ITEM-02-008-A是docs-only且产品allowlist empty；它把shared Host/plugin contract16（含已被`plugin_contract.rs` include的`permissions/default.toml`，且default保持exact16）与root lifecycle6作为exact union22一次性委托给WO-ITEM-13-001单一串行实现，避免双owner、漏列default-ACL或前置环。同一页在WO-001 `done/accepted`后把exact 3-file root_guard注册串行委托给WO-002，不形成第三topology WO或同时双writer。

四个input parser是CTR-001 canonical input grammar的唯一Host-neutral source owner，固定在`packages/sdk/src/agent/ports/authorized-root-input.ts`。它们是pure、throwing-free seam：只返回detached/deep-frozen typed copy或`undefined`，不创建任何Root/Admin/Runtime error，不读取authority、Clock、state、bridge、wire或Host。Tauri把`undefined`映射为既有`ROOT_INPUT_INVALID`；MemoryHost/Mock把它映射为自身已冻结的错误与lifecycle/capability顺序。消费者不得复刻parser、导入Tauri Port/decoder或把parser返回语义扩成`null`/reason/error union。

Parser只接受`Object.prototype` plain object的exact own enumerable data descriptors；拒绝missing/extra/non-enumerable/symbol/accessor key、null/custom prototype与throwing structural trap/revoked Proxy。Array只接受`Array.prototype`、dense exact numeric enumerable data descriptors加内建own `length` data descriptor，拒绝hole、named/symbol extra、accessor index与custom prototype。Array length与所有值只能从own descriptor读取，禁止`input.length`或`input[index]`等property get。因而，Proxy包裹的Array若own prototype/keys/data descriptors/canonical values全部合法，即使其`get` trap会throw也必须accepted，且`get` trap count=`0`；`getPrototypeOf`、`ownKeys`或`getOwnPropertyDescriptor` trap throwing以及revoked Proxy必须被吸收为`undefined`。透明identity Proxy在JavaScript中无可靠可移植识别，本Contract不声称全部拒绝。

上述Array Proxy裁决是对旧Tauri input parser的有意descriptor-safe安全语义修正：旧实现通过`input.length`触发property get，本owner不得保留该行为。因此本Contract不声称全部Tauri input behavior不变；只冻结public input schema、稳定错误及其precedence、authority边界、wire、output、state machine与package/API surface不变。`ExactRef`只允许由新owner用`import { validateExactRef } from "../../kernel/admin/exact-ref.js"`复用accepted Kernel validator；其任意Admin error必须在parser边界被catch并收敛为`undefined`。purpose、capability canonical tuple、idempotency safe-ASCII `1..256` bytes、revision `1..2_147_483_647`及`expectedRevision === rootRef.revision`完全保持WO-001语义。所有允许的字符串都是closed literal或ASCII grammar，unpaired surrogate不得被trim/normalize后接受。nested ref与capabilities必须重新复制/冻结，caller事后改原object/array不得改变parsed value。

## CTR-ITEM-13-002 Path resolution

Host-internal execution-time guard（ACT-002）是 path authority。JS / IPC 永不携带绝对路径、native handle 或 lexical string authority。Input 只接受已有 `ExactRef<"authorized-root">`、ITEM-12 `PolicyTarget` path 的 `relativeSegments`、required `RootCapability`，以及 accepted `fingerprintPolicyTarget` 的 `sha256:` digest。本 Contract 不新增 public Port、Tauri command、Path DTO 或 policy evaluator。

```ts
type OpaquePathKind = "file" | "directory" | "absent-leaf";
type OpaquePathSizeClass = "empty" | "bounded" | "large";
interface OpaquePathRef {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"opaque-path">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly grantRevision: number;
  readonly kind: OpaquePathKind;
  readonly sizeClass: OpaquePathSizeClass;
  readonly mtimeMs: number | null;
  readonly identityFingerprint: `sha256:${string}`;
  readonly safeRelativeDisplay: string;
}
```

Create target input=`rootRef + normalized relative segments`（ancestors 必须是现存 directory；leaf 允许 `absent-leaf`）。Existing target 要求 leaf 为 file 或 directory。Reject absolute、`.`/`..`、NUL/control、非 NFC、`/` `\`、reserved device 名（`NUL`/`CON`/`PRN`/`AUX`/`COM1-9`/`LPT1-9`，segment 大小写不敏感）。Relative segments 必须同时满足 ITEM-12 accepted path target 的 `1..256` 个、每段 UTF-8 `1..255` bytes、全部 segment UTF-8 bytes 合计 `<=4096`；Host guard 不得接受无法由 ITEM-12 canonicalize 的更大 lexical target。

Host 在 prepare 与每次 execution 都重新 canonicalize + assert；execution 物理结果为 authority。Walk 对每一段 `lstat`/`symlink_metadata`，不 follow 任何 symlink（含 root 内 symlink）；随后 component-wise ancestor 证明 target 在 current root 之下且不等于 root。macOS 字符/块设备、FIFO、socket 与 `/dev` 子树为 `PATH_UNSUPPORTED_TYPE`。Sensitive prefix（filesystem root、`/bin` `/sbin` `/usr` `/etc` `/dev` `/private/etc` `/private/var/root` `/System` `/Library` `/proc` `/sys`，以及 `$HOME` 下 `.ssh` `.aws` `.gnupg` `.kube` `.config/gcloud` `Library/Keychains`）为 `PATH_OUTSIDE_ROOT`。HOME 缺失时只跳过 HOME-derived prefix，system-sensitive checks 仍生效；不得用尾段匹配把任意 workspace 内的 `.ssh` 等目录扩成新 deny set。P0 仅 macOS；其他 OS fail closed。

Policy binding 只复算 ITEM-12 `prologue-policy-target-v1\0` + canonical path JSON，与 caller 提供的 current `targetFingerprint` 比等。`ExactRef<"policy-receipt">` 不是本 slice 的 lookup key；Host-authoritative receipt/lease/fence 由 CTR-ITEM-12-005 在同一 native executor command 内证明后，把已验证 fingerprint/capability/root revision 交给本 guard。Fingerprint 通过后必须再读 current grant/root，并以相同 mode 第二次 no-follow 重走全部 ancestor + leaf；第二次 walk error 或 kind/dev/ino/size/mtime facts 与第一次不完全相同都固定为 `PATH_STALE`。因此 Policy 后发生的 rename、regular replacement 或 symlink-swap 不能返回旧 `GuardedPath`，file/process I/O=0。

`OpaquePathRef` 是后续 file/command port 对 Host-private `GuardedPath` 的投影；guard 本身不公开、不跨 IPC。`identityFingerprint` 绑定 root id/revision、relative segments、kind 与现存 inode 事实，不是内容 hash，也不是 mutable source hash。其 v1 preimage 使用 NUL 分隔字段；`segments` 固定为 UTF-8 `relativeSegments.join("/")`（segment grammar 禁止 `/`，因此无歧义），整数使用无前导零十进制，absent-leaf 固定 parent dev/ino、size=`0`、mtime=`0`，且 leaf 名已包含在 segments。`sizeClass` 对同一次 `symlink_metadata` 的 `len` 分类：`empty=0`、`bounded=1..1_048_576`、`large>1_048_576`；它不是 read allowance，directory 也不表示 entry count。`safeRelativeDisplay` 使用相同 join，受 segment 总量约束最多 4351 UTF-8 bytes。产品 crate 必须在 `crates/prologue-host-tauri/src/lib.rs` 以一行 private `mod root_guard;` 编译该 module；测试 `#[path]` 不能替代。该一行的 write 由 accepted WO-ITEM-02-008-A 后继委托、且仅在 WO-001 `done/accepted` 后交给 WO-002；不得改 commands/ACL/HostState/handlers/Cargo/`authorized_root.rs`/`plugin_contract.rs`。

## CTR-ITEM-13-003 FilePort bounded reads

Internal application Port。只读四方法由 WO-ITEM-13-003 实现；`preparePatch` / `commitPatch` 仍归 ACT-004，本条不实现。Port 不进 `@prologue/sdk`。Host composition 由 `WO-ITEM-02-008-D`（`ready/ready`，docs-only）冻结：internal `createTauriFileReadPort` 只暴露四只读方法，不加 `PrologueHost` field，不是完整 `FilePort`。

```ts
type FilePageCursor = Readonly<{
  readonly schemaVersion: 1;
  readonly token: string; // Host-opaque; accepted safe ASCII 1..512 bytes
}>;

type FileNameQuery = Readonly<{
  readonly grammar: "literal-utf8-v1";
  readonly pattern: string; // UTF-8 1..256 bytes, NFC, no NUL/control/unpaired surrogate
}>;

type FileGrepQuery = FileNameQuery;

interface ListFilesInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly relativeSegments: readonly string[];
  readonly targetFingerprint: `sha256:${string}`;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly limit: number;            // 1..256
  readonly byteBudget: number;       // 1..65_536
  readonly cursor: FilePageCursor | null;
  readonly expectedFingerprint?: `sha256:${string}`;
}

interface FindFilesInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly relativeSegments: readonly string[];
  readonly targetFingerprint: `sha256:${string}`;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly query: FileNameQuery;
  readonly limit: number;            // 1..200
  readonly byteBudget: number;       // 1..8_388_608
  readonly cursor: FilePageCursor | null;
  readonly expectedFingerprint?: `sha256:${string}`;
}

interface GrepFilesInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly relativeSegments: readonly string[];
  readonly targetFingerprint: `sha256:${string}`;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly query: FileGrepQuery;
  readonly limit: number;            // 1..200
  readonly byteBudget: number;       // 1..8_388_608
  readonly cursor: FilePageCursor | null;
  readonly expectedFingerprint?: `sha256:${string}`;
}

interface ReadTextInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly relativeSegments: readonly string[]; // 1..256; existing file
  readonly targetFingerprint: `sha256:${string}`;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly byteBudget: number;       // 1..1_048_576
  readonly expectedFingerprint?: `sha256:${string}`;
}

interface OpaquePathPage {
  readonly schemaVersion: 1;
  readonly items: readonly OpaquePathRef[];
  readonly nextCursor: FilePageCursor | null;
  readonly exhausted: boolean;
  readonly scannedFileCount: number;
  readonly scannedByteCount: number;
}

interface GrepMatch {
  readonly schemaVersion: 1;
  readonly path: OpaquePathRef;
  readonly line: number;             // 1-based Unicode scalar
  readonly column: number;           // 1-based Unicode scalar
  readonly excerpt: string;          // UTF-8 1..200 bytes; no absolute path
}

interface GrepResultPage {
  readonly schemaVersion: 1;
  readonly items: readonly GrepMatch[];
  readonly nextCursor: FilePageCursor | null;
  readonly exhausted: boolean;
  readonly scannedFileCount: number;
  readonly scannedByteCount: number;
}

interface BoundedText {
  readonly kind: "text";
  readonly schemaVersion: 1;
  readonly path: OpaquePathRef;
  readonly text: string;
  readonly byteLength: number;
  readonly truncated: false;
}

type BoundedTextOrResource = BoundedText; // resource 臂留后继；本条永不返回

interface FilePort {
  list(input: ListFilesInput): Promise<OpaquePathPage>;
  find(input: FindFilesInput): Promise<OpaquePathPage>;
  grep(input: GrepFilesInput): Promise<GrepResultPage>;
  readText(input: ReadTextInput): Promise<BoundedTextOrResource>;
  preparePatch(input: PreparePatchInput): Promise<PatchProposal>;
  commitPatch(input: CommitPatchInput): Promise<FileCommitReceiptV1>;
}

type FileReadPort = Pick<FilePort, "list" | "find" | "grep" | "readText">;
function createTauriFileReadPort(input: unknown): FileReadPort;

type FileWritePort = Pick<FilePort, "preparePatch" | "commitPatch">;
function createTauriFileWritePort(input: unknown): FileWritePort;
```

**Exact keys：** 上列 required key 必须全部作为 own enumerable data 出现；`expectedFingerprint` 是唯一 optional。list 禁止 `query`；readText 禁止 `query` / `limit` / `cursor`。missing/extra/symbol/accessor/inherited/explicit `undefined`=`FILE_INPUT_INVALID`，Host/I/O=0。

**Start path：** `relativeSegments` 服从 ITEM-12 path target：`0..256` 段、每段 UTF-8 `1..255`、合计 `<=4096`、NFC、禁 `.`/`..`/slash/NUL/control。**空数组只表示授权根**（ITEM-12 已冻结）。`targetFingerprint` 必须等于 `fingerprintPolicyTarget({kind:"path", rootRef, relativeSegments})`。

**assert_path 组合：** accepted `assert_path` 要求 `1..256` 段且 target ≠ root。因此空 start **不得**调用 `assert_path([])`；Host 复验 current grant 后，对每一个被触及的后代（`1+` 段）调用 `assert_path(..., Read, existing)`。非空 start 先对 start directory/file 调一次，再对每个后代调。任一次失败立即停，已读 bytes 不回传。

**`expectedFingerprint`：** 仅当 `relativeSegments.length >= 1` 合法，且必须等于该 start 的 `OpaquePathRef.identityFingerprint`。空 start 携带该字段=`FILE_INPUT_INVALID`。

**Policy / lease：** 每个 command 只对 **start** PolicyTarget 调一次 `assert_active(receipt, capability, targetFingerprint)`。capability 固定为：

- `list` → `{kind:"path", operation:"list"}`
- `find` / `grep` → `{kind:"path", operation:"search"}`
- `readText` → `{kind:"path", operation:"read"}`

shape-only receipt 无 authority。expired/revoked/mismatch/not-found/unavailable 一律投影 `FILE_POLICY_DENIED`，不泄漏 `POLICY_RECEIPT_*` raw code。`sandboxLeaseRef` 只要求 own-key 存在且 kind=`sandbox-lease`；不 lookup lease 表，不声称 OS sandbox。CTR-ITEM-12-005 继续约束未来 write/process。

**list：** 单目录、不递归、不 follow。返回该目录的 file/directory 子女，不含 `.`/`..`。`limit`=`1..256`；`byteBudget`=`1..65_536` 计已收录 `safeRelativeDisplay` UTF-8 bytes。

**find：** 有界递归。`query.grammar` 必须 exact `"literal-utf8-v1"`；`pattern` 对 `safeRelativeDisplay` 做 **case-sensitive code-unit 子串** 匹配。不读文件内容，不支持 glob/regex。`limit`=`1..200`；`byteBudget`=`1..8_388_608` 计 walk 元数据；单次最多 walk `1024` 个 extant file/dir，超出出下一页。

**grep：** 有界递归内容搜索。同一 `literal-utf8-v1` grammar；**只匹配 UTF-8 文本内容**，不匹配路径（禁止 Adeptify 合并 search）。case-sensitive；无 regex、无 case-fold。按 `\n` 分行；每个 hit 一行。NUL 或非 UTF-8 文件跳过、不当文本。`limit`=`1..200` hits；`byteBudget`=`1..8_388_608` 计已读内容 bytes；单次最多 walk `1024` 个 file。excerpt 截 `pattern` 周围 UTF-8 `1..200` bytes。

**readText：** 单 existing file。`relativeSegments` 必须 `1..256`。`byteBudget`=`1..1_048_576`。lstat size `>` `byteBudget` 或 `>` `1_048_576` → `FILE_TOO_LARGE`。NUL / 非 UTF-8 → `PATH_UNSUPPORTED_TYPE`。成功只返回 inline `BoundedText`，`truncated` 恒 `false`；越 cap 是错误不是截断成功。ResultResource 臂不在本条。

**排序：** `safeRelativeDisplay` code-unit，其次 opaque path `ref.id`。grep 再按 `line`、`column` 升序。cursor opaque，绑定 method + query fingerprint + `rootRef.id/revision` + start segments；错绑/过期/跨 process=`FILE_CURSOR_INVALID`，禁止静默从头。cursor 只活在当前 Host process。`exhausted=true` 当且仅当本 query 在当前 grant 下已无下一页。

**取消：** 本条无第五 cancel command。list/read 无长任务。find/grep 是 one-shot 有界页；命中 limit/budget/walk cap 时必须带 `nextCursor` 或 `exhausted=true`，不得把半页当成功且无 cursor。

**错误：** 输入/closed shape=`FILE_INPUT_INVALID`；坏 cursor=`FILE_CURSOR_INVALID`；policy=`FILE_POLICY_DENIED`；path/grant 用已有 `ROOT_*` / `PATH_*`；过大=`FILE_TOO_LARGE`。error/log 无绝对路径、inode、OS cause、secret。

接线必须消费 `WO-ITEM-02-008-D` 已冻的 `file-read@1` 与四 command/method/ACL。accepted Host 在 13-003 产品 accepted 前仍为 27/9。禁止发明未登记 command，禁止把 file 写入 default16/root4/receipt3/relation4。`preparePatch` / `commitPatch` 归 CTR-ITEM-13-004 / CTR-ITEM-13-054 与 `file-write@1`；禁止塞进 `file-read@1`。

## CTR-ITEM-13-004 Patch prepare/commit and checkpoint

```ts
interface PreparePatchInput {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly targetRef: OpaquePathRef;
  readonly baseFingerprint: `sha256:${string}`;
  readonly patch: UnifiedPatch;
  readonly operationRef: ExactRef<"operation">;
  readonly idempotencyKey: string;
}
interface CommitPatchInput {
  readonly schemaVersion: 1;
  readonly proposalRef: ExactRef<"patch-proposal">;
  readonly expectedProposalRevision: number;
  readonly expectedTargetFingerprint: `sha256:${string}`;
  readonly effectRef: ExactRef<"effect">;
  readonly authorizationGrantRef: ExactRef<"authorization-grant">;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly dispatchFenceRef: ExactRef<"dispatch-fence">;
  readonly checkpointRef: ExactRef<"checkpoint">; // required P0；不得删键
  readonly secretScanDecisionRef: ExactRef<"secret-scan-decision">; // required P0；不得删键
}
type PatchProposal = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "patch-proposal-v1";
  readonly ref: ExactRef<"patch-proposal">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly operationRef: ExactRef<"operation">;
  readonly baseFingerprint: `sha256:${string}`;
  readonly textHash: `sha256:${string}`;
  readonly textLength: number;
  readonly status: "held" | "revoked";
}>;
type FileCommitReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly classification: "succeeded" | "failed" | "unknown";
  readonly proposalRef: ExactRef<"patch-proposal">;
  readonly snapshotRef: ExactRef<"checkpoint-snapshot"> | null;
  readonly writeCount: 0 | 1;
}>;
```

Prepare 消费 CTR-ITEM-13-014 七键，HOLD persist，**目标 write=0**，返回无 text 的 `PatchProposal`。Commit 消费 CTR-ITEM-13-015 十一键；不得删除 `checkpointRef` / `secretScanDecisionRef` / `authorizationGrantRef` / `dispatchFenceRef` / `effectRef` / `sandboxLeaseRef`。同一 native `file_commit_patch_v1` 内、第一次内容写之前执行 Host-known lookup（lease inspect并核实 active、no-follow `assert_path`、Policy `path/write`、fence `assert_active`、Grant/secret-scan/checkpoint adapters）。生产者表不存在或不核实 → write=0，原稳定码，不假装成功；全部通过后按 CTR-ITEM-13-064 固定 `PATCH_UNAVAILABLE`，不得调用 `apply_held_text_atomically`。Durable queue 与 command-stream `HostExecutionReceipt` 不在本条；commit 输出类型仍是 `FileCommitReceiptV1`，但本平台 correction 不产生成功值。多 file 不宣称 cross-target atomic。Host 产品切片见 CTR-ITEM-13-054。

## CTR-ITEM-13-014 PreparePatch Domain envelope（004-A）

`WO-ITEM-13-004-A` 已验收 Domain `compilePreparePatchIntentV1`。不实现 Host prepare/commit，不 touch，不 lookup lease/checkpoint/secret-scan。

- **Surface：** `packages/sdk/src/agent/domain/prepare-patch-intent.ts#compilePreparePatchIntentV1`。无 public export。不实现 `FilePort.preparePatch`。
- **输入 / 输出：** 闭集七键 `schemaVersion, rootRef, targetRef, baseFingerprint, patch, operationRef, idempotencyKey` → 冻结信封或 `PATCH_INVALID`。`patch` P0 只允许 `{schemaVersion:1, grammar:"replace-text-v1", text}`；`text` UTF-8 `0..1048576`、无 NUL。`targetRef` 本地拷贝 CTR-002 九键；`kind` 只允许 `file` / `absent-leaf`；`targetRef.rootRef` 必须等于根 `rootRef`；`grantRevision` 必须等于 `rootRef.revision`。`baseFingerprint` 与 `identityFingerprint` 都是 `sha256:` + 64 小写 hex 原样绑定，Domain 不得要求二者相等，也不得发明预像。
- **稳定错误：** 只有 `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-008`。不要冻 13-004 整页。
- **版本：** `1`。Host prepare/commit、hunk grammar、lease lookup、touch 进入本切片为 breaking。

## CTR-ITEM-13-015 CommitPatch Domain envelope（004-B）

`WO-ITEM-13-004-B` 已实现 Domain `compileCommitPatchIntentV1`。不实现 Host prepare/commit，不 persist proposal，不 touch，不 lookup lease/checkpoint/secret-scan/Effect/fence。

- **Surface：** `packages/sdk/src/agent/domain/commit-patch-intent.ts#compileCommitPatchIntentV1`。无 public export。不实现 `FilePort.commitPatch`。
- **输入 / 输出：** 闭集十一键 `schemaVersion, proposalRef, expectedProposalRevision, expectedTargetFingerprint, effectRef, authorizationGrantRef, policyReceiptRef, sandboxLeaseRef, dispatchFenceRef, checkpointRef, secretScanDecisionRef` → 冻结信封或 `PATCH_INVALID`。八枚 ExactRef 只校验 kind；`expectedProposalRevision` 必须等于 `proposalRef.revision`（`1..2147483647`）；`expectedTargetFingerprint` 是 `sha256:` + 64 小写 hex 原样绑定，Domain 不得把它和其它字段比较，也不得发明预像。shape-only ref 不是执行权。
- **稳定错误：** 只有 `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-009`。不要冻 13-004 整页。
- **版本：** `1`。Host prepare/commit、proposal persist、hunk grammar、lease lookup、touch 进入本切片为 breaking。

## CTR-ITEM-13-016 Mutation queue Host-private 表（005-A）

`WO-ITEM-13-005-A` 已实现 Host-private `FileMutationQueueState`。不实现 durable storage、claim、touch，不 lookup lease/Grant/proposal。

- **Surface：** `crates/prologue-host-tauri/src/file_mutation_queue.rs#FileMutationQueueState`。无 public export。无 Tauri command。无 `HostState` 字段。
- **输入 / 输出：** 闭集六键 `schemaVersion, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, idempotencyKey` → 九键 snapshot 或 `QUEUE_*`。inspect 两键；revoke 三键；`assert_head` 成功四键 `{schemaVersion, queueVersion, ref, status}` 且 `status` 仅 `queued`。`pathIdentityFingerprint` / `expectedTargetFingerprint` 都是 `sha256:` + 64 小写 hex 原样绑定，表不得要求二者相等，也不得发明预像。FIFO group = attested owner + `rootRef` exact + path identity。`queuePosition` 只计 uncancelled。cancel 是 tombstone，行仍占容量。shape-only identity 不是 path authority。
- **稳定错误：** `QUEUE_INPUT_INVALID` / `QUEUE_ITEM_NOT_FOUND` / `QUEUE_ITEM_CANCELLED` / `QUEUE_NOT_HEAD` / `QUEUE_ASSERT_MISMATCH` / `QUEUE_AUTHORITY_INVALID` / `QUEUE_IDEMPOTENCY_CONFLICT` / `QUEUE_UNAVAILABLE` / `QUEUE_PROTOCOL_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-010`。不要冻 13-005 整页。
- **版本：** `1`。durable persist、TTL/claim/started、Host commit/touch、改 `lib.rs` 进入本切片为 breaking。

## CTR-ITEM-13-017 Host-private PatchProposal 表（004-HOLD）

`WO-ITEM-13-004-HOLD` 冻结 `PatchProposalState`：004-A 七键 persist，inspect 不含 text。不实现 `FilePort.preparePatch`、不 touch、不是 `004-C`。

- **Surface：** `crates/prologue-host-tauri/src/patch_proposal.rs#PatchProposalState`。无 public export。无 Tauri command。
- **输入 / 输出：** apply 七键 → 九键 snapshot（无 text）；inspect 两键；revoke 三键；`assert_held` 四键 fact。
- **稳定错误：** `PATCH_INVALID`、`PATCH_PROPOSAL_NOT_FOUND`、`PATCH_PROPOSAL_REVOKED`、`PATCH_IDEMPOTENCY_CONFLICT`、`PATCH_UNAVAILABLE`、`PATCH_AUTHORITY_INVALID`、`PATCH_PROTOCOL_INVALID`、`PATCH_ASSERT_MISMATCH`。
- **Mock：** focused `FX-ITEM-13-011`。不要冻 13-004 整页。
- **版本：** `1`。command / touch / `lib.rs` / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-018 same-command lease assert + CAPTURE（004-GATE）

`WO-ITEM-13-004-GATE` 冻结 `capture_with_lease`：先 `SandboxLeaseState.assert_active`，立刻 `capture_from_path`。零写。不是 `005-E`。

- **Surface：** `crates/prologue-host-tauri/src/patch_lease_capture.rs#capture_with_lease`。无 public export。无 Tauri command。
- **输入 / 输出：** closed 十键 + grant + now_ms → CAPTURE 九键 snapshot 或 `SANDBOX_*` / CAPTURE / `PATCH_INVALID`。
- **Mock：** focused `FX-ITEM-13-012`。不要冻 13-004 / 12-005。
- **版本：** `1`。atomic replace / 新 command / `005-E` / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-019 staged proposal × snapshot bind（004-STAGE）

`WO-ITEM-13-004-STAGE` 冻结 `stage_proposal`：inspect HOLD 然后 inspect 001-K，CAS `baseFingerprint == bytesHash`，交出 `nextFingerprint=textHash`。零 apply。不是 `004-C`。不是 `005-E`。

- **Surface：** `crates/prologue-host-tauri/src/staged_patch.rs#stage_proposal`。无 public export。无 Tauri command。无新表。
- **输入 / 输出：** 闭集四键 `schemaVersion, proposalRef, snapshotRef, idempotencyKey` → 八键 staged fact 或 `PATCH_*` / `CHECKPOINT_*`。`nextFingerprint` leftover 钉 HOLD `textHash`；`nextLogicalSize` leftover 钉 HOLD `textLength`。
- **稳定错误：** `PATCH_INVALID`、`PATCH_PROPOSAL_NOT_FOUND`、`PATCH_PROPOSAL_REVOKED`、`PATCH_AUTHORITY_INVALID`、`PATCH_UNAVAILABLE`、`PATCH_ASSERT_MISMATCH`、以及 001-K inspect 原样码。
- **Mock：** focused `FX-ITEM-13-013`。不要冻 13-004 / 12-005 / 16-001。
- **版本：** `1`。stored_text / 001-K apply / atomic replace / 新 command / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-020 replace-text-v1 result snapshot inject（004-RESULT）

`WO-ITEM-13-004-RESULT` 冻结 crate-internal `stored_text` + `materialize_result_snapshot`：CAS 后把 HOLD 私有 UTF-8 text 注入 001-K `apply`。零盘写。不是 atomic replace。不是 `checkpointRef` ready。

- **Surface：** `PatchProposalState.stored_text` 与 `crates/prologue-host-tauri/src/patch_result_snapshot.rs#materialize_result_snapshot`。无 public export。无 Tauri command。
- **输入 / 输出：** 闭集四键 → 001-K 九键 snapshot 或 `PATCH_*` / `CHECKPOINT_*`。禁止改 HOLD `apply`/`inspect`/`revoke`/`assert_held` 函数体。
- **Mock：** focused `FX-ITEM-13-014`。不要冻 13-004 / 16-001。
- **版本：** `1`。atomic replace / 新 command / 改 HOLD 四函数体 / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-021 same-command lease assert + Write path（004-PATH）

`WO-ITEM-13-004-PATH` 冻结 `assert_write_path_with_lease`：先 `SandboxLeaseState.assert_active`，立刻 `assert_path(Write, Existing|CreateLeaf)`。零内容写。不是 `005-E`。不是 atomic replace。不是 GATE 读盘。

- **Surface：** `crates/prologue-host-tauri/src/patch_write_path.rs#assert_write_path_with_lease`。无 public export。无 Tauri command。
- **输入 / 输出：** 闭集九键 `schemaVersion, rootRef, relativeSegments, targetFingerprint, leaseRef, mode, expectedCapabilityDigest, kind, idempotencyKey` + grant + now_ms → 五键 fact 或 `SANDBOX_*` / `ROOT_*` / `PATH_*` / `PATCH_INVALID`。`kind` leftover 钉 `"file"` / `"absent-leaf"`。
- **Mock：** focused `FX-ITEM-13-015`。不要冻 13-004 / 12-005。
- **版本：** `1`。atomic replace / 内容写 / 新 command / `005-E` / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-022 Write path then CAPTURE preflight（004-PAIR）

`WO-ITEM-13-004-PAIR` 冻结 `preflight_capture_with_write_lease`：一次 `assert_active`，立刻 Write Existing `assert_path`，立刻 `capture_from_path`。零内容写。不是 `005-E`。不是二次 `assert_active`。

- **Surface：** `crates/prologue-host-tauri/src/patch_preflight.rs#preflight_capture_with_write_lease`。无 public export。无 Tauri command。
- **输入 / 输出：** GATE 十键 + grant + now_ms → CAPTURE 九键 snapshot 或 `SANDBOX_*` / `ROOT_*` / `PATH_*` / CAPTURE / `PATCH_INVALID`。
- **Mock：** focused `FX-ITEM-13-016`。不要冻 13-004 / 12-005。
- **版本：** `1`。atomic replace / 二次 `assert_active` / 新 command / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-023 held proposal then PATH（004-HELD）

`WO-ITEM-13-004-HELD` 冻结 `assert_held_write_path`：inspect HOLD 且 `held`，立刻调用 PATH。零内容写。revoked 不 walk。

- **Surface：** `crates/prologue-host-tauri/src/patch_held_path.rs#assert_held_write_path`。无 public export。无 Tauri command。
- **输入 / 输出：** PATH 九键 + `proposalRef` → PATH 五键 fact 或 `PATCH_*` / PATH 原样码。必须调用 `assert_write_path_with_lease`。
- **Mock：** focused `FX-ITEM-13-017`。不要冻 13-004 / 12-005。
- **版本：** `1`。atomic replace / 改 PATH 函数体 / 新 command / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-024 held then PAIR capture（004-SCAN）

`WO-ITEM-13-004-SCAN` 冻结 `preflight_held_capture`：inspect HOLD 且 `held`，立刻调用 PAIR。零内容写。revoked 不加 snapshot。不得二次 `assert_active`。

- **Surface：** `crates/prologue-host-tauri/src/patch_scan.rs#preflight_held_capture`。无 public export。无 Tauri command。
- **输入 / 输出：** PAIR 十键 + `proposalRef` → CAPTURE 九键或 `PATCH_*` / PAIR 原样码。必须调用 `preflight_capture_with_write_lease`。
- **Mock：** focused `FX-ITEM-13-018`。不要冻 13-004 / 12-005。
- **版本：** `1`。atomic replace / 二次 `assert_active` / 改 PAIR 函数体 / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-025 queue head × held proposal（005-MATCH）

`WO-ITEM-13-005-MATCH` 冻结 `assert_head_held_proposal`：inspect queue + inspect HOLD，CAS fingerprint/root/operation，调用 `assert_head`。零写。不是 durable。不是 `005-B`。

- **Surface：** `crates/prologue-host-tauri/src/patch_queue_match.rs#assert_head_held_proposal`。无 public export。无 Tauri command。
- **输入 / 输出：** closed 四键 → 六键 fact 或 `PATCH_*` / `QUEUE_*`。`expectedTargetFingerprint` leftover 钉等于 HOLD `baseFingerprint`。
- **Mock：** focused `FX-ITEM-13-019`。不要冻 13-005 / 13-004。
- **版本：** `1`。durable / started / touch / `005-B` / 标 13-005 ready 为 breaking。

## CTR-ITEM-13-026 SCAN then STAGE CAS（004-LOCK）

`WO-ITEM-13-004-LOCK` 冻结 `preflight_held_capture_then_stage`：先 SCAN capture，立刻 STAGE CAS。零内容写。mismatch 不写内容。

- **Surface：** `crates/prologue-host-tauri/src/patch_lock.rs#preflight_held_capture_then_stage`。无 public export。无 Tauri command。
- **输入 / 输出：** SCAN 十一键 → STAGE 八键 fact 或 SCAN/STAGE 原样码。必须调用 `preflight_held_capture` 与 `stage_proposal`。
- **Mock：** focused `FX-ITEM-13-020`。不要冻 13-004 / 12-005。
- **版本：** `1`。atomic replace / 二次 `assert_active` / 改 SCAN/STAGE 函数体 / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-027 SCAN then RESULT inject（004-NEXT）

`WO-ITEM-13-004-NEXT` 冻结 `preflight_held_capture_then_result`：先 SCAN capture，立刻 RESULT 注入下一份 snapshot。零盘写。不是 `checkpointRef` ready。

- **Surface：** `crates/prologue-host-tauri/src/patch_next.rs#preflight_held_capture_then_result`。无 public export。无 Tauri command。
- **输入 / 输出：** SCAN 十一键 + `resultIdempotencyKey` → 001-K 九键 next snapshot 或 SCAN/RESULT 原样码。必须调用 `preflight_held_capture` 与 `materialize_result_snapshot`。
- **Mock：** focused `FX-ITEM-13-021`。不要冻 13-004 / 16-001。
- **版本：** `1`。atomic replace / 改 SCAN/RESULT 函数体 / 标 13-004 ready 为 breaking。

## CTR-ITEM-13-028 MATCH then LOCK（005-BIND）

`WO-ITEM-13-005-BIND` 冻结 `assert_head_then_lock`：先 MATCH，立刻 LOCK capture+STAGE。零内容写。不是 durable。不是 `005-B`。

- **Surface：** `crates/prologue-host-tauri/src/patch_bind.rs#assert_head_then_lock`。无 public export。无 Tauri command。
- **输入 / 输出：** SCAN 十一键 + `queueRef` → STAGE 八键 fact 或 MATCH/LOCK 原样码。必须调用 `assert_head_held_proposal` 与 `preflight_held_capture_then_stage`。
- **Mock：** focused `FX-ITEM-13-022`。不要冻 13-005 / 13-004。
- **版本：** `1`。durable / started / touch / `005-B` / 标 13-005 ready 为 breaking。

## CTR-ITEM-13-029 MATCH then NEXT（005-SEAL）

`WO-ITEM-13-005-SEAL` 冻结 `assert_head_then_result`：先 MATCH，立刻 NEXT capture+RESULT。零盘写。不是 durable。不是 `checkpointRef` ready。

- **Surface：** `crates/prologue-host-tauri/src/patch_seal.rs#assert_head_then_result`。无 public export。无 Tauri command。
- **输入 / 输出：** SCAN 十一键 + `resultIdempotencyKey` + `queueRef` → 001-K 九键 next snapshot 或 MATCH/NEXT 原样码。必须调用 `assert_head_held_proposal` 与 `preflight_held_capture_then_result`。
- **Mock：** focused `FX-ITEM-13-023`。不要冻 13-005 / 13-004 / 16-001。
- **版本：** `1`。durable / started / touch / `005-B` / 标 13-005 ready 为 breaking。

## CTR-ITEM-13-030 Host queue inspect 九键 Domain（005-LOOK）

`WO-ITEM-13-005-LOOK` 已验收 Domain `validateFileMutationQueueSnapshotV1`：闭集九键 005-A inspect 信封。不是 MATCH wrap。不是 durable。不是 leftover 钉 `started`。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/mutation-queue-snapshot.ts#validateFileMutationQueueSnapshotV1`。无 public export。
- **输入 / 输出：** closed 九键 `{schemaVersion, queueVersion, ref, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, queuePosition, status}` → frozen 同九键或 `QUEUE_INPUT_INVALID`。cancelled 的 `queuePosition` 为 `null`。
- **稳定错误：** `QUEUE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-024`。不要冻 13-005 / 13-004。
- **版本：** `1`。durable / started / MATCH wrap / 两枚 fingerprint 互比 / 标 005 ready 为 breaking。

## CTR-ITEM-13-031 Host assert_head 四键 Domain（005-PEAK）

`WO-ITEM-13-005-PEAK` 已验收 Domain `validateFileMutationQueueHeadFactV1`：闭集四键 005-A `assert_head` 信封。`status` 仅 `"queued"`。不是 LOOK wrap。不是 MATCH。不是 durable。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/mutation-queue-head-fact.ts#validateFileMutationQueueHeadFactV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, queueVersion, ref, status}` → frozen `{schemaVersion:1, queueVersion:"file-mutation-queue-v1", ref, status:"queued"}` 或 `QUEUE_INPUT_INVALID`。
- **稳定错误：** `QUEUE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-025`。不要冻 13-005 / 13-004。
- **版本：** `1`。LOOK wrap / MATCH wrap / durable / started / 标 005 ready 为 breaking。

## CTR-ITEM-13-032 Host HOLD inspect 九键 Domain（004-NOTE）

`WO-ITEM-13-004-NOTE` 已验收 Domain `validatePatchProposalSnapshotV1`：闭集九键 HOLD inspect 信封。无 text。不是 `004-C`。不是 004-A wrap。不是 GRIP wrap。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/patch-proposal-snapshot.ts#validatePatchProposalSnapshotV1`。无 public export。
- **输入 / 输出：** closed 九键 `{schemaVersion, snapshotVersion, ref, rootRef, operationRef, baseFingerprint, textHash, textLength, status}` → frozen 同九键或 `PATCH_INVALID`。`status` 为 `held|revoked`。`textLength` 为整数 `0..1048576`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-026`。不要冻 13-004 / 12-005。
- **版本：** `1`。`004-C` / 004-A wrap / GRIP wrap / 两枚 fingerprint 互比 / 标 004 ready 为 breaking。

## CTR-ITEM-13-033 Host assert_held 四键 Domain（004-GRIP）

`WO-ITEM-13-004-GRIP` 已验收 Domain `validatePatchProposalHeldFactV1`：闭集四键 HOLD `assert_held` 信封。`status` 仅 `"held"`。不是 NOTE wrap。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/patch-proposal-held-fact.ts#validatePatchProposalHeldFactV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, snapshotVersion, ref, status}` → frozen `{schemaVersion:1, snapshotVersion:"patch-proposal-v1", ref, status:"held"}` 或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-027`。不要冻 13-004 / 12-005。
- **版本：** `1`。NOTE wrap / `004-C` / leftover 钉 `revoked` / 标 004 ready 为 breaking。

## CTR-ITEM-13-034 Host PATH 五键 fact Domain（004-WALK）

`WO-ITEM-13-004-WALK` 已验收 Domain `validateWritePathFactV1`：闭集五键 PATH 成功 fact。`status` 仅 `"asserted"`。不是 PATH wrap。不是 NOTE wrap。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/write-path-fact.ts#validateWritePathFactV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, snapshotVersion, rootRef, kind, status}` → frozen `{schemaVersion:1, snapshotVersion:"write-path-v1", rootRef, kind, status:"asserted"}` 或 `PATCH_INVALID`。`kind` 为 `"file"` / `"absent-leaf"`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-028`。不要冻 13-004 / 12-005。
- **版本：** `1`。PATH wrap / `004-C` / leftover 钉非 `asserted` / 标 004 ready 为 breaking。

## CTR-ITEM-13-036 Host LOCK 后再 atomic replace（004-SWAP）

`WO-ITEM-13-004-SWAP` 已验收 `apply_held_text_atomically`：先 LOCK capture+CAS，立刻 `stored_text`，立刻 Write `assert_path`，立刻同目录 atomic replace。不是 `FilePort.commitPatch`。不是新 command。不是 `005-E`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `crates/prologue-host-tauri/src/patch_swap.rs#apply_held_text_atomically`。无 public export。无 Tauri command。
- **输入 / 输出：** SCAN 十一键 + `writeIdempotencyKey` → 五键 `{schemaVersion:1, snapshotVersion:"held-text-write-v1", proposalRef, snapshotRef, status:"written"}` 或 LOCK/HOLD/PATH 原样码。成功路径目标 bytes 全等 stored_text。
- **稳定错误：** `PATCH_INVALID` 以及 LOCK / HOLD / PATH 原样码。
- **Mock / 消费方：** focused `FX-ITEM-13-030`。不要冻 13-004 / 12-005 / 16-001。不是 `checkpointRef` ready。
- **版本：** `1`。跳过 LOCK / 新 command / 标 004 ready / 把本刀当 commit command 为 breaking。

## CTR-ITEM-13-037 Host SWAP 五键 fact Domain（004-INK）

`WO-ITEM-13-004-INK` 已验收 Domain `validateHeldTextWriteFactV1`：闭集五键 SWAP 成功 fact。`status` 仅 `"written"`。不是 SWAP wrap。不是 WALK wrap。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/held-text-write-fact.ts#validateHeldTextWriteFactV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, snapshotVersion, proposalRef, snapshotRef, status}` → frozen `{schemaVersion:1, snapshotVersion:"held-text-write-v1", proposalRef, snapshotRef, status:"written"}` 或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-031`。不要冻 13-004 / 12-005。不是 `checkpointRef` ready。
- **版本：** `1`。SWAP wrap / `004-C` / leftover 钉非 `written` / 标 004 ready 为 breaking。

## CTR-ITEM-13-038 Host STAGE 八键 fact Domain（004-TIE）

`WO-ITEM-13-004-TIE` 已验收 Domain `validateStagedPatchFactV1`：闭集八键 STAGE 成功 fact。`status` 仅 `"staged"`。不是 STAGE wrap。不是 INK wrap。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/staged-patch-fact.ts#validateStagedPatchFactV1`。无 public export。
- **输入 / 输出：** closed 八键 `{schemaVersion, snapshotVersion, proposalRef, snapshotRef, baseFingerprint, nextFingerprint, nextLogicalSize, status}` → frozen 同八键或 `PATCH_INVALID`。两枚 fingerprint 不得互比。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-032`。不要冻 13-004 / 12-005。不是 `checkpointRef` ready。
- **版本：** `1`。STAGE wrap / 两枚 fingerprint 互比 / `004-C` / 标 004 ready 为 breaking。

## CTR-ITEM-13-039 Host STAGE 输入四键 Domain（004-LACE）

`WO-ITEM-13-004-LACE` 已验收 Domain `validateStagedPatchInputV1`：闭集四键 STAGE/RESULT 输入信封。不是 STAGE wrap。不是 TIE wrap。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/staged-patch-input.ts#validateStagedPatchInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, proposalRef, snapshotRef, idempotencyKey}` → frozen 同四键或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-033`。不要冻 13-004 / 12-005。不是 `checkpointRef` ready。
- **版本：** `1`。STAGE wrap / TIE wrap / `004-C` / 标 004 ready 为 breaking。

## CTR-ITEM-13-041 Host PATH 输入九键 Domain（004-TREAD）

`WO-ITEM-13-004-TREAD` 已验收 Domain `validateWritePathInputV1`：闭集九键 PATH 输入信封。不是 PATH wrap。不是 WALK wrap。不是 GATE 十键。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/write-path-input.ts#validateWritePathInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, rootRef, relativeSegments, targetFingerprint, leaseRef, mode, expectedCapabilityDigest, kind, idempotencyKey}` → frozen 同九键或 `PATCH_INVALID`。`kind` 为 `"file"` / `"absent-leaf"`。`rootRef`/`leaseRef` 为 owner_part + revision `1..2147483647`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-035`。不要冻 13-004 / 12-005。
- **版本：** `1`。PATH wrap / WALK wrap / `004-C` / `005-E` / 标 004 ready 为 breaking。

## CTR-ITEM-13-043 Host GATE 输入十键 Domain（004-HATCH）

`WO-ITEM-13-004-HATCH` 已验收 Domain `validateLeaseCaptureInputV1`：闭集十键 GATE 输入信封。不是 GATE wrap。不是 TREAD wrap。不是 CAPTURE 七键。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/lease-capture-input.ts#validateLeaseCaptureInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey, leaseRef, mode, expectedCapabilityDigest}` → frozen 同十键或 `PATCH_INVALID`。`rootRef`/`pathRef`/`leaseRef` 为 owner_part + revision `1..2147483647`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-037`。不要冻 13-004 / 12-005 / 16-001。不是 `checkpointRef` ready。
- **版本：** `1`。GATE wrap / TREAD wrap / `004-C` / `005-E` / 标 004 ready 为 breaking。

## CTR-ITEM-13-040 Host MATCH 六键 fact Domain（005-DOCK）

`WO-ITEM-13-005-DOCK` 已验收 Domain `validateQueueProposalMatchFactV1`：闭集六键 MATCH 成功 fact。`status` 仅 `"matched"`。不是 MATCH wrap。不是 MARK wrap。不是 durable。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/queue-proposal-match-fact.ts#validateQueueProposalMatchFactV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, snapshotVersion, queueRef, proposalRef, baseFingerprint, status}` → frozen `{schemaVersion:1, snapshotVersion:"queue-proposal-match-v1", queueRef, proposalRef, baseFingerprint, status:"matched"}` 或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-034`。不要冻 13-005 / 13-004。
- **版本：** `1`。MATCH wrap / MARK wrap / durable / started / 标 005 ready 为 breaking。

## CTR-ITEM-13-042 Host queue apply 六键 Domain（005-ENQ）

`WO-ITEM-13-005-ENQ` 已验收 Domain `validateFileMutationQueueApplyInputV1`：闭集六键 005-A apply 输入信封。不是 005-A wrap。不是 LOOK wrap。不是 durable。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/mutation-queue-apply-input.ts#validateFileMutationQueueApplyInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, idempotencyKey}` → frozen 同六键或 `QUEUE_INPUT_INVALID`。两枚 fingerprint 不得互比。`rootRef`/`operationRef` 为 owner_part + revision `1..2147483647`。
- **稳定错误：** `QUEUE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-036`。不要冻 13-005 / 13-004。
- **版本：** `1`。005-A wrap / LOOK wrap / durable / started / 标 005 ready 为 breaking。

## CTR-ITEM-13-044 Host queue revoke 三键 Domain（005-FURL）

`WO-ITEM-13-005-FURL` 已验收 Domain `validateFileMutationQueueRevokeInputV1`：闭集三键 005-A revoke 输入信封。不是 005-A wrap。不是 PEAK wrap。不是 durable。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/mutation-queue-revoke-input.ts#validateFileMutationQueueRevokeInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, ref, idempotencyKey}` → frozen 同三键或 `QUEUE_INPUT_INVALID`。`ref.kind` 为 `"file-mutation-queue-item"`；id 以 `"qitem:"` 开头；`revision` 仅 `1`。
- **稳定错误：** `QUEUE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-038`。不要冻 13-005 / 13-004。
- **版本：** `1`。005-A wrap / LOOK wrap / durable / started / 标 005 ready 为 breaking。

## CTR-ITEM-13-045 Host queue inspect 输入两键 Domain（005-SEEK）

`WO-ITEM-13-005-SEEK` 已验收 Domain `validateFileMutationQueueInspectInputV1`：闭集两键 005-A inspect 输入信封。不是 005-A wrap。不是 LOOK wrap。不是 FURL wrap。不是 durable。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/mutation-queue-inspect-input.ts#validateFileMutationQueueInspectInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, ref}` → frozen 同两键或 `QUEUE_INPUT_INVALID`。`ref.kind` 为 `"file-mutation-queue-item"`；id 以 `"qitem:"` 开头；`revision` 仅 `1`。
- **稳定错误：** `QUEUE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-039`。不要冻 13-005 / 13-004。
- **版本：** `1`。005-A wrap / LOOK wrap / FURL wrap / durable / started / 标 005 ready 为 breaking。

## CTR-ITEM-13-046 MATCH then SWAP atomic replace（005-HEAVE）

`WO-ITEM-13-005-HEAVE` 已验收 `assert_head_then_swap`：先 MATCH，立刻 SWAP LOCK+stored_text+atomic replace。有内容写。不是 durable。不是 `005-B`。不是 BIND wrap。不是 `FilePort.commitPatch`。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `crates/prologue-host-tauri/src/patch_heave.rs#assert_head_then_swap`。无 public export。无 Tauri command。
- **输入 / 输出：** SWAP 十二键 + `queueRef` → 五键 `{schemaVersion:1, snapshotVersion:"held-text-write-v1", proposalRef, snapshotRef, status:"written"}` 或 MATCH/SWAP 原样码。必须调用 `assert_head_held_proposal` 与 `apply_held_text_atomically`。成功路径目标 bytes 全等 stored_text。
- **稳定错误：** `PATCH_INVALID` 以及 MATCH / SWAP / LOCK / HOLD / PATH 原样码。
- **Mock：** focused `FX-ITEM-13-040`。不要冻 13-005 / 13-004 / 12-005 / 16-001。不是 `checkpointRef` ready。
- **版本：** `1`。durable / started / BIND wrap / 新 command / 标 005 ready / 把本刀当 commit command 为 breaking。

## CTR-ITEM-13-047 Host SWAP 输入十二键 Domain（004-BOLT）

`WO-ITEM-13-004-BOLT` 已验收 Domain `validateHeldTextWriteInputV1`：闭集十二键 SWAP 输入信封。`writeIdempotencyKey` Host safe-ASCII 且 ≠ SCAN `idempotencyKey`。不是 SWAP wrap。不是 INK wrap。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/held-text-write-input.ts#validateHeldTextWriteInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey, leaseRef, mode, expectedCapabilityDigest, proposalRef, writeIdempotencyKey}` → frozen 同十二键或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-041`。不要冻 13-004 / 12-005 / 16-001。不是 `checkpointRef` ready。
- **版本：** `1`。SWAP wrap / INK wrap / `004-C` / `005-E` / 标 004 ready 为 breaking。

## CTR-ITEM-13-048 Host HEAVE 输入十三键 Domain（005-TOW）

`WO-ITEM-13-005-TOW` 已验收 Domain `validateHeadHeldTextWriteInputV1`：闭集十三键 HEAVE 输入信封。不是 HEAVE wrap。不是 BOLT wrap。不是 durable。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/head-held-text-write-input.ts#validateHeadHeldTextWriteInputV1`。无 public export。
- **输入 / 输出：** closed SWAP 十二键 + `queueRef` → frozen 同十三键或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-042`。不要冻 13-005 / 13-004。
- **版本：** `1`。HEAVE wrap / BOLT wrap / durable / `005-B` / 标 005 ready 为 breaking。

## CTR-ITEM-13-049 Host SCAN 输入十一键 Domain（004-CLEAT）

`WO-ITEM-13-004-CLEAT` 已验收 Domain `validateHeldCaptureInputV1`：闭集十一键 SCAN/LOCK 输入信封。不是 SCAN wrap。不是 LOCK wrap。不是 HATCH wrap。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/held-capture-input.ts#validateHeldCaptureInputV1`。无 public export。
- **输入 / 输出：** closed GATE 十键 + `proposalRef` → frozen 同十一键或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-043`。不要冻 13-004 / 12-005 / 16-001。
- **版本：** `1`。SCAN wrap / HATCH wrap / `004-C` / 标 004 ready 为 breaking。

## CTR-ITEM-13-050 Host BIND 输入十二键 Domain（005-BEND）

`WO-ITEM-13-005-BEND` 已验收 Domain `validateHeadLockInputV1`：闭集十二键 BIND 输入信封。不是 BIND wrap。不是 CLEAT wrap。不是 durable。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/head-lock-input.ts#validateHeadLockInputV1`。无 public export。
- **输入 / 输出：** closed SCAN 十一键 + `queueRef` → frozen 同十二键或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-044`。不要冻 13-005 / 13-004。
- **版本：** `1`。BIND wrap / CLEAT wrap / durable / `005-B` / 标 005 ready 为 breaking。

## CTR-ITEM-13-051 Host NEXT 输入十二键 Domain（004-YAW）

`WO-ITEM-13-004-YAW` 已验收 Domain `validateHeldResultInputV1`：闭集十二键 NEXT 输入信封。`resultIdempotencyKey` Host safe-ASCII。两把 key 允许相等。不是 NEXT wrap。不是 CLEAT wrap。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/held-result-input.ts#validateHeldResultInputV1`。无 public export。
- **输入 / 输出：** closed SCAN 十一键 + `resultIdempotencyKey` → frozen 同十二键或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-045`。不要冻 13-004 / 12-005 / 16-001。不是 `checkpointRef` ready。
- **版本：** `1`。NEXT wrap / CLEAT wrap / `004-C` / 把两把 key 相等钉成 `PATCH_INVALID` / 标 004 ready 为 breaking。

## CTR-ITEM-13-052 Host SEAL 输入十三键 Domain（005-MOOR）

`WO-ITEM-13-005-MOOR` 已验收 Domain `validateHeadResultInputV1`：闭集十三键 SEAL 输入信封。`resultIdempotencyKey` Host safe-ASCII。两把 key 允许相等。不是 SEAL wrap。不是 YAW wrap。不是 durable。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/head-result-input.ts#validateHeadResultInputV1`。无 public export。
- **输入 / 输出：** closed NEXT 十二键 + `queueRef` → frozen 同十三键或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-046`。不要冻 13-005 / 13-004 / 16-001。不是 `checkpointRef` ready。
- **版本：** `1`。SEAL wrap / YAW wrap / durable / `005-B` / 把两把 key 相等钉成 `PATCH_INVALID` / 标 005 ready 为 breaking。

## CTR-ITEM-13-053 Host HELD 输入十键 Domain（004-SPAR）

`WO-ITEM-13-004-SPAR` 冻结 Domain `validateHeldWritePathInputV1`：闭集十键 HELD 输入信封。不是 HELD wrap。不是 TREAD wrap。不是 `004-C`。不要冻 13-004 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/held-write-path-input.ts#validateHeldWritePathInputV1`。无 public export。
- **输入 / 输出：** closed PATH 九键 + `proposalRef` → frozen 同十键或 `PATCH_INVALID`。`kind` 为 `"file"` / `"absent-leaf"`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-047`。不要冻 13-004 / 12-005。
- **版本：** `1`。HELD wrap / TREAD wrap / `004-C` / `005-E` / 标 004 ready 为 breaking。

## CTR-ITEM-13-054 Host file-write prepare/commit commands（13-004）

`WO-ITEM-13-004` 冻结 internal `FileWritePort`：02-027 两 typed command + HOLD persist + same-command fail-closed lookup + SWAP。不是 durable queue。不是 public `@prologue/sdk` export。不是 `005-E`。不是第三 command。本切片 accepted 前文档 accepted 拓扑仍写 42/13；本 diff 产品登记后长度为 44/14。

- **Surface：** `createTauriFileWritePort`（`packages/sdk/src/host/tauri/file-write.ts`）+ `crates/prologue-host-tauri/src/file_write.rs`。capability `file-write@1`。commands `plugin:prologue-host|file_prepare_patch_v1` / `file_commit_patch_v1`。methods `filePreparePatch` / `fileCommitPatch`。ACL `prologue-host:file-write`。`FileWritePort = Pick<FilePort, "preparePatch" | "commitPatch">`。不加 `PrologueHost` field。
- **输入 / 输出：** prepare 闭集七键（CTR-ITEM-13-014）→ `PatchProposal` 九键、write=0。commit 闭集十一键（CTR-ITEM-13-015）→ `FileCommitReceiptV1` 或稳定错误。Host 独立 decode，不信 JS。
- **Fail-closed lookup（commit，第一次内容写之前，顺序固定）：** HOLD held + revision/fingerprint CAS → lease inspect并核实 active（mode/digest 仅 Host 行）→ no-follow Write `assert_path`（Existing）→ Policy `path/write` `assert_active`（失败投影 `FILE_POLICY_DENIED`）→ fence `assert_active`（input hash 预像 `prologue-file-commit-v1\0{proposal id}\0{revision}\0{expectedTargetFingerprint}`，失败投影 `FILE_POLICY_DENIED`）→ Grant adapter（无表=`FILE_POLICY_DENIED`）→ secret-scan adapter（无表=`SECRET_SCAN_REQUIRED`）→ checkpoint adapter（`CTR-ITEM-13-060`：调用 shipped `lookup_ready_by_checkpoint_id`；失败投影 `CHECKPOINT_REQUIRED`；禁止把 `checkpointRef.id` 当 `snapshot_id` 调 `assert_ready(`）→ CTR-ITEM-13-064 availability gate。该 gate 固定 `PATCH_UNAVAILABLE` 且不调用 `apply_held_text_atomically`。不得删 004-B 键。不得把未核实或 unavailable 当成功。
- **稳定错误：** `PATCH_INVALID` / `PATCH_CONFLICT` / CTR-ITEM-13-017 `PATCH_*` / `ROOT_*` / `PATH_*` / `SANDBOX_LEASE_*` / `SANDBOX_ASSERT_MISMATCH` / `FILE_POLICY_DENIED` / `CHECKPOINT_REQUIRED` / `SECRET_SCAN_REQUIRED`。ACL 未授：既有 Host transport，handler/touch=0。error 无绝对路径、text、secret。
- **Mock / 消费方：** focused `FX-ITEM-13-048`。禁止占用 `FX-ITEM-13-003` / `005` / `008` / `009`。不得把 12-005 / 13-005 / 03-012 / 16-001 整页标 ready。
- **版本：** `1`。合并 prepare/commit、第五 command、write 写入 default16/file-read4、`PrologueHost` field、把 001-K 当 `checkpointRef` ready、跳过 Grant/secret-scan/checkpoint lookup、durable queue 进本 command、public Tool export 均为 breaking。

### CTR-ITEM-13-055 execute-program intent Domain（006 leftover Domain）

`WO-ITEM-13-006` leftover Domain 已交付：`compileExecuteProgramIntentV1`。闭集 `kind="execute-program"` + `CommandSpec` 六键。Host leftover 见 CTR-ITEM-13-058。禁止 `006-A`。

- **Surface：** `packages/sdk/src/agent/domain/execute-program-intent.ts#compileExecuteProgramIntentV1`。无 public export。
- **输入 / 输出：** closed `{ kind, spec }` → frozen `{ kind, spec }`。`cwdRef` 本地九键 OpaquePathRef，`kind` 仅 `"directory"`。
- **稳定错误：** `COMMAND_INTENT_INVALID`。`shell` / `eval` / `-e` / `-c` / `origin` extra 非法。
- **Mock / 消费方：** focused `FX-ITEM-13-049`。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009`。
- **版本：** `1`。把 OS spawn / secret injection / `006-A` 塞进本 Domain 切片为 breaking。

### CTR-ITEM-13-058 Host execute-program commands（006 leftover Host）

`WO-ITEM-13-006` leftover 剩余唯一产品：02-031 两 typed Host command + internal `createTauriCommandPort` + fail-closed spawn。OS `sandbox-exec` / secret injection / tree-kill / 14 builtin / 成功 receipt **out of scope**。禁止 `006-A`。本切片 accepted 后拓扑为 **49/16**。

- **Surface：** `createTauriCommandPort`（`packages/sdk/src/host/tauri/command.ts`）+ `crates/prologue-host-tauri/src/command.rs` + `packages/sdk/src/agent/ports/command-port.ts`。capability `execute-program@1`。commands `plugin:prologue-host|execute_program_v1` / `cancel_program_v1`。methods `executeProgram` / `cancelProgram`。ACL `prologue-host:execute-program`。不加 `PrologueHost` field。
- **输入 / 输出：** execute 闭集 `schemaVersion:1` + CTR-ITEM-13-005 `AuthorizedExecution<CommandIntent>`；optional `authorizationGrantRef` / `secretInjectionPlan` 仅在出现时计入。cancel 闭集五键。不返回成功 receipt。
- **Fail-closed（execute，spawn 之前，顺序固定）：** 独立 decode + 再校验 intent → extra shell=`COMMAND_INTENT_INVALID` → `secretInjectionPlan` 出现=`SECRET_INJECTION_UNSUPPORTED` → Execute grant → lease inspect 后一次 `assert_active` → Policy `process/execute` `assert_active`（失败投影 `COMMAND_DENIED`）→ fence `assert_active`（预像 `prologue-execute-program-v1\0{canonicalInputHash}\0{effect id}\0{revision}`，失败投影 `COMMAND_DENIED`）→ `COMMAND_EXECUTION_UNAVAILABLE`。禁止 cwd `assert_path`。禁止 `std::process` / `Command::new` / `sandbox-exec`。cancel 无 started 表=`COMMAND_NOT_FOUND`。
- **稳定错误：** `COMMAND_INTENT_INVALID` / `SECRET_INJECTION_UNSUPPORTED` / `COMMAND_EXECUTION_UNAVAILABLE` / `COMMAND_NOT_FOUND` / `COMMAND_DENIED` / `ROOT_*` / `SANDBOX_LEASE_*` / `SANDBOX_ASSERT_MISMATCH`。ACL 未授：既有 Host transport，handler=0。error 无绝对路径、secret、argv 明文 secret。
- **Mock / 消费方：** focused `FX-ITEM-13-052`。禁止占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049`。不得把 12-005 / 03-010 / 03-012 整页标 ready。
- **版本：** `1`。第三 command、process 写入 default16、`PrologueHost` field、把 OS/secret 当本页成功路径、`006-A` 均为 breaking。CTR-ITEM-13-059 领取 leftover spawn。

### CTR-ITEM-13-059 leftover Host spawn（006 leftover spawn）

`WO-ITEM-13-006` leftover 剩余唯一产品：CTR-ITEM-13-058 asserts 之后真 spawn。OS `sandbox-exec` / secret injection / tree-kill / 14 builtin **out of scope**。禁止 `006-A`。不改 49/16。

- **Surface：** `crates/prologue-host-tauri/src/command.rs` execute 尾部 + `createTauriCommandPort.execute` leftover 六键 receipt。
- **输入 / 输出：** cwd `assert_path` Existing + Execute；仅 `basename="true"` 映射 `/usr/bin/true`。成功 `{schemaVersion:1, classification, exitCode, spawnCount:1, observedBytes, retainedBytes}`。其它 basename=`COMMAND_DENIED` spawn=0。
- **稳定错误：** CTR-ITEM-13-058 码 + `COMMAND_DENIED` + `PATH_*` / `ROOT_INPUT_INVALID`。error/receipt 无绝对路径。
- **Mock / 消费方：** focused `FX-ITEM-13-053`。Rust 真跑 `/usr/bin/true`。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049` / `052`。
- **版本：** `1`。`sandbox-exec` / secret injection / tree-kill / `006-A` 为 breaking。

### CTR-ITEM-13-060 leftover commit checkpointId unique point lookup（13-004 leftover）

`WO-ITEM-13-004` leftover 剩余唯一产品：`lookup_checkpoint_ready` 调用 shipped `lookup_ready_by_checkpoint_id`。secret-scan / Grant 表 / `writeCount=1` **out of scope**。禁止 `004-*`。禁止把 `checkpointRef.id` 当 `snapshot_id` 调 `assert_ready(`。

- **Surface：** `crates/prologue-host-tauri/src/file_write.rs#lookup_checkpoint_ready`。不改 command ID / 49/16。
- **输入 / 输出：** attested `CheckpointAuthority` + `checkpointRef.id`。Ok → 继续后续 lookup。Err → `CHECKPOINT_REQUIRED`，write=0。`checkpointRef.revision` leftover 钉忽略。
- **稳定错误：** `CHECKPOINT_REQUIRED`。不把 `CHECKPOINT_SNAPSHOT_*` 泄漏到公共 commit。
- **Mock / 消费方：** focused `FX-ITEM-13-054` + Rust `item_13_file_write`。FX-048 回归。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049` / `052`。
- **版本：** `1`。改 lookup 顺序 / `assert_ready(` / `004-*` / 标 24-009 ready 为 breaking。

### CTR-ITEM-13-061 leftover commit secret-scan lookup_allow（13-004 leftover）

`WO-ITEM-13-004` leftover 剩余 unique：`lookup_secret_scan_allow` 调用 shipped `secret_scans.lookup_allow`。fingerprint-vs-HOLD / warn override / 生产 plant **out of scope**。禁止 `004-*`。禁止发明 secret-scan command。

- **Surface：** `crates/prologue-host-tauri/src/file_write.rs#lookup_secret_scan_allow`。不改 command ID / 49/16。
- **输入 / 输出：** attested `SecretScanAuthority` + `secretScanDecisionRef.id/revision` + Host `wall_ms`。Ok → 继续 checkpoint lookup。Err → `SECRET_SCAN_REQUIRED`，write=0。
- **稳定错误：** `SECRET_SCAN_REQUIRED`。不把 `SECRET_SCAN_INPUT_INVALID` 泄漏到公共 commit。
- **Mock / 消费方：** focused `FX-ITEM-13-055` + Rust `item_13_file_write`。FX-048 / FX-054 回归。
- **版本：** `1`。改 lookup 顺序 / 新 command / `004-*` 为 breaking。

### CTR-ITEM-13-062 leftover public commit writeCount=1 SWAP（13-004 leftover）

`WO-ITEM-13-004` leftover 历史交付曾把公共 `file_commit_patch_v1` 接到 `apply_held_text_atomically` 并返回 `writeCount=1`。该生产接线已被 CTR-ITEM-13-064 的 F-22 安全 correction 覆盖：公共 command 和 lookup 仍存在，但 fully-authorized input 固定 `PATCH_UNAVAILABLE` 且 write=0。fingerprint-vs-HOLD / warn override / 生产 plant **out of scope**。禁止 `004-*`。

- **Surface：** 已交付 `file_commit_patch_v1` + SWAP。不改 command ID / 49/16。
- **输入 / 输出：** 004-B 十一键。成功 `{schemaVersion:1, classification:"succeeded", proposalRef, snapshotRef, writeCount:1}`。目标 bytes 全等 HOLD `stored_text`。
- **稳定错误：** 既有 CTR-ITEM-13-054 码。缺 Grant/allow/checkpoint 仍 write=0。
- **Mock / 消费方：** focused `FX-ITEM-13-056` + Rust `item_13_file_write`。必须 drive shipped command。
- **版本：** `1`。跳过 lookup 直接 SWAP / `004-*` / 改 49/16 为 breaking。HOLD fingerprint bind 归 `CTR-ITEM-13-063`。

### CTR-ITEM-13-063 leftover commit lookup_allow_bound + HOLD hash（13-004 leftover）

`WO-ITEM-13-004` leftover 剩余 unique：`lookup_secret_scan_allow` 调用 shipped `secret_scans.lookup_allow_bound`，传入 HOLD `stored_text` hash。warn override / 生产 plant **out of scope**。禁止 `004-*`。禁止发明 secret-scan command。不得改 `lookup_allow` 函数体。

- **Surface：** `crates/prologue-host-tauri/src/file_write.rs#lookup_secret_scan_allow`。不改 command ID / 49/16。
- **输入 / 输出：** attested `SecretScanAuthority` + `secretScanDecisionRef.id/revision` + Host `wall_ms` + `contentFingerprint=sha256_digest(HOLD stored_text UTF-8)` + `targetFingerprint=expectedTargetFingerprint` + `rulesetFingerprint=sha256_digest("secret-scan-ruleset.v1")`。Ok → 继续 checkpoint lookup。Err → `SECRET_SCAN_REQUIRED`，write=0。
- **稳定错误：** `SECRET_SCAN_REQUIRED`。不把 `SECRET_SCAN_INPUT_INVALID` 泄漏到公共 commit。
- **Mock / 消费方：** focused `FX-ITEM-13-057` + Rust `item_13_file_write`。FX-048 / 054 / 055 / 056 回归。
- **版本：** `1`。改 lookup 顺序 / 新 command / `004-*` / 改 `lookup_allow` 函数体为 breaking。

### CTR-ITEM-13-064 registered file commit F-22 fail-close correction

`WO-ITEM-13-011` 修正 CTR-ITEM-13-002/036/054 的生产接线，不新增 public surface。调查边界是 macOS existing-file exact-HOLD replace：`renameat` 无条件覆盖 destination；`renameatx_np(RENAME_EXCL)`不能替换 existing target；`RENAME_SWAP` 已先产生双 entry 可见副作用且回滚仍有竞态；`flock`/`fcntl` 对外部 writer 只是 advisory；`fstatat→renameat` 与 `fstatat→unlinkat` 之间没有 identity/content conditional CAS。仅冻结 FD 的 `(dev,ino)` 也不能证明 inode bytes 仍等于 exact HOLD。因此当前原语无法同时满足 exact source bytes、conditional destination replacement 与 owned cleanup，重复 `lstat`/`fstatat` 不构成修复。

已登记的 `file_commit_patch_v1` 保留既有 command、ACL、payload、HOLD/lease/path/Policy/fence/Grant/secret-scan/checkpoint lookup 与错误优先级。最后一个 lookup 成功后进入无 I/O availability gate，固定返回 bounded `PATCH_UNAVAILABLE`。该生产路径不得调用 `apply_held_text_atomically`，不得创建或打开 temp，且不得 write/fsync/rename/unlink target/temp；不产生 `succeeded`、`unknown`、`snapshotRef` 或 `writeCount`。同 inode bytes 篡改、destination replacement、temp-name regular/symlink replacement 均由外部 owner 保持原样，Host 不 post-check、不回滚、不 cleanup。

BEH-ITEM-13-008 的 `actual I/O count=0` 保持原义：Policy 后 ancestor/target drift 由既有 assert 拒绝；若所有 authorization lookup 合法，则 availability gate 仍让 file/process mutation dispatch=0。不把 private temp 定义成“非 target I/O”，因为生产链根本不创建 temp。Crash/recovery、metadata copy、parent fsync、same-target writer lock 与 replay 对本 correction 的 mutation 路径均为 N/A；无副作用可对账或恢复，重试只会再次按当前 gate/lookup 返回错误。恢复写能力必须另立 accepted Contract，提供可证明的 source+destination conditional commit 与 identity-conditional cleanup；不得重新接回 path-based SWAP。

### CTR-ITEM-13-056 ScriptExecutionSpec Domain（007 leftover）

`WO-ITEM-13-007` leftover 剩余唯一产品已交付：Domain `compileScriptExecutionSpecV1`。闭集九键。Host script execute / 14 script out of scope。禁止 `007-A`。

- **Surface：** `packages/sdk/src/agent/domain/script-execution-spec.ts#compileScriptExecutionSpecV1`。无 public export。
- **输入 / 输出：** closed 九键 → frozen spec。`sourceMediaType` 仅 `text/javascript` | `text/x-python`。cwd `kind` 仅 `"directory"`。
- **稳定错误：** `COMMAND_INTENT_INVALID`。`shell` / `eval` / `-e` / `-c` / `origin` extra 非法。
- **Mock / 消费方：** focused `FX-ITEM-13-050`。不得占用 `FX-ITEM-13-003` / `004` / `005` / `049`。
- **版本：** `1`。Host execute / 14 builtin / `007-A` 进入本切片为 breaking。

### CTR-ITEM-13-057 Durable unstarted mutation queue（005 leftover）

`WO-ITEM-13-005` leftover 剩余唯一产品已交付：storage `apply_file_mutation_queue` / `inspect_file_mutation_queue` / `revoke_file_mutation_queue`。同一 005-A 键形，SQLite persist `queued|cancelled`，`SqliteStore::open` 再开后 inspect 仍见原行。started / claim / touch / OS / wrapping 005-A out of scope。禁止 `005-Z`。

- **Surface：** `crates/prologue-storage/src/file_mutation_queue.rs`。无 Host command。无 `COMMAND_NAMES` 新增。
- **输入 / 输出：** apply 六键 → 九键 snapshot；inspect 两键；revoke 三键。FIFO group = attested + `rootRef` exact + path identity。`item_id` leftover 钉 `qitem:` + URL_SAFE_NO_PAD(SHA-256(apply 绑定))。
- **稳定错误：** `QUEUE_INPUT_INVALID` / `QUEUE_ITEM_NOT_FOUND` / `QUEUE_AUTHORITY_INVALID` / `QUEUE_IDEMPOTENCY_CONFLICT` / `QUEUE_UNAVAILABLE` / `QUEUE_PROTOCOL_INVALID`。本刀不发 `QUEUE_NOT_HEAD`。
- **Mock / 消费方：** focused `FX-ITEM-13-051`。不得占用 `FX-ITEM-13-005` / `003` / `008` / `009` / `010`。
- **版本：** `1`。started / OS / Host command / wrapping 005-A / `005-Z` 进入本切片为 breaking。

## CTR-ITEM-13-035 Host MATCH 输入四键 Domain（005-MARK）

`WO-ITEM-13-005-MARK` 已验收 Domain `validateFileMutationQueueMatchInputV1`：闭集四键 MATCH 输入信封。不是 MATCH Host wrap。不是 PEAK wrap。不是 durable。不要冻 13-005 整页。禁止占用 `FX-ITEM-13-005`。

- **Surface：** `packages/sdk/src/agent/domain/mutation-queue-match-input.ts#validateFileMutationQueueMatchInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, queueRef, proposalRef, idempotencyKey}` → frozen 同四键或 `PATCH_INVALID`。
- **稳定错误：** `PATCH_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-13-029`。不要冻 13-005 / 13-004。
- **版本：** `1`。MATCH wrap / PEAK wrap / durable / started / 标 005 ready 为 breaking。

## CTR-ITEM-13-005 CommandPort

```ts
interface AuthorizedExecution<TIntent> {
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  rootRef: ExactRef<"authorized-root">;
  intent: TIntent;
  effectRef: ExactRef<"effect">;
  authorizationGrantRef?: ExactRef<"authorization-grant">;
  policyReceiptRef: ExactRef<"policy-receipt">;
  sandboxLeaseRef: ExactRef<"sandbox-lease">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  secretInjectionPlan?: HostSecretInjectionPlan;
  canonicalInputHash: string;
  idempotencyKey: string;
}
interface HostSecretInjectionPlan {
  consumerRef: ExactRef<"skill"> | ExactRef<"plugin">;
  requirementsFingerprint: string;
  bindings: readonly {
    requirementId: string;
    kind: "environment" | "credential-file";
    injectionName: string;
    bindingRef: ExactRef<"host-secret-binding">;
    expectedBindingRevision: number;
  }[];
}
interface CommandSpec {
  executable: { basename: string };
  argv: readonly string[];
  cwdRef: OpaquePathRef;
  env: Readonly<Record<string, string>>;
  timeoutMs: number;             // 1..600_000
  outputLimitBytes: number;      // 1..16_777_216
}
type CommandIntent = { kind: "execute-program"; spec: CommandSpec };
interface CommandPort {
  execute(input: AuthorizedExecution<CommandIntent>): Promise<HostExecutionReceipt>;
  cancel(input: { executionRef: ExactRef<"host-execution">; expectedRevision: number; operationRef: ExactRef<"operation">; idempotencyKey: string }): Promise<HostExecutionReceipt>;
}
```

`CommandIntent.kind` 必须精确为 `execute-program`；Nexus TaskCommand/CommandRegistry 的产品 DTO 必须先 reshape 为该 typed intent，Host 不接受透传 discriminant 或自由文本命令。`AuthorizedExecution<T>`必含Effect/grant/policy/lease/fence和canonical input hash。P0拒绝shell string、pipe/redirection/substitution、commandline parser与任意`eval/-e/-c`代码参数。`CommandSpec.env` 只允许公开、非敏感的 allowlisted literal；secret 不得出现在该 map、argv、canonical input、Effect summary 或 JS heap。Timeout/cancel终止完整descendant tree；结果known/unknown按ITEM-10。

`HostSecretInjectionPlan` 不是 public/App/Skill DTO，只能由 trusted Runtime composition 根据 ITEM-20/22 的 frozen requirement fingerprint 与 Host 配置生成。Host 在 dispatch 前复验 owner/session/consumer exact ref、requirement id/kind/injection name、binding revision、Effect/Policy/grant/lease/fence 与 executable/interpreter profile；随后把 environment value 直接加入 child environment，或把 credential material 写入 Host-private、per-attempt、read-only ephemeral file 并仅向 child 注入逻辑 env name。SDK/Skill/Plugin/Tool/model 不获得 secret value、binding material 或真实 file path。missing/stale/mismatch/revoked/unsupported 时 process count=0；optional missing 不继承 parent environment、不注入空串。cleanup best effort 不能被宣称为撤销已启动 process，dispatch 后无 receipt 仍按 ITEM-10 reconcile。

Host manifest 还必须对每个 logical executable 注册项声明 immutable executable/launcher fingerprint、允许的 env names、argv validator 与有效上限；dispatch receipt 固定该 `registryFingerprint`。Canonical SDK 上限仍以 `CommandSpec` 为准，具体 Host 可以更窄但不能更宽且必须在 dispatch 前拒绝。Flyleaf/Adeptify migration profile 固定：logical program 名 ≤128 bytes、argv≤64、单 arg≤4,096 bytes、argv 总量≤32 KiB、env names≤16、timeout `1,000..240,000ms`；超出返回 `COMMAND_INTENT_INVALID`，不得截断输入或降级为 shell。

## CTR-ITEM-13-006 ScriptPort (T-16)

```ts
interface ScriptExecutionSpec {
  interpreterRef: ExactRef<"script-interpreter">;
  sourceRef: ExactRef<"result-resource">;
  sourceMediaType: "text/javascript" | "text/x-python";
  argv: readonly string[];
  cwdRef: OpaquePathRef;
  env: Readonly<Record<string, string>>;
  declaredOutputRefs: readonly OpaquePathRef[];
  timeoutMs: number;             // 1..120_000
  outputLimitBytes: number;      // 1..4_194_304
}
interface ScriptPort {
  execute(input: AuthorizedExecution<ScriptExecutionSpec> & {
    outputCheckpointRefs: readonly ExactRef<"checkpoint">[];
  }): Promise<HostExecutionReceipt>;
}
```

P0 interpreters are Host-configured exact executable fingerprints for `node` and `python3`; unavailable显式返回。Source必须authorized encrypted ResultResource、UTF-8、matching MIME、≤65,536 bytes、immutable fingerprint。Host写入private ephemeral file并以`interpreter tempFile argv...`执行；禁止`-e/-c`、stdin code、dynamic interpreter path、shell/eval、package install、implicit network。Source不能从arbitrary path inline读取。

Default Effect class=`unknown`且ask；只有Host-approved immutable script profile可声明更窄class。Declared outputs必须在same root、逐个绑定before-mutation checkpoint并走queue/fingerprint；undeclared file mutation由sandbox拒绝。Temp file不是workspace output且不暴露path。

## CTR-ITEM-13-007 Execution receipts

`HostExecutionReceipt`含execution/effect/policy/fence refs、canonical input fingerprint、Host command registry fingerprint、root/path/executable/interpreter/source fingerprints、checkpoint associations、secret requirement/binding fingerprints 与 injected/denied 状态、monotonic `startedAtMs/endedAtMs`、`not-dispatched | succeeded | failed | unknown` classification、exitCode/signal安全分类、stdout/stderr ResultResourceRefs、每条 stream 的 `observedBytes/retainedBytes/returnedBytes/truncated/lossyUtf8`、`outputAvailable/replayed` 与declared output fingerprints。No raw path/env/secret/binding material/credential-file path/OS stack。

三层 byte truth 不得合并：`observed` 是 child pipe 实际读取总量，`retained` 是在 Host cap 内保留下来的 bytes，`returned` 是经过 redaction/encoding 后通过 ResultResource 暴露的 bytes，必须满足 `observed ≥ retained ≥ returned ≥ 0`；`truncated` 当且仅当 `observed > retained`。无效 UTF-8 不能静默冒充原文：text projection 使用 replacement 时 `lossyUtf8=true`，原始 bytes 只能留在受控 resource/evidence；`outputAvailable=false` 时 refs/returned bytes 必须为空/0，但 observed/retained truth 仍不可伪造。inspect/replay 只能返回同一 input/registry fingerprint 与 terminal receipt，不能重跑命令。

## CTR-ITEM-13-008 Mutation queue

Queue key=`owner + root id/revision + canonical opaque path identity`。同key FIFO；lease有expiry/heartbeat/journal。Claim前复验proposal/fingerprint，commit后原子记录receipt+release。Crash时started无receipt项reconcile，未started项可在lease expiry后重新claim；禁止last-write-wins。

Host-private process-private 表半边见 CTR-ITEM-13-016。该半边不是本条 durable lease/journal，不得把 `restart()` 清空写成 unstarted reclaim。durable unstarted persist 半边见 CTR-ITEM-13-057。claim / started / touch / OS 仍 blocked。

## CTR-ITEM-13-009 Errors

| code | category | retryable | recovery |
|---|---|---:|---|
| `ROOT_INPUT_INVALID` | validation | false | none |
| `ROOT_NATIVE_PICKER_UNAVAILABLE` | unavailable | true | retry/setup |
| `ROOT_SELECTION_DENIED` | policy | true | select another root |
| `ROOT_GRANT_REQUIRED` | policy | true | reauth |
| `ROOT_GRANT_REVOKED` | policy | true | reauth |
| `ROOT_REVISION_CONFLICT` | conflict | true | inspect/reauth |
| `ROOT_IDEMPOTENCY_CONFLICT` | conflict | false | new key |
| `ROOT_PROTOCOL_INVALID` | validation | false | none |
| `PATH_OUTSIDE_ROOT` | policy | false | none |
| `PATH_STALE` | conflict | true | resume |
| `PATH_UNSUPPORTED_TYPE` | validation | false | none |
| `FILE_TOO_LARGE` | validation | false | none |
| `FILE_INPUT_INVALID` | validation | false | none |
| `FILE_CURSOR_INVALID` | validation | false | none |
| `FILE_POLICY_DENIED` | policy | false | none |
| `PATCH_INVALID` | validation | false | none |
| `PATCH_CONFLICT` | conflict | true | resume |
| `PATCH_PROPOSAL_NOT_FOUND` | validation | false | none |
| `PATCH_PROPOSAL_REVOKED` | policy | false | none |
| `PATCH_IDEMPOTENCY_CONFLICT` | conflict | false | new key |
| `PATCH_UNAVAILABLE` | unavailable | true | retry |
| `PATCH_AUTHORITY_INVALID` | unavailable | true | reopen |
| `PATCH_PROTOCOL_INVALID` | validation | false | none |
| `PATCH_ASSERT_MISMATCH` | validation | false | none |
| `QUEUE_INPUT_INVALID` | validation | false | none |
| `QUEUE_ITEM_NOT_FOUND` | validation | false | none |
| `QUEUE_ITEM_CANCELLED` | validation | false | none |
| `QUEUE_NOT_HEAD` | conflict | true | resume |
| `QUEUE_ASSERT_MISMATCH` | validation | false | none |
| `QUEUE_AUTHORITY_INVALID` | unavailable | true | reopen |
| `QUEUE_IDEMPOTENCY_CONFLICT` | conflict | false | new key |
| `QUEUE_UNAVAILABLE` | unavailable | true | retry |
| `QUEUE_PROTOCOL_INVALID` | validation | false | none |
| `CHECKPOINT_REQUIRED` | policy | false | none |
| `CHECKPOINT_STALE` | conflict | true | resume |
| `CHECKPOINT_SCOPE_MISMATCH` | policy | false | none |
| `SECRET_SCAN_REQUIRED` | policy | false | none |
| `SECRET_SCAN_BLOCKED` | policy | false | none |
| `SECRET_SCAN_STALE` | conflict | true | resume |
| `COMMAND_INTENT_INVALID` | validation | false | none |
| `COMMAND_SECRET_LITERAL_DENIED` | policy | false | none |
| `SECRET_BINDING_UNAVAILABLE` | unavailable | false | setup |
| `SECRET_BINDING_MISMATCH` | policy | false | setup |
| `SECRET_INJECTION_UNSUPPORTED` | unavailable | false | setup |
| `COMMAND_DENIED` | policy | false | none |
| `COMMAND_NOT_FOUND` | unavailable | false | none |
| `COMMAND_OPERATION_CONFLICT` | conflict | false | reconcile |
| `COMMAND_TIMEOUT` | unavailable | true | retry |
| `COMMAND_JOURNAL_LOCKED` | unavailable | true | retry |
| `COMMAND_JOURNAL_CORRUPT` | reconciliation | false | reconcile |
| `COMMAND_PLATFORM_UNSUPPORTED` | unavailable | false | none |
| `COMMAND_PROTOCOL_INVALID` | validation | false | none |
| `COMMAND_EXECUTION_UNAVAILABLE` | unavailable | true | retry |
| `SCRIPT_SOURCE_INVALID` | validation | false | none |
| `SCRIPT_INTERPRETER_UNAVAILABLE` | unavailable | false | none |
| `SCRIPT_OUTPUT_UNDECLARED` | policy | false | none |
| `COMMAND_OUTCOME_UNKNOWN` | reconciliation | false | reconcile |
| `FILE_SOURCE_INVALID` | validation | false | none |
| `FILE_SOURCE_REPLACED` | conflict | true | resume |
| `FILE_SOURCE_DENIED` | policy | false | none |
| `FILE_SOURCE_TOO_LARGE` | validation | false | none |
| `FILE_SOURCE_CANCELLED` | unavailable | true | retry |
| `FILE_SOURCE_OUTCOME_UNKNOWN` | reconciliation | false | reconcile |

## CTR-ITEM-13-010 Mock

Mock root/files usevirtual refs/fingerprints/CAS/queue；Mock command/script use scripted receipts、virtual process tree/resource。Mock不得执行真实process或声称symlink/OS sandbox/Keychain enforcement。WO-001真实selected/cancel picker不得用scripted/mock chooser替代；该证明只属于既有`item_13_authorized_root_lifecycle.rs`的`harness=false` main-thread runner，且仅在exact smoke过滤参数与既有opt-in同时满足时执行。

### CTR-ITEM-13-065 leftover unique Memory Mock AuthorizedRoot（13-008-A）

`WO-ITEM-13-008-A` leftover unique：testing `bindMockAuthorizedRootV1`。必须调用 shipped 四 `parse*InputV1`。injected chooser 只返回 virtual `selected|cancelled`。不得 native picker。不得 mock-command-host / ScriptPort / git-read。禁止 `008-A-A`。

- **Surface：** `packages/sdk/src/testing/mock-authorized-root.ts#bindMockAuthorizedRootV1`。无 public export。
- **输入 / 输出：** closed `{ schemaVersion:1, chooser }` → `{ requestGrant, reauthorize, inspect, revoke, restart }`。grant 闭集七键，无 path。mint id=`root:`+递增十进制，不得把 idempotencyKey 写入 id。
- **稳定错误：** factory `RUNTIME_OPTIONS_INVALID`。方法：`ROOT_INPUT_INVALID` / `ROOT_IDEMPOTENCY_CONFLICT` / `ROOT_GRANT_REQUIRED` / `ROOT_REVISION_CONFLICT` / `ROOT_PROTOCOL_INVALID`。禁止发 `ROOT_NATIVE_PICKER_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-13-058`。MemoryHost topology stub 不是本刀。不得占用 `FX-ITEM-13-001`～`013` / `049`～`057`。
- **版本：** `1`。native picker / mock-command-host / `008-A-A` / public testing barrel 进入本切片为 breaking。

### CTR-ITEM-13-066 M3 Authorized Root command source（13-012）

`WO-ITEM-13-012` 唯一拥有 `createM3AuthorizedRootSourceV1`。leftover-pin 10-010 authorized handle 与 16-013 capturing checkpoint 后委托 `compileExecuteProgramIntentV1`。handleDigest 唯一算法见 WO §4（tag `prologue-m3-authorized-root-command-v1\0`）。不 spawn、不写文件、不写 composition。不占用 CTR-ITEM-13-012 Versioning。

- **Surface：** `packages/sdk/src/agent/adapters/m3-authorized-root-source.ts#createM3AuthorizedRootSourceV1`。types/digest 从 `agent/core/index.ts` 具名导出；factory 不得上 barrel。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion}`。`prepare` 五键 → ok handle 或 `ROOT_INPUT_INVALID` / `COMMAND_INTENT_INVALID`。handle 八 own-keys 见 WO §4。
- **稳定错误：** `ROOT_INPUT_INVALID`、`COMMAND_INTENT_INVALID`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-13-059`。后继 14-013 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、Host spawn 进入本页为 breaking。

## CTR-ITEM-13-011 Consumer and owner

App仅触发native root flow/display safe summary。Agent/Tool通过narrow ports；ITEM-14是`packages/sdk/src/tool/adapters/builtin/**`唯一owner。No public direct file/command/script method；catalog不可获得port。

## CTR-ITEM-13-012 Versioning

Host protocol、opaque ref、fingerprint、patch、Command/ScriptSpec、HostSecretInjectionPlan、queue、三层 byte truth、journal/protocol error、receipt、supported interpreter/file/secret injection kinds、file-read cursor/grep `literal-utf8-v1` grammar 与 list/find/grep/readText bounds、file-write `file-write@1` 两 command/ACL 分离与 commit fail-closed lookup 均 versioned。允许 shell/eval、把 checkpoint 或 secret scan decision 改为可选、让 SDK/Skill 读取 secret、继承父进程环境、删除/改写 observed-retained-returned 关系、改变 atomicity/cancel/root lifecycle、把 grep 扩成 regex 或把 Adeptify 合并 search 收回四方法 均属 breaking/security review；新增只读 metadata 可兼容。prepare Domain envelope `replace-text-v1` 改 grammar、把 Host prepare/commit/touch 塞进 CTR-ITEM-13-014 亦属 breaking。commit Domain envelope 十一键改键、把 Host prepare/commit/touch 或 lease lookup 塞进 CTR-ITEM-13-015 亦属 breaking。process-private queue 表六键改键、把 TTL/claim/started/touch 或 `lib.rs` command 塞进 CTR-ITEM-13-016 亦属 breaking。staged-patch 四键改键、把 stored_text / 001-K apply / atomic replace / `lib.rs` 塞进 CTR-ITEM-13-019 亦属 breaking。result-snapshot 四键改键、改 HOLD 四函数体 / atomic replace / `lib.rs` 塞进 CTR-ITEM-13-020 亦属 breaking。write-path 九键改键、把 atomic replace / 内容写 / `lib.rs` 塞进 CTR-ITEM-13-021 亦属 breaking。preflight 十键改键、二次 `assert_active` / atomic replace / `lib.rs` 塞进 CTR-ITEM-13-022 亦属 breaking。held-path 十键改键、改 PATH 函数体 / atomic replace / `lib.rs` 塞进 CTR-ITEM-13-023 亦属 breaking。scan 十一键改键、二次 `assert_active` / 改 PAIR 函数体 / atomic replace / `lib.rs` 塞进 CTR-ITEM-13-024 亦属 breaking。queue-match 四键改键、durable / started / touch / `005-B` / `lib.rs` 塞进 CTR-ITEM-13-025 亦属 breaking。lock 十一键改键、二次 `assert_active` / 改 SCAN/STAGE 函数体 / atomic replace / `lib.rs` 塞进 CTR-ITEM-13-026 亦属 breaking。next 十二键改键、改 SCAN/RESULT 函数体 / atomic replace / `lib.rs` 塞进 CTR-ITEM-13-027 亦属 breaking。bind 十二键改键、durable / started / touch / `005-B` / `lib.rs` 塞进 CTR-ITEM-13-028 亦属 breaking。seal 十三键改键、durable / started / touch / `005-B` / `lib.rs` 塞进 CTR-ITEM-13-029 亦属 breaking。

## CTR-ITEM-13-013 Opaque native file source streaming（M-07 / P0）

```ts
interface OpaqueFileRef {
  readonly ref: ExactRef<"opaque-file">;
  readonly grantRevision: number;
  readonly sourceIdentityFingerprint: string;
}

interface OpaqueFileSourcePort {
  inspect(input: Readonly<{
    owner: OwnerScope;
    sourceRef: OpaqueFileRef;
  }>): Promise<Readonly<{
    sourceIdentityFingerprint: string;
    byteLength: number;
    mediaType: string;
    capabilityReceiptRef: ExactRef<"capability-receipt">;
  }>>;
  streamToResourceStaging(input: Readonly<{
    owner: OwnerScope;
    sourceRef: OpaqueFileRef;
    expectedSourceIdentityFingerprint: string;
    stagingRef: ExactRef<"resource-staging">;
    chunkBytes: 262144;
    maxBytes: number;
    signal?: AbortSignal;
  }>): Promise<Readonly<{
    stagingRef: ExactRef<"resource-staging">;
    sourceIdentityFingerprint: string;
    byteLength: number;
    contentDigest: string;
    chunkCount: number;
    state: "complete" | "cancelled" | "unknown";
    hostReceiptRef: string;
  }>>;
}
```

`OpaqueFileRef` 只能由 trusted native picker或已授权 root 的 file selection签发，绑定 canonical owner、grant revision、file identity与expiry；public/App 永远得不到绝对路径/native handle。Host 在 inspect、open、每次 read 与完成 receipt 前复验 owner/grant/identity/type；replacement、revoke、device/socket/FIFO、sensitive deny、MIME/size drift立即停止。Port 只能把 256 KiB chunks直送 ITEM-04 提供的 opaque staging sink，不能把 file bytes经 JS heap/IPC返回，也不能自行 publish ResultResource。`maxBytes` 必须同时受 caller、Policy与Host capability最窄值限制。取消/崩溃/dispatch后unknown返回可对账receipt，禁止自动重新打开/读取 source。

稳定错误新增 `FILE_SOURCE_INVALID | FILE_SOURCE_REPLACED | FILE_SOURCE_DENIED | FILE_SOURCE_TOO_LARGE | FILE_SOURCE_CANCELLED | FILE_SOURCE_OUTCOME_UNKNOWN`；error/event/evidence仅含opaque ref、size class、count、digest/causeRef。
