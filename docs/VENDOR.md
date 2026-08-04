# Source inventory and reuse ledger

Status: Proposed
Last updated: 2026-08-04
Owner: Prologue maintainers

This file is the only registry for external source provenance. A source may inform behavior without authorizing source reuse. Any vendored file must be added here **before** it enters the repository, with an exact revision, license, copied paths, modifications, notices, and written authorization where required.

## Current rule

No third-party or Adeptify source has been vendored into Prologue. The repository currently contains design documents only.

| Source | Local reference | Audited revision | License observed | Permitted use now | Source copying status |
|--------|-----------------|------------------|------------------|-------------------|-----------------------|
| Adeptify | `/Users/yijunwang/code/adeptify` | `409f9ff2e` | Proprietary / `UNLICENSED` package metadata | Primary behavioral and migration baseline; authorized minimum file-level vendor-in for the replacement SDK | Authorized by the author; no files copied yet, and every future copy still requires an approved entry below |
| Pi | `/Users/yijunwang/code/reference/pi` | `32850ef7` | MIT | Behavioral reference; compatible reuse is possible only after per-file provenance and notice review | Not approved or copied |
| qm | `/Users/yijunwang/code/reference/qm` | `7f2c9163` | MIT | Behavioral reference; compatible reuse is possible only after per-file provenance and notice review | Not approved or copied |
| CodePilot | `/Users/yijunwang/reference/CodePilot` | `73a7f880` | BUSL-1.1; Change Date 2029-03-16 | Clean-room behavioral reference only | **Forbidden**: no source, fixture, internal API shape, or recognizable implementation copying |
| Market products/specifications | See `market-reference.md` | Page/version recorded per entry | Varies | Public behavior and protocol reference | No source copying |

## Admission contract

A vendoring proposal is rejected unless it records all of the following:

1. Source repository and immutable revision.
2. Exact file list and originating paths.
3. Applicable license and required notices.
4. Why independent implementation is insufficient.
5. Written authorization when the source is proprietary or its default license is incompatible.
6. Prologue destination paths and a modification summary.
7. Test evidence proving the copied code is isolated behind a Prologue-owned contract.
8. A maintainer approval entry below.

Moving or renaming code never changes its copyright or license. Architectural similarity and public behavior are not treated as source authorization.

## Authorization record

| Date | Source | Grant | Current publication assumption |
|------|--------|-------|--------------------------------|
| 2026-08-04 | Adeptify | 一骏以 Adeptify 作者身份明确确认 Prologue 为替换 SDK 可以复制、修改和再发布相关源码 | Prologue remains private/proprietary through RC; a future public license requires a separate compatibility review |

## Approved vendored entries

None.

## Pending publication decision

- Prologue: select a public repository/package license before any public release. This does not block the private/proprietary RC or approved Adeptify vendor slices.

## Change log

| Date | Change |
|------|--------|
| 2026-08-04 | Recorded the Adeptify author's authorization; retained the per-file admission gate and private/proprietary RC assumption. |
| 2026-08-04 | Created the source inventory; recorded zero vendored code and the Adeptify/CodePilot blockers. |
