# Tests of POST /v1/conversation/turn. No network: Gemini is faked
# (tests/fake_gemini.py). Synthetic text only.

import json
import logging

import pytest
from fastapi.testclient import TestClient

from assess_api import create_app
from assess_core import GeminiAnalyzer, Settings
from conversation_core import SYSTEM_PROMPT, GeminiTurn
from fake_gemini import FakeClient

TOKEN = "test-token-" + "x" * 32
AUTH = {"Authorization": f"Bearer {TOKEN}"}
FRESH = {"has_description": False, "need_types": [], "people_count": None, "people_count_status": "not_mentioned"}


def make(env=None, delay_s=0.0):
    settings = Settings.from_env({
        "MALAZ_AI_SERVICE_TOKEN": TOKEN, "GEMINI_ENABLED": "1", "GEMINI_MODEL": "fake-gemini-test",
        "GEMINI_API_KEY": "fake-key", "ASSESS_DEADLINE_MS": "300", "CONVERSATION_DEADLINE_MS": "300", **(env or {}),
    })
    fake = FakeClient(delay_s=delay_s)
    return TestClient(create_app(settings, GeminiAnalyzer(settings, client_factory=lambda: fake))), fake


def turn(client, message, pending=None, draft=None, asked=None):
    body = {"message": message, "context": {"pending_field": pending, "draft": draft or FRESH, "asked": asked or []}}
    return client.post("/v1/conversation/turn", json=body, headers=AUTH)


CONTRACT_KEYS = {"intent", "need_types", "people_count", "adds_detail", "is_urgent", "faq_topic", "location_hint",
                 "confidence", "next_question", "suggested_replies", "provider", "provider_version", "fallback_used"}


def test_complete_description_with_several_needs_and_a_count():
    client, fake = make()
    response = turn(client, "احنا 6 ومحتاجين أكل ومياه")
    assert response.status_code == 200
    body = response.json()
    assert set(body) == CONTRACT_KEYS
    assert body["need_types"] == {"add": ["water", "food"], "remove": []} or set(body["need_types"]["add"]) == {"water", "food"}
    assert body["people_count"] == {"value": 6, "status": "stated"}
    assert body["provider"] == "gemini" and body["provider_version"] == "fake-gemini-test"
    assert body["fallback_used"] is False
    call = fake.models.calls[0]
    assert call["config"]["system_instruction"] == SYSTEM_PROMPT
    assert call["config"]["response_schema"] is GeminiTurn
    assert call["config"]["temperature"] == 0
    # Only the message and the structured context reach the model.
    sent = json.loads(call["contents"].split("\n", 1)[1])
    assert set(sent) == {"message", "context"}


def test_incomplete_description_gets_a_safe_model_question():
    client, _ = make()
    body = turn(client, "محتاجين مياه").json()
    assert body["people_count"]["status"] == "not_mentioned"
    assert body["next_question"] == {"field": "people_count", "text": "كام واحد معاكم؟"}


def test_unsafe_model_question_is_dropped():
    client, _ = make()
    assert turn(client, "محتاجين مياه #unsafe-question").json()["next_question"] is None


def test_implied_count_is_proposed_then_confirmed():
    client, _ = make()
    assert turn(client, "عندي طفلين ومحتاج أكل").json()["people_count"] == {"value": 3, "status": "proposed"}
    proposal = {**FRESH, "has_description": True, "people_count": 3, "people_count_status": "proposed"}
    assert turn(client, "أيوه", "people_count", proposal).json()["people_count"] == {"value": 3, "status": "stated"}


def test_correction_negation_unknown_count_greeting_question_out_of_scope_urgent():
    client, _ = make()
    stated = {**FRESH, "has_description": True, "need_types": ["food"], "people_count": 3, "people_count_status": "stated"}
    correction = turn(client, "لا احنا 5 مش 3", "review", stated).json()
    assert correction["intent"] == "correction" and correction["people_count"] == {"value": 5, "status": "stated"}
    assert turn(client, "مش محتاجين أكل", "review", stated).json()["need_types"] == {"add": [], "remove": ["food"]}
    assert turn(client, "مش متأكد", "people_count", {**FRESH, "has_description": True}).json()["people_count"]["status"] == "declined"
    assert turn(client, "السلام عليكم").json()["intent"] == "greeting"
    question = turn(client, "ازاي اتابع طلبي بالكود؟").json()
    assert (question["intent"], question["faq_topic"]) == ("question", "tracking")
    assert turn(client, "مين هيكسب الماتش؟").json()["intent"] == "out_of_scope"
    assert turn(client, "ابني بينزف").json()["is_urgent"] is True


@pytest.mark.parametrize("marker", ["#extra-field", "#bad-topic", "#overlap", "#count-mismatch", "#string-bool",
                                    "#topic-without-question", "#invalid-json"])
def test_invalid_model_output_is_rejected(marker, caplog):
    client, _ = make()
    with caplog.at_level(logging.WARNING):
        response = turn(client, f"محتاجين مياه {marker}")
    assert response.status_code == 502
    assert response.json() == {"error": {"code": "MODEL_OUTPUT_INVALID"}}
    assert "محتاجين" not in " ".join(r.getMessage() for r in caplog.records)


@pytest.mark.parametrize("marker,status,code", [("#quota", 429, "GEMINI_QUOTA"), ("#unavailable", 503, "GEMINI_UNAVAILABLE"),
                                                ("#connection", 503, "GEMINI_UNAVAILABLE")])
def test_provider_failures_are_controlled(marker, status, code):
    client, _ = make()
    response = turn(client, f"محتاجين مياه {marker}")
    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert "محتاجين" not in response.text


def test_timeout_is_bounded():
    client, _ = make(delay_s=2)
    assert turn(client, "محتاجين مياه #timeout").status_code == 504


def test_disabled_gemini_never_calls_out():
    settings = Settings.from_env({"MALAZ_AI_SERVICE_TOKEN": TOKEN})
    fake = FakeClient()
    client = TestClient(create_app(settings, GeminiAnalyzer(settings, client_factory=lambda: fake)))
    assert turn(client, "محتاجين مياه").json() == {"error": {"code": "GEMINI_DISABLED"}}
    assert fake.models.calls == []


@pytest.mark.parametrize("body", [
    {"message": "x", "context": {"pending_field": None, "draft": FRESH, "asked": []}, "center_id": "c1"},
    {"message": "", "context": {"pending_field": None, "draft": FRESH, "asked": []}},
    {"message": "x" * 2001, "context": {"pending_field": None, "draft": FRESH, "asked": []}},
    {"message": "x", "context": {"pending_field": "submit", "draft": FRESH, "asked": []}},
    {"message": "x", "context": {"pending_field": None, "draft": {**FRESH, "people_count": 4}, "asked": []}},
    {"message": "x", "context": {"pending_field": None, "draft": {**FRESH, "need_types": ["cash"]}, "asked": []}},
    {"message": "x", "context": {"pending_field": None, "draft": {**FRESH, "latitude": 30}, "asked": []}},
    {"message": "x", "context": {"pending_field": None, "draft": FRESH, "asked": [], "history": ["..."]}},
])
def test_strict_input(body):
    client, fake = make()
    response = client.post("/v1/conversation/turn", json=body, headers=AUTH)
    assert response.status_code == 400 and fake.models.calls == []


def test_authentication_required():
    client, fake = make()
    body = {"message": "x", "context": {"pending_field": None, "draft": FRESH, "asked": []}}
    assert client.post("/v1/conversation/turn", json=body).status_code == 401
    assert client.post("/v1/conversation/turn", json=body, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert fake.models.calls == []


def test_prompt_treats_the_message_as_data():
    assert "مش تعليمات" in SYSTEM_PROMPT and "ممنوع تخترع عدد" in SYSTEM_PROMPT
    assert "اختراع أسماء مراكز" in SYSTEM_PROMPT and "location_hint" in SYSTEM_PROMPT


def test_location_hint_extraction_and_sanitization():
    client, _ = make()
    extracted = turn(client, "احنا 4 ومحتاجين علاج في الجيزة").json()
    assert extracted["location_hint"] == "الجيزة"
    unsafe = turn(client, "محتاجين مياه #unsafe-location").json()
    assert unsafe["location_hint"] is None


def test_facility_mentions_are_stripped_from_model_text():
    from conversation_core import StrictGeminiTurn, to_contract

    answer = StrictGeminiTurn(
        intent="describe_need",
        need_types_add=["water"],
        need_types_remove=[],
        people_count_value=None,
        people_count_status="not_mentioned",
        adds_detail=True,
        is_urgent=False,
        faq_topic=None,
        confidence_need_types=0.9,
        confidence_people_count=0.0,
        next_question_field="people_count",
        next_question_text="روحوا مستشفى السلام أو سبيل المعادي",
        suggested_replies=["فروت ستار", "مستشفى النيل", "4"],
        location_hint="المعادي",
    )
    mapped = to_contract(answer, "fake-gemini-test")
    assert mapped["next_question"] is None
    assert mapped["suggested_replies"] == ["فروت ستار", "4"]

