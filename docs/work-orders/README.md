# Prologue Work Orders

This directory is the immutable execution-authorization index for ITEM-01 through ITEM-30.

- Canonical schema: `docs/development/schemas/work-order.schema.json`
- Evidence schema: `docs/development/schemas/work-order-evidence.schema.json`
- Delivery truth and live state: `docs/development/ssot.md`
- Generated draft set: 388 Work Orders for all 346 Action IDs. One Action may have multiple Work Orders only where priority/release or exclusive write boundaries require an explicit slice.
- Priority split: governance 12, P0 258, P1 96, P2 22.
- Release split: M1 6, M2 80, M3 42, M4 12, M5 42, M6 60, M7 23, M8 31, V1.x 70, P2 22.
- Mixed-priority Actions use explicit `-A/-B` artifacts; each artifact declares one `deliveryPriority`, one `releaseTarget`, and a non-overlapping write allowlist.
- Every artifact is `draft` while its Item remains non-ready, a relevant decision is unconfirmed, or `gpt-5.6-luna/max` is unavailable.

Each JSON file binds exactly one Action to source digests, exact decision-row digests, requirements, exact Contract/Behavior IDs, one primary output, an exclusive write allowlist, stable fixtures, executable `program + args` validations, failure/reconciliation rules, and Luna Max → Sol XHigh evidence handoff.

Do not edit a dispatched Work Order in place. Reissue it with an incremented revision and supersede the old artifact. Execution progress and acceptance belong in the Evidence Manifest; Item status belongs only in SSOT.
