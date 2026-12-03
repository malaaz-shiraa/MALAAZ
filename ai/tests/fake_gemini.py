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
