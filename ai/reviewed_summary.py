# reviewed_summary.py
# Same rule as MALAZ's server/src/modules/ai/reviewed-summary.js. The
# assistant submits the request text as:
#   [ملخص راجعه المواطن] الاحتياجات: مياه، مأوى | عدد الأشخاص: 5
#   <the citizen's own words, verbatim>
# The first line is what the citizen reviewed and confirmed; it supersedes
# retracted or corrected statements in the free text. The primary need is
# the most critical confirmed need (medical > water > food > shelter > other).

import re
from dataclasses import dataclass
from typing import Optional

UNKNOWN = "غير محدد"
LABELS = {"أكل": "food", "مياه": "water", "علاج أو دواء": "medical", "مأوى": "shelter", "مساعدة تانية": "other"}
CRITICALITY = ["medical", "water", "food", "shelter", "other"]
LINE = re.compile(rf"^\[ملخص راجعه المواطن\] الاحتياجات: (.+) \| عدد الأشخاص: (\d{{1,3}}|{UNKNOWN})$")


@dataclass(frozen=True)
class ReviewedSummary:
    need_types: list
    people_count: Optional[int]


def parse_reviewed_summary(text: str) -> Optional[ReviewedSummary]:
    first = (text or "").split("\n", 1)[0].strip()
    match = LINE.match(first)
    if not match:
        return None
    needs = []
    if match.group(1) != UNKNOWN:
        labels = [label.strip() for label in match.group(1).split("، ")]
        needs = [LABELS.get(label) for label in labels]
        if None in needs or len(set(needs)) != len(needs):
            return None
    people = None
    if match.group(2) != UNKNOWN:
        people = int(match.group(2))
        if not 1 <= people <= 500:
            return None
    return ReviewedSummary(needs, people)


def primary_need(need_types: list) -> Optional[str]:
    return next((need for need in CRITICALITY if need in need_types), None)
