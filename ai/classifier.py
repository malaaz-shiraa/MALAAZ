# classifier.py
# AI 1: تصنيف نص الطلب لـ need_type + استخراج الحقائق اللي priority.py محتاجها
# الحقول والقيم ماشية على malaz-data-schema.md (need_type: water / food / medical / shelter / other)

import os
import time

from dotenv import load_dotenv
from google import genai
from google.genai import errors, types
from pydantic import BaseModel

from schemas import RequestAnalysis

load_dotenv()
MODEL_NAME = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")  # نفس الموديل اللي اشتغل معاكي في test_API.py
# MALAZ change: the client is created on first use, not at import time, so
# this module (and its prompt) can be imported without an API key. The
# offline tools (evaluate.py, main.py) behave exactly as before.
_client = None


def get_client():
    global _client
    if _client is None:
        _client = genai.Client(
            api_key=os.getenv("GEMINI_API_KEY"),
            http_options=types.HttpOptions(timeout=60000),
        )
    return _client

SYSTEM_PROMPT = """
أنت جزء من منصة "ملاذ" لتنظيم المساعدات للمتضررين في مصر.
اقرأ رسالة المواطن (غالبًا بالعامية المصرية، وأحيانًا بأخطاء إملائية أو فصحى) واستخرج المطلوب.

need_type (اختار الاحتياج الأساسي الواحد):
- food: أكل أو جوع أو تموين أو حليب أطفال أو عيش أو وجبات
- water: مياه شرب أو مياه نظيفة أو فلتر أو أقراص تنقية أو حنفية عطلانة
- medical: إصابة أو مرض أو دواء أو مستلزمات طبية أو كشف أو ولادة أو إسعاف أو أكسجين
- shelter: مكان للنوم أو الإقامة، بيت اتهدم أو مش آمن، خيمة، وكمان بطاطين ومراتب وهدوم شتوي
  وإصلاح شباك أو باب بيدخل منه البرد، وحمامات وخصوصية في مكان الإيواء
- other: أي طلب تاني (حفاضات، كرسي متحرك، أنبوبة غاز، ورق رسمي، أكل حيوانات، السؤال عن أهل مفقودين،
  سؤال عن معلومة زي "فين أقرب مستشفى") أو رسالة مش طلب

قواعد:
1. صنّف حسب الحاجة اللي المواطن طالبها، مش حسب الكلمات اللي في الرسالة.
   "انا حامل ومش لاقية اكل" = food. "مريضة سكر ومحتاجة اكل مناسب" = food. "وجبة سخنة" = food.
2. لو طالب أكتر من حاجة، خد أول حاجة اتذكرت: "محتاجين اكل ومية وبطاطين" = food.
   الاستثناء: لو فيه حالة طبية عاجلة، يبقى medical.
3. people_count: "احنا ٥" = 5، "انا ومراتي وبنتي" = 3، "أسرة من ٤" = 4، "عيلتين" = null لأن العدد مش معروف.
4. is_vulnerable: أطفال أو عيال أو رضيع أو كبار سن أو حامل أو مريض مزمن أو ذوي إعاقة أو أرملة لوحدها مع عيال.
5. is_urgent: نزيف، ولادة دلوقتي، مش بيتنفس، فقدان وعي، اسهال وترجيع عند طفل، كسر أو إصابة محتاجة إسعاف.
6. شكر أو تطوع أو تحية: need_type = other و is_request = false.
"""

class BatchItem(RequestAnalysis):
    index: int


class BatchResult(BaseModel):
    results: list[BatchItem]


def _call_gemini(contents: str, schema, retries: int = 4) -> str:
    """بتكلم Gemini وبتتعامل مع زحمة السيرفر وحد الطلبات (429) زي llm_classification.py"""
    for attempt in range(retries):
        try:
            response = get_client().models.generate_content(
                model=MODEL_NAME,
                contents=contents,
                config={
                    "system_instruction": SYSTEM_PROMPT,
                    "temperature": 0,
                    "response_mime_type": "application/json",
                    "response_schema": schema,
                },
            )
            return response.text
        except errors.ClientError as e:
            if e.code == 429 and attempt < retries - 1:
                print("Rate limit reached. Waiting 65 seconds...")
                time.sleep(65)
            else:
                raise  # مفتاح غلط أو اسم موديل غلط: مفيش فايدة من إعادة المحاولة
        except errors.ServerError:
            if attempt == retries - 1:
                raise
            wait = 5 * (2 ** attempt)
            print(f"Server busy. Retrying in {wait} seconds...")
            time.sleep(wait)
    raise RuntimeError("Gemini فضل مشغول بعد كل المحاولات")


def classify(text: str) -> RequestAnalysis:
    """رسالة واحدة (بيستخدمها main.py لما مواطن يبعت طلب)"""
    return RequestAnalysis.model_validate_json(_call_gemini(text, RequestAnalysis))


def classify_batch(texts: list[str]) -> list[RequestAnalysis]:
    """
    كذا رسالة في طلب واحد. للتقييم: 200 رسالة على دفعات 20 = 10 طلبات بس بدل 200،
    وده اللي هيخليكي متخبطيش في حد الطلبات المجاني.
    """
    numbered = "\n".join(f"{i}. {t}" for i, t in enumerate(texts))
    prompt = (
        "حلل كل رسالة من الرسائل دي لوحدها، ورجّع نتيجة لكل رسالة "
        "بنفس رقمها في الحقل index:\n\n" + numbered
    )
    result = BatchResult.model_validate_json(_call_gemini(prompt, BatchResult))
    by_index = {item.index: RequestAnalysis(**item.model_dump(exclude={"index"})) for item in result.results}

    output = []
    for i, text in enumerate(texts):
        if i in by_index:
            output.append(by_index[i])
        else:  # لو الموديل نسي رسالة، نصنفها لوحدها
            output.append(classify(text))
    return output


def safe_classify(text: str) -> RequestAnalysis:
    """بيحاول مع Gemini، ولو فشل بيرجع لتصنيف الكلمات المفتاحية عشان الطلب ميضيعش"""
    try:
        return classify(text)
    except Exception as error:
        print(f"Gemini failed, using keywords: {error}")
        from fallback import keyword_classify
        return keyword_classify(text)
