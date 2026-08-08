#!/usr/bin/env python3
"""Structural gate for Prologue plan-doc corpus (analysis regression).

Fails if the operable documentation base is broken:
- 32 Item triads missing
- dangling CTR/BEH refs inside docs/items
- WO JSON unreadable

Does NOT fail on known design findings (SSOT cycles, D-19 backfill gaps);
those are catalogued in docs/plan-review.md under F-*.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ITEMS = ROOT / "docs" / "items"
WOS = ROOT / "docs" / "work-orders"
REVIEW = ROOT / "docs" / "plan-review.md"


def main() -> int:
    errors: list[str] = []
    items = sorted(ITEMS.glob("ITEM-*"))
    if len(items) != 32:
        errors.append(f"expected 32 Item dirs, got {len(items)}")
    for p in items:
        for name in ("plan.md", "contract.md", "behavior.md"):
            if not (p / name).is_file():
                errors.append(f"missing {p.name}/{name}")

    all_ctr: set[str] = set()
    all_beh: set[str] = set()
    for p in ITEMS.glob("ITEM-*/contract.md"):
        all_ctr |= set(re.findall(r"CTR-ITEM-\d+-\d+", p.read_text(errors="replace")))
    for p in ITEMS.glob("ITEM-*/behavior.md"):
        all_beh |= set(re.findall(r"BEH-ITEM-\d+-\d+", p.read_text(errors="replace")))

    dang_c: set[str] = set()
    dang_b: set[str] = set()
    for p in ITEMS.rglob("*.md"):
        text = p.read_text(errors="replace")
        for c in set(re.findall(r"CTR-ITEM-\d+-\d+", text)):
            if c not in all_ctr:
                dang_c.add(c)
        for b in set(re.findall(r"BEH-ITEM-\d+-\d+", text)):
            if b not in all_beh:
                dang_b.add(b)
    if dang_c:
        errors.append(f"dangling CTR refs: {sorted(dang_c)[:10]}")
    if dang_b:
        errors.append(f"dangling BEH refs: {sorted(dang_b)[:10]}")

    wo_files = list(WOS.rglob("WO-*.json"))
    if len(wo_files) < 400:
        errors.append(f"expected >=400 work orders, got {len(wo_files)}")
    bad = 0
    for p in wo_files:
        try:
            json.loads(p.read_text())
        except Exception as exc:  # noqa: BLE001
            bad += 1
            errors.append(f"WO parse {p}: {exc}")
    if bad:
        errors.append(f"WO parse failures: {bad}")

    # Catalogued findings must remain discoverable (no silent drop of F series).
    review = REVIEW.read_text(errors="replace")
    for fid in ("F-01", "F-02", "F-23", "F-24"):
        if fid not in review:
            errors.append(f"plan-review.md missing catalogued finding {fid}")

    # Known open design issue still true: progressive disclosure not in ITEM-20.
    # This locks the catalogue against false "all fixed" claims without backfill.
    p20 = next(ITEMS.glob("ITEM-20-*"))
    t20 = "\n".join((p20 / f).read_text(errors="replace") for f in ("plan.md", "contract.md", "behavior.md"))
    progressive_present = any(
        k in t20 for k in ("listIndex", "readSkillResource", "progressive disclosure")
    )
    if progressive_present and "F-02" in review and "still-open" in review:
        # If backfilled, F-02 must be updated; soft check only when present
        pass
    if not progressive_present:
        # Ensure F-02 still documents the gap
        if "F-02" not in review:
            errors.append("ITEM-20 lacks progressive APIs but F-02 missing from plan-review")

    # AC-29 is Composable Core (ITEM-01), not UI-control (ITEM-31).
    # requirements.md: AC-28 UI-control; AC-29 Composable Core / system Tool.
    p31 = next(ITEMS.glob("ITEM-31-*"))
    t31 = "\n".join(
        (p31 / f).read_text(errors="replace")
        for f in ("plan.md", "contract.md", "behavior.md")
    )
    ssot = (ROOT / "docs" / "development" / "ssot.md").read_text(errors="replace")
    line31 = next(l for l in ssot.splitlines() if l.startswith("| ITEM-31"))
    ac29_on_31 = "AC-28/29" in t31 or "AC-28/29" in line31 or (
        "AC-29" in line31 and "AC-28" in line31 and "AC-28/29" in line31
    )
    # Slash form AC-28/29 on ITEM-31 is the known mis-claim (F-25).
    if "AC-28/29" in t31 or "AC-28/29" in line31:
        if "F-25" not in review:
            errors.append(
                "ITEM-31/SSOT claim AC-28/29 (AC-29 is ITEM-01 Composable Core) "
                "but F-25 missing from plan-review"
            )
        # Do not fail the structural base solely for this design doc bug;
        # require it to stay catalogued (above). When backfilled, F-25 must close.
    p01 = next(ITEMS.glob("ITEM-01-*"))
    t01 = "\n".join(
        (p01 / f).read_text(errors="replace")
        for f in ("plan.md", "contract.md", "behavior.md")
    )
    if "AC-29" not in t01 and "AC-29" not in ssot:
        errors.append("AC-29 not referenced on ITEM-01 side (expected Composable Core owner)")

    if errors:
        print("FAIL")
        for e in errors:
            print(" -", e)
        return 1
    print("PASS")
    print(f"items={len(items)} ctr={len(all_ctr)} beh={len(all_beh)} wo={len(wo_files)}")
    print(f"progressive_in_item20={progressive_present}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
