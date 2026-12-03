# fallback.py
# تصنيف بالكلمات المفتاحية: بيشتغل لو Gemini وقع، وبيستخدم كـ baseline للمقارنة
# كل الكلمات مكتوبة بعد normalize (ة→ه، أ/إ/آ→ا، ى→ي)

import re
from schemas import RequestAnalysis, normalize

KEYWORDS = {
    "medical": ["دوا", "علاج", "مستشفي", "طبيب", "دكتور", "حروق", "مرهم", "مضاد حيوي", "مريض", "التهاب",
                "جرح", "اتعور", "متعور", "ادويه", "اكسجين", "اتكسرت تقريبا", "نزيف", "بينزف", "اسعاف", "حساسيه", "ربو", "بخاخه", "باراسيتامول", "مسكن",
                "سخن", "اسهال", "ترجيع", "محلول جفاف", "غسيل كلوي", "بتولد", "حامل", "يكشف", "انسولين", "صديد"],
    "water": ["مياه", "ميه", "مية", "ماء", "جركن", "عطشان", "حنفيه", "فلتر", "اقراص تنقيه", "ازايز"],
    "food": ["اكل", "طعام", "غذا", "وجبه", "وجبات", "جعان", "جوع", "عيش", "تموين", "رز", "مكرونه", "عدس",
             "لبن", "حليب", "فراخ", "لحمه", "خضار", "فاكهه", "بسكوت", "كرتونه", "مكلوش", "معلبات", "مكلناش"],
    "shelter": ["مسكن ", "سكن", "منزل", "بيوت", "خيمه", "اتهدم", "تهدم", "اتضربت", "ماوي", "ملجا", "مكان امان",
                "ننام", "نبات", "مبيت", "بطاطين", "بطانيه", "مراتب", "اغطيه", "هدوم شتوي", "اتحرق", "اتشرخت", "مش امن", "مش امنه", "انهيار", "نازحين", "نازحه"],
}
NOT_REQUEST = ["شكرا", "اتطوع", "متطوع", "ربنا يجزيكم"]
VULNERABLE = ["طفل", "اطفال", "عيال", "ولاد", "رضيع", "بنتي", "ابني", "كبير في السن", "جدتي", "جدي",
              "حامل", "بتولد", "ارمله", "مريض سكر", "كرسي متحرك", "كبار السن"]
URGENT = ["بينزف", "نزيف", "مش بيتنفس", "فاقد الوعي", "بتولد", "اسعاف", "اسهال وترجيع"]
WORD_NUMBERS = {"اتنين": 2, "تلاته": 3, "اربعه": 4, "خمسه": 5, "سته": 6, "سبعه": 7, "تمانيه": 8, "تسعه": 9, "عشره": 10}


def _people_count(t: str):
    m = re.search(r"(\d+)\s*(افراد|فرد|نفر|اشخاص|شخص)", t) or re.search(r"(احنا|عددنا|اسره من|عيلتي)\s*(\d+)", t)
    if m:
        return int(m.group(1) if m.group(1).isdigit() else m.group(2))
    return None


def keyword_classify(text: str) -> RequestAnalysis:
    t = normalize(text)
    if any(w in t for w in NOT_REQUEST):
        return RequestAnalysis(need_type="other", is_request=False, is_vulnerable=False, is_urgent=False)
    need = "other"
    for category, words in KEYWORDS.items():  # الترتيب = الأولوية لو فيه أكتر من احتياج
        if any(w in t for w in words):
            need = category
            break
    return RequestAnalysis(
        need_type=need,
        is_request=True,
        people_count=_people_count(t),
        is_vulnerable=any(w in t for w in VULNERABLE),
        is_urgent=any(w in t for w in URGENT),
    )
