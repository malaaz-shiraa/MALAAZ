# priority.py
# AI 2: يحسب priority_score و priority_reason بنفس القاعدة اللي في requests.json
# (اتطابقت مع الـ 200 طلب كلهم 200/200)
#
# الموديل (Gemini) بيطلّع الحقائق من النص بس: need_type, people_count, is_vulnerable, is_urgent
# والحساب نفسه بيتعمل هنا بالكود، عشان يبقى ثابت ومفهوم وسهل تتشرح للجنة التحكيم.

from datetime import datetime, timezone

BASE_SCORE = {"food": 35, "water": 45, "medical": 50, "shelter": 35, "other": 15}
NEED_LABEL_AR = {
    "food": "احتياج غذاء",
    "water": "احتياج مياه",
    "medical": "احتياج طبي",
    "shelter": "احتياج إيواء",
    "other": "احتياج أخرى",
}

VULNERABLE_BONUS = 15      # فئة أولى بالرعاية: أطفال، رضع، كبار سن، حوامل، ذوي إعاقة، مرضى مزمنين
URGENT_BONUS = 15          # حالة عاجلة: خطر على الحياة أو حالة بتسوء دلوقتي
MIN_PEOPLE_FOR_BONUS = 5   # العدد بيتحسب بس من 5 أفراد وطالع
MAX_PEOPLE_BONUS = 15
POINTS_PER_WAITING_DAY = 2
MAX_WAITING_BONUS = 10


def waiting_days(created_at: str, now: datetime | None = None) -> int:
    now = now or datetime.now(timezone.utc)
    created = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
    return max(0, (now - created).days)


def compute_priority(
    need_type: str,
    people_count: int | None,
    is_vulnerable: bool,
    is_urgent: bool,
    days_waiting: int = 0,
    is_request: bool = True,
) -> tuple[int, str]:
    """بترجّع (priority_score, priority_reason)"""
    if not is_request:  # شكر، تطوع، سؤال عام
        return 5, "مش طلب مساعدة"

    score = BASE_SCORE[need_type]
    reasons = [NEED_LABEL_AR[need_type]]

    if is_vulnerable:
        score += VULNERABLE_BONUS
        reasons.append("فئة أولى بالرعاية")
    if is_urgent:
        score += URGENT_BONUS
        reasons.append("حالة عاجلة")
    if people_count and people_count >= MIN_PEOPLE_FOR_BONUS:
        score += min(people_count, MAX_PEOPLE_BONUS)
        reasons.append(f"{people_count} أفراد")
    if days_waiting > 0:
        score += min(days_waiting * POINTS_PER_WAITING_DAY, MAX_WAITING_BONUS)
        reasons.append(f"منتظر من {days_waiting} يوم")

    return min(score, 100), " + ".join(reasons)
