# Fake google-genai client for tests: no network, synthetic text only.
# It stands in for client.models.generate_content and records each call.
# Markers in the synthetic text select failure modes ("#quota", ...);
# otherwise a tiny rule set produces a well-formed answer.

import json
import re
import time

from google.genai import errors


class _Response:
    def __init__(self, text):
        self.text = text


def _answer(text: str) -> dict:
    need = "other"
    for word, kind in (("بينزف", "medical"), ("دوا", "medical"), ("مياه", "water"),
                       ("أكل", "food"), ("خيمة", "shelter"), ("بطاطين", "shelter")):
        if word in text:
            need = kind
            break
    count = re.search(r"احنا (\d+)", text)
    return {
        "need_type": need,
        "is_request": "شكرا" not in text,
        "people_count": int(count.group(1)) if count else None,
        "is_vulnerable": bool(re.search(r"طفل|عيال|رضيع", text)),
        "is_urgent": "بينزف" in text,
    }


def _turn(contents: str) -> dict:
    """A tiny synthetic stand-in for the conversation model."""
    data = json.loads(contents.split("\n", 1)[1])
    text, context = data["message"], data["context"]
    draft, pending = context["draft"], context["pending_field"]
    add, remove = [], []
    for word, kind in (("بينزف", "medical"), ("دوا", "medical"), ("مياه", "water"), ("mayya", "water"),
                       ("أكل", "food"), ("بطاطين", "shelter"), ("خيمة", "shelter")):
        negated = re.search(rf"مش محتاجين {word}", text)
        if word in text:
            (remove if negated else add).append(kind)
    add = [n for n in dict.fromkeys(add) if n not in remove]
    remove = list(dict.fromkeys(remove))
    value, status = None, "not_mentioned"
    explicit = re.search(r"احنا (\d+)|(\d+) أفراد", text)
    if explicit:
        value, status = int(explicit.group(1) or explicit.group(2)), "stated"
    elif "طفلين" in text:
        value, status = 3, "proposed"
    elif text.strip() == "أيوه" and draft["people_count_status"] == "proposed":
        value, status = draft["people_count"], "stated"
    elif "مش متأكد" in text and pending == "people_count":
        status = "declined"
    elif pending == "people_count" and re.fullmatch(r"\s*(\d+)\s*", text):
        value, status = int(text.strip()), "stated"
    intent, topic = "describe_need" if add or remove else "unclear", None
    if "؟" in text and ("كود" in text or "اتابع" in text):
        intent, topic, add, remove = "question", "tracking", [], []
    elif "ماتش" in text:
        intent = "out_of_scope"
    elif text.strip() in ("السلام عليكم", "اهلا"):
        intent = "greeting"
    elif status in ("stated", "declined") and not add:
        intent = "answer"
    if text.startswith("لا ") and status == "stated":
        intent = "correction"
    question_field, question_text = None, None
    if add and status == "not_mentioned" and draft["people_count_status"] == "not_mentioned":
        question_field, question_text = "people_count", "كام واحد معاكم؟"
    if "#unsafe-question" in text:
        question_field, question_text = "people_count", "اتصل على 0100 وقولنا العدد"
    location_hint = None
    for loc in ("مدينة نصر", "6 أكتوبر", "القاهرة", "الجيزة", "الإسكندرية", "الدقي", "المعادي"):
        if loc in text:
            location_hint = loc
            break
    if "#unsafe-location" in text:
        location_hint = "https://evil.example/cairo"
    return {
        "intent": intent,
        "need_types_add": add,
        "need_types_remove": remove,
        "people_count_value": value,
        "people_count_status": status,
        "adds_detail": bool(add or remove) or (pending in (None, "description", "needs") and intent not in ("greeting", "question", "out_of_scope")),
        "is_urgent": "بينزف" in text,
        "faq_topic": topic,
        "location_hint": location_hint,
        "confidence_need_types": 0.9 if add else 0.0,
        "confidence_people_count": 0.9 if status == "stated" else 0.5,
        "next_question_field": question_field,
        "next_question_text": question_text,
        "suggested_replies": [],
    }


class FakeModels:
    def __init__(self, delay_s: float = 0.0):
        self.calls = []
        self.delay_s = delay_s

    def generate_content(self, *, model, contents, config):
        self.calls.append({"model": model, "contents": contents, "config": config})
        text = contents
        if "#timeout" in text:
            time.sleep(self.delay_s or 5)
        if "#quota" in text:
            raise errors.ClientError(429, {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": "quota"}})
        if "#rejected" in text:
            raise errors.ClientError(400, {"error": {"code": 400, "status": "INVALID_ARGUMENT", "message": "bad"}})
        if "#unavailable" in text:
            raise errors.ServerError(503, {"error": {"code": 503, "status": "UNAVAILABLE", "message": "busy"}})
        if "#connection" in text:
            raise ConnectionError("connection refused")
        if "#invalid-json" in text:
            return _Response("this is not json")
        if getattr(config.get("response_schema"), "__name__", "") == "GeminiTurn":
            body = _turn(text)
            if "#extra-field" in text:
                body["center_id"] = "c1"
            if "#bad-topic" in text:
                body["intent"], body["faq_topic"] = "question", "weather"
            if "#overlap" in text:
                body["need_types_add"], body["need_types_remove"] = ["food"], ["food"]
            if "#count-mismatch" in text:
                body["people_count_value"], body["people_count_status"] = 4, "not_mentioned"
            if "#string-bool" in text:
                body["is_urgent"] = "true"
            if "#topic-without-question" in text:
                body["faq_topic"] = "privacy"
            return _Response(json.dumps(body, ensure_ascii=False))
        body = _answer(text)
        if "#string-bool" in text:
            body["is_urgent"] = "true"
        if "#count-0" in text:
            body["people_count"] = 0
        if "#count-9000" in text:
            body["people_count"] = 9000
        if "#extra-field" in text:
            body["tracking_code"] = "MZ-0000"
        if "#unknown-need" in text:
            body["need_type"] = "cash"
        return _Response(json.dumps(body, ensure_ascii=False))


class FakeClient:
    def __init__(self, delay_s: float = 0.0):
        self.models = FakeModels(delay_s)
