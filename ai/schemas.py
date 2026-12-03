# schemas.py
# شكل نتيجة التصنيف + تنظيف النص (مستخدمين في classifier.py و fallback.py)

import re
from typing import Literal, Optional

from pydantic import BaseModel, Field

NeedType = Literal["water", "food", "medical", "shelter", "other"]


class RequestAnalysis(BaseModel):
    need_type: NeedType = Field(description="الاحتياج الأساسي في الرسالة، قيمة واحدة من القائمة")
    is_request: bool = Field(description="true لو الرسالة طلب مساعدة. false لو شكر أو تطوع أو تحية")
    people_count: Optional[int] = Field(default=None, description="عدد الأفراد لو مذكور صراحة أو يتحسب من النص، وإلا null")
    is_vulnerable: bool = Field(description="true لو فيه طفل أو رضيع أو كبير سن أو حامل أو ذوي إعاقة أو مريض مزمن")
    is_urgent: bool = Field(description="true لو فيه خطر على الحياة أو حالة بتسوء دلوقتي")


# ---------- تنظيف النص (مفيد للـ baseline وللـ fallback) ----------
_AR_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")


def normalize(text: str) -> str:
    text = re.sub(r"[\u064B-\u0652\u0640]", "", text)  # التشكيل والتطويل
    text = re.sub("[أإآ]", "ا", text).replace("ة", "ه").replace("ى", "ي")
    return text.translate(_AR_DIGITS).strip()
