#!/usr/bin/env python3
"""Structural checks for docs/product/plan-review.md (design-audit deliverable).

This is not a product-runtime test; it gates the plan-review catalogue used as
the discovery sink for original design gaps (R1..Rn + saturation verdict).
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLAN_REVIEW = ROOT / "docs" / "product" / "plan-review.md"


def main() -> int:
    text = PLAN_REVIEW.read_text(encoding="utf-8")
    table_ids = [int(m.group(1)) for m in re.finditer(r"^\| R(\d+) \|", text, re.M)]
    if not table_ids:
        print("FAIL: no R-table rows found", file=sys.stderr)
        return 1

    table_ids_sorted = sorted(table_ids)
    if table_ids_sorted != list(range(table_ids_sorted[0], table_ids_sorted[-1] + 1)):
        missing = [
            i
            for i in range(table_ids_sorted[0], table_ids_sorted[-1] + 1)
            if i not in set(table_ids_sorted)
        ]
        print(f"FAIL: non-contiguous R-ids, missing {missing}", file=sys.stderr)
        return 1

    if table_ids_sorted[0] != 1:
        print(f"FAIL: catalogue must start at R1, got R{table_ids_sorted[0]}", file=sys.stderr)
        return 1

    if table_ids_sorted[-1] < 115:
        print(
            f"FAIL: expected catalogue at least through R115 after saturation work, got R{table_ids_sorted[-1]}",
            file=sys.stderr,
        )
        return 1

    required_phrases = [
        "发现饱和裁定",
        "不再发现可新增的 plan-review 条目",
        "SDK 边界",
        "原始方案审计摘要",
        "应保留的原设计",
    ]
    for phrase in required_phrases:
        if phrase not in text:
            print(f"FAIL: missing required section/phrase: {phrase!r}", file=sys.stderr)
            return 1

    # Known original-doc defects must remain mapped (catalogue still points at them)
    for rid in ("R55", "R56", "R57", "R58", "R85", "R99", "R115"):
        if rid not in text:
            print(f"FAIL: expected residual-mapping id {rid} present", file=sys.stderr)
            return 1

    # Saturation must explicitly disclaim that original docs are defect-free
    if "不表示原始方案已无缺陷" not in text:
        print("FAIL: saturation must disclaim 'original design has no defects'", file=sys.stderr)
        return 1

    print(
        f"PASS: plan-review catalogue R{table_ids_sorted[0]}–R{table_ids_sorted[-1]} "
        f"({len(table_ids_sorted)} rows); saturation verdict present"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
