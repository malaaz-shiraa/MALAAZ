# Tests of the assessment-only service. No network: Gemini is faked
# (tests/fake_gemini.py). Synthetic text only.

import json
import logging
import time
import pathlib

import pytest
from fastapi.testclient import TestClient

from assess_api import create_app
from assess_core import ConfigError, GeminiAnalyzer, Settings
from classifier import SYSTEM_PROMPT
from fake_gemini import FakeClient
from priority import compute_priority
from schemas import RequestAnalysis

TOKEN = "test-token-" + "x" * 32
AUTH = {"Authorization": f"Bearer {TOKEN}"}
MODEL = "fake-gemini-test"


def make(env=None, delay_s=0.0):
    settings = Settings.from_env({
        "MALAZ_AI_SERVICE_TOKEN": TOKEN,
        "GEMINI_ENABLED": "1",
        "GEMINI_MODEL": MODEL,
        "GEMINI_API_KEY": "fake-key",
        "ASSESS_DEADLINE_MS": "300",
        **(env or {}),
    })
    fake = FakeClient(delay_s=delay_s)
    app = create_app(settings, GeminiAnalyzer(settings, client_factory=lambda: fake))
    return TestClient(app), fake


def assess(client, text, **extra):
    body = {"text": text, "people_count": None, "days_waiting": 0, **extra}
    return client.post("/v1/assess", json=body, headers=AUTH)


# ------------------------------------------------------------ happy paths
@pytest.mark.parametrize(
    "text,need",
    [("محتاجين مياه للشرب", "water"), ("محتاجين أكل", "food"), ("محتاجين دوا للضغط", "medical"),
     ("محتاجين خيمة", "shelter"), ("محتاجين ورق رسمي", "other")],
)
def test_every_need_type(text, need):
    client, _ = make()
    response = assess(client, text)
    assert response.status_code == 200
    body = response.json()
    assert body["need_type"] == need
    assert body["provider"] == "gemini"
    assert body["provider_version"] == MODEL
    assert body["fallback_used"] is False
    assert set(body) == {"need_type", "people_count", "is_vulnerable", "is_urgent", "is_request",
                         "priority_score", "priority_reason", "provider", "provider_version", "fallback_used"}
    assert response.headers["cache-control"] == "no-store"


def test_flags_count_and_exact_priority():
    client, _ = make()
    body = assess(client, "احنا 6 وطفل صغير بينزف").json()
    assert body["need_type"] == "medical"
    assert body["people_count"] == 6
    assert body["is_vulnerable"] is True and body["is_urgent"] is True
    assert body["priority_score"] == 50 + 15 + 15 + 6
    assert body["priority_reason"] == "احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 6 أفراد"


def test_unknown_count_is_null():
    client, _ = make()
    assert assess(client, "محتاجين مياه").json()["people_count"] is None


def test_non_request():
    client, _ = make()
    body = assess(client, "شكرا ليكم على كل حاجة").json()
    assert body["is_request"] is False
    assert (body["priority_score"], body["priority_reason"]) == (5, "مش طلب مساعدة")


def test_supplied_count_overrides_like_the_original_app():
    client, _ = make()
    body = assess(client, "احنا 2 ومحتاجين أكل", people_count=7).json()
    assert body["people_count"] == 7
    assert body["priority_score"] == 35 + 7


def test_uses_the_delivered_prompt_and_schema_once_without_retries():
    client, fake = make()
    assess(client, "محتاجين مياه")
    assert len(fake.models.calls) == 1
    call = fake.models.calls[0]
    assert call["model"] == MODEL
    assert call["contents"] == "محتاجين مياه"
    assert call["config"]["system_instruction"] == SYSTEM_PROMPT
    assert call["config"]["temperature"] == 0
    assert call["config"]["response_mime_type"] == "application/json"
    assert call["config"]["response_schema"] is RequestAnalysis
    assert call["config"]["thinking_config"].thinking_level.value == "MINIMAL"


# ------------------------------------------------------- model failures
@pytest.mark.parametrize(
    "marker,status,code",
    [("#quota", 429, "GEMINI_QUOTA"), ("#unavailable", 503, "GEMINI_UNAVAILABLE"),
     ("#connection", 503, "GEMINI_UNAVAILABLE"), ("#rejected", 502, "GEMINI_REJECTED"),
     ("#invalid-json", 502, "MODEL_OUTPUT_INVALID"), ("#string-bool", 502, "MODEL_OUTPUT_INVALID"),
     ("#count-0", 502, "MODEL_OUTPUT_INVALID"), ("#count-9000", 502, "MODEL_OUTPUT_INVALID"),
     ("#extra-field", 502, "MODEL_OUTPUT_INVALID"), ("#unknown-need", 502, "MODEL_OUTPUT_INVALID")],
)
def test_model_failures_are_controlled_errors_not_fallbacks(marker, status, code, caplog):
    client, _ = make()
    text = f"محتاجين مياه {marker}"
    with caplog.at_level(logging.WARNING):
        response = assess(client, text)
    assert response.status_code == status
    body = response.json()["error"]
    assert body["code"] == code
    # Provider errors expose status codes only (no message) to MALAZ.
    assert set(body) <= {"code", "upstream"}
    if "upstream" in body:
        assert set(body["upstream"]) == {"http_status", "google_status"}
    # The log has the code and sanitized upstream facts, never the text.
    logged = " ".join(record.getMessage() for record in caplog.records)
    assert code in logged
    assert "محتاجين" not in logged


def test_timeout_is_bounded():
    client, _ = make(delay_s=2)
    response = assess(client, "محتاجين مياه #timeout")
    assert response.status_code == 504
    assert response.json() == {"error": {"code": "GEMINI_TIMEOUT"}}


def test_gemini_disabled_by_default_never_calls_out():
    settings = Settings.from_env({"MALAZ_AI_SERVICE_TOKEN": TOKEN})
    fake = FakeClient()
    client = TestClient(create_app(settings, GeminiAnalyzer(settings, client_factory=lambda: fake)))
    response = assess(client, "محتاجين مياه")
    assert response.status_code == 503
    assert response.json() == {"error": {"code": "GEMINI_DISABLED"}}
    assert fake.models.calls == []


# --------------------------------------------------- request validation
def test_bearer_authentication():
    client, fake = make()
    body = {"text": "محتاجين مياه", "people_count": None, "days_waiting": 0}
    for headers in ({}, {"Authorization": "Bearer wrong"}, {"Authorization": TOKEN}, {"Authorization": f"Basic {TOKEN}"}):
        response = client.post("/v1/assess", json=body, headers=headers)
        assert response.status_code == 401
        assert response.json() == {"error": {"code": "UNAUTHORIZED"}}
    assert fake.models.calls == []


@pytest.mark.parametrize(
    "body",
    [{"people_count": None, "days_waiting": 0}, {"text": "", "people_count": None, "days_waiting": 0},
     {"text": "   ", "people_count": None, "days_waiting": 0}, {"text": 5, "people_count": None, "days_waiting": 0},
     {"text": "x" * 5001}, {"text": "ok", "people_count": 0}, {"text": "ok", "people_count": 501},
     {"text": "ok", "people_count": "3"}, {"text": "ok", "days_waiting": -1}, {"text": "ok", "center_id": "c1"},
     {"text": "ok", "latitude": 30.0}, ["text"]],
)
def test_strict_request_validation(body):
    client, fake = make()
    response = client.post("/v1/assess", json=body, headers=AUTH)
    assert response.status_code == 400
    assert response.json() == {"error": {"code": "INVALID_REQUEST"}}
    assert fake.models.calls == []


def test_invalid_json_media_type_and_size():
    client, _ = make()
    headers = {**AUTH, "content-type": "application/json"}
    assert client.post("/v1/assess", content=b"{not json", headers=headers).json() == {"error": {"code": "INVALID_JSON"}}
    assert client.post("/v1/assess", content=b"text=x", headers={**AUTH, "content-type": "text/plain"}).status_code == 415
    big = json.dumps({"text": "x" * 40000}).encode()
    assert client.post("/v1/assess", content=big, headers=headers).status_code == 413


def test_only_the_service_routes_exist():
    client, _ = make()
    for method, path in (("post", "/requests"), ("get", "/requests"), ("get", "/requests/MZ-1234"),
                         ("get", "/docs"), ("get", "/openapi.json")):
        assert getattr(client, method)(path, headers=AUTH).status_code == 404
    assert client.get("/v1/assess", headers=AUTH).status_code == 405
    assert client.get("/v1/conversation/turn", headers=AUTH).status_code == 405


def test_health_details_need_authentication():
    client, _ = make()
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/health", headers=AUTH).json() == {"status": "ok", "gemini": "ready"}


# ----------------------------------------------------------- configuration
@pytest.mark.parametrize(
    "env",
    [{}, {"MALAZ_AI_SERVICE_TOKEN": "short"},
     {"MALAZ_AI_SERVICE_TOKEN": TOKEN, "GEMINI_ENABLED": "1"},
     {"MALAZ_AI_SERVICE_TOKEN": TOKEN, "GEMINI_ENABLED": "1", "GEMINI_MODEL": "m"},
     {"MALAZ_AI_SERVICE_TOKEN": TOKEN, "GEMINI_MODEL": "bad model!"},
     {"MALAZ_AI_SERVICE_TOKEN": TOKEN, "ASSESS_DEADLINE_MS": "21000"},
     {"MALAZ_AI_SERVICE_TOKEN": TOKEN, "CONVERSATION_DEADLINE_MS": "21000"},
     {"MALAZ_AI_SERVICE_TOKEN": TOKEN, "ASSESS_DEADLINE_MS": "100"}],
)
def test_unsafe_configuration_is_refused(env):
    with pytest.raises(ConfigError):
        Settings.from_env(env)


def test_no_operational_model_default():
    settings = Settings.from_env({"MALAZ_AI_SERVICE_TOKEN": TOKEN})
    assert settings.gemini_model is None and settings.gemini_ready is False


# --------------------------------------------- formula: same as MALAZ's
def test_formula_matches_malaz_on_all_200_seed_requests():
    seed = pathlib.Path(__file__).resolve().parents[2] / "data" / "source" / "requests.json"
    rows = json.loads(seed.read_text(encoding="utf-8"))
    assert len(rows) == 200
    for row in rows:
        parts = row["priority_reason"].split(" + ")
        days = next((int(p.split()[2]) for p in parts if p.startswith("منتظر من")), 0)
        score, reason = compute_priority(
            row["need_type"], row["people_count"], "فئة أولى بالرعاية" in parts,
            "حالة عاجلة" in parts, days_waiting=days, is_request="مش طلب مساعدة" not in parts,
        )
        assert (score, reason) == (row["priority_score"], row["priority_reason"]), row["id"]


# ------------------------------------------- reviewed summary (assistant)
def test_reviewed_summary_supersedes_retracted_and_corrected_text():
    client, _ = make()
    text = ("[ملخص راجعه المواطن] الاحتياجات: مياه، مأوى | عدد الأشخاص: 5\n"
            "احنا 3 ومحتاجين أكل ومياه\nمش محتاجين أكل\nلا احنا 5 مش 3")
    body = assess(client, text).json()
    # The most critical confirmed need; the confirmed count; still Gemini.
    assert (body["need_type"], body["people_count"]) == ("water", 5)
    assert body["priority_score"] == 45 + 5
    assert body["priority_reason"] == "احتياج مياه + 5 أفراد"
    assert body["provider"] == "gemini"


def test_reviewed_unknown_count_and_malformed_summary():
    from reviewed_summary import parse_reviewed_summary
    client, _ = make()
    body = assess(client, "[ملخص راجعه المواطن] الاحتياجات: أكل | عدد الأشخاص: غير محدد\nاحنا 7 ومحتاجين أكل").json()
    assert (body["need_type"], body["people_count"]) == ("food", None)
    for bad in ("[ملخص راجعه المواطن] الاحتياجات: فلوس | عدد الأشخاص: 5",
                "[ملخص راجعه المواطن] الاحتياجات: أكل | عدد الأشخاص: 900",
                "[ملخص راجعه المواطن] الاحتياجات: أكل، أكل | عدد الأشخاص: 2",
                "محتاجين أكل\n[ملخص راجعه المواطن] الاحتياجات: مياه | عدد الأشخاص: 2"):
        assert parse_reviewed_summary(bad) is None


# ------------------------------------- regression: Gemini server deadline
def test_real_client_never_sends_a_server_deadline_under_ten_seconds():
    """Root cause of the live GEMINI_REJECTED: the client timeout is sent to
    Google as the server deadline, and Google refuses anything under 10 s
    ("Manually set deadline 3s is too short", HTTP 400)."""
    from assess_core import GOOGLE_MIN_DEADLINE_MS, build_gemini_client

    fake_key = "AIza" + "F" * 35  # never used for a call; no network
    client = build_gemini_client(fake_key)
    options = client._api_client._http_options
    assert options.timeout >= 10_000 == GOOGLE_MIN_DEADLINE_MS
    assert options.retry_options.attempts == 1
    # An explicit fake key: the test must not depend on a developer's real
    # key that classifier.py's load_dotenv() may have put in os.environ.
    for env, expected_min in (
        ({}, 10_000),
        ({"ASSESS_DEADLINE_MS": "2500"}, 10_000),
        ({"CONVERSATION_DEADLINE_MS": "2000"}, 10_000),
        ({"ASSESS_DEADLINE_MS": "15000", "CONVERSATION_DEADLINE_MS": "18000"}, 20_000),
    ):
        settings = Settings.from_env({"MALAZ_AI_SERVICE_TOKEN": TOKEN, "GEMINI_API_KEY": fake_key, **env})
        gateway_client = GeminiAnalyzer(settings).gateway._real_client()
        assert gateway_client._api_client._http_options.timeout >= expected_min


def test_slow_call_answers_on_time_and_keeps_its_slot_until_done():
    plain, _ = make({"ASSESS_MAX_CONCURRENCY": "1"}, delay_s=1.0)
    # One event loop for the whole test, as under uvicorn.
    with TestClient(plain.app) as client:
        started = time.monotonic()
        first = assess(client, "محتاجين مياه #timeout")
        assert first.status_code == 504 and time.monotonic() - started < 0.9
        # The slow thread is still running: no oversubscription, 503 at once.
        assert assess(client, "محتاجين مياه").json()["error"]["code"] == "SERVICE_BUSY"
        time.sleep(1.2)
        assert assess(client, "محتاجين مياه").status_code == 200


def test_upstream_detail_is_logged_sanitized_and_only_codes_are_returned(caplog):
    client, _ = make()
    with caplog.at_level(logging.WARNING):
        response = assess(client, "محتاجين مياه #rejected")
    body = response.json()["error"]
    assert body == {"code": "GEMINI_REJECTED", "upstream": {"http_status": 400, "google_status": "INVALID_ARGUMENT"}}
    logged = " ".join(record.getMessage() for record in caplog.records)
    assert '"http_status": 400' in logged and '"stage": "assessment"' in logged
    assert "fake-key" not in logged and "محتاجين" not in logged


def test_sanitizer_removes_keys_and_urls():
    from google.genai import errors

    from assess_core import sanitize_upstream

    key = "AIza" + "K" * 35
    error = errors.ClientError(400, {"error": {"code": 400, "status": "INVALID_ARGUMENT",
                                               "message": f"bad {key} at https://x.example/v1?key={key}"}})
    detail = sanitize_upstream(error, model="m", stage="assessment", secrets=(key,))
    assert key not in json.dumps(detail) and "https://" not in detail["message"]
    assert (detail["http_status"], detail["google_status"], detail["exception"]) == (400, "INVALID_ARGUMENT", "ClientError")


def test_production_and_demo_deadlines_are_bounded_and_exceeded_by_sdk():
    from assess_core import (
        GOOGLE_MIN_DEADLINE_MS,
        MAX_CONVERSATION_DEADLINE_MS,
        MAX_DEADLINE_MS,
        MAX_GOOGLE_TIMEOUT_MS,
    )

    demo = Settings.from_env({"MALAZ_AI_SERVICE_TOKEN": TOKEN, "ASSESS_DEADLINE_MS": "4000",
                              "CONVERSATION_DEADLINE_MS": "5000"})
    assert (demo.deadline_ms, demo.conversation_deadline_ms) == (4000, 5000)
    assert MAX_DEADLINE_MS == 20_000 and MAX_CONVERSATION_DEADLINE_MS == 20_000
    assert GOOGLE_MIN_DEADLINE_MS == 10_000 and MAX_GOOGLE_TIMEOUT_MS == 25_000
    defaults = Settings.from_env({"MALAZ_AI_SERVICE_TOKEN": TOKEN})
    assert (defaults.deadline_ms, defaults.conversation_deadline_ms) == (18000, 18000)
    client = GeminiAnalyzer(defaults).gateway._real_client()
    assert defaults.deadline_ms < client._api_client._http_options.timeout <= MAX_GOOGLE_TIMEOUT_MS
