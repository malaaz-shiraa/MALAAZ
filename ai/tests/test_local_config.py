# Configuration workflow tests: ai/.env parsing, precedence, model
# verification with a FAKE Gemini client. Temporary files only; the real
# ai/.env is never read or written here. No network.

import json
import os
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import gemini_setup
import local_env
from fake_gemini import FakeModels
from google.genai import errors

FAKE_KEY = "AIza" + "F" * 35  # fake, never valid


def write(path, text):
    path.write_text(text, encoding="utf-8")
    return path


# ------------------------------------------------------------- parsing
def test_parse_reads_only_allowed_keys_and_never_executes(tmp_path):
    env = write(tmp_path / ".env", "\n".join([
        "# comment", "", f"GEMINI_API_KEY={FAKE_KEY}", 'GEMINI_MODEL="model-a"',
        "GEMINI_CONVERSATION_MODEL=model-b  # note", "GEMINI_ENABLED=1",
        "MALAZ_AI_SERVICE_TOKEN=should-be-ignored", "ASSESS_DEADLINE_MS=$(touch pwned)",
    ]))
    values = local_env.read(env)
    assert values == {"GEMINI_API_KEY": FAKE_KEY, "GEMINI_MODEL": "model-a",
                      "GEMINI_CONVERSATION_MODEL": "model-b", "ASSESS_DEADLINE_MS": "$(touch pwned)"}
    assert not (tmp_path / "pwned").exists()


@pytest.mark.parametrize("line", ["export GEMINI_API_KEY=x", "GEMINI_API_KEY", "gemini_api_key=x", "=x"])
def test_malformed_lines_are_refused(tmp_path, line):
    with pytest.raises(local_env.EnvFileError):
        local_env.read(write(tmp_path / ".env", line))


def test_environment_takes_precedence_and_empty_values_are_skipped(tmp_path):
    env = write(tmp_path / ".env", f"GEMINI_API_KEY={FAKE_KEY}\nGEMINI_MODEL=from-file\nGEMINI_CONVERSATION_MODEL=\n")
    environ = {"GEMINI_MODEL": "from-deployment"}
    applied = local_env.load_into_environ(env, environ)
    assert environ == {"GEMINI_MODEL": "from-deployment", "GEMINI_API_KEY": FAKE_KEY}
    assert set(applied) == {"GEMINI_API_KEY"}
    assert local_env.load_into_environ(tmp_path / "missing.env", {}) == {}


def test_update_keeps_the_key_line_and_comments(tmp_path):
    original = f"# my notes\nGEMINI_API_KEY={FAKE_KEY}\nGEMINI_MODEL=\n"
    env = write(tmp_path / ".env", original)
    local_env.update({"GEMINI_MODEL": "gemini-x-flash-lite", "GEMINI_CONVERSATION_MODEL": "gemini-x-flash-lite"}, env)
    text = env.read_text(encoding="utf-8")
    assert text.splitlines()[:2] == ["# my notes", f"GEMINI_API_KEY={FAKE_KEY}"]
    assert "GEMINI_MODEL=gemini-x-flash-lite" in text and text.endswith("GEMINI_CONVERSATION_MODEL=gemini-x-flash-lite\n")
    assert [p.name for p in tmp_path.iterdir()] == [".env"]  # no temporary file left
    for bad in ({"GEMINI_API_KEY": "x"}, {"GEMINI_MODEL": "a b"}, {"GEMINI_ENABLED": "1"}):
        with pytest.raises(local_env.EnvFileError):
            local_env.update(bad, env)


@pytest.mark.parametrize("value,problem", [(None, "empty"), ("", "empty"), ("short", "malformed"),
                                           ("has space " + "x" * 20, "malformed"), (FAKE_KEY, None)])
def test_key_problem_never_echoes_the_key(value, problem):
    message = local_env.key_problem(value)
    assert (message is None) == (problem is None)
    if message:
        assert problem in message and (value or "§") not in message


# ------------------------------------------------- service with ai/.env
def test_service_starts_without_credentials_and_file_cannot_enable_gemini(tmp_path, monkeypatch):
    import assess_api

    env = write(tmp_path / ".env", f"GEMINI_API_KEY={FAKE_KEY}\nGEMINI_MODEL=model-a\nGEMINI_ENABLED=1\n")
    monkeypatch.setattr(local_env, "ENV_PATH", env)
    monkeypatch.setattr(local_env.load_into_environ, "__defaults__", (env, None))
    for key in ("GEMINI_ENABLED", "GEMINI_API_KEY", "GEMINI_MODEL", "GEMINI_CONVERSATION_MODEL"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("MALAZ_AI_SERVICE_TOKEN", "t" * 40)
    client = TestClient(assess_api.build_app())
    auth = {"Authorization": "Bearer " + "t" * 40}
    assert client.get("/health", headers=auth).json() == {"status": "ok", "gemini": "disabled"}
    assert os.environ.get("GEMINI_MODEL") == "model-a" and "GEMINI_ENABLED" not in os.environ
    response = client.post("/v1/assess", json={"text": "محتاجين مياه"}, headers=auth)
    assert response.json() == {"error": {"code": "GEMINI_DISABLED"}}
    assert FAKE_KEY not in response.text


# ------------------------------------------------- model verification
def model(name, actions=("generateContent", "countTokens")):
    return SimpleNamespace(name=f"models/{name}", supported_actions=list(actions))


AVAILABLE = [
    model("gemini-9.0-flash"), model("gemini-9.0-flash-lite"), model("gemini-8.5-flash-lite"),
    model("gemini-9.0-flash-lite-preview-01"), model("gemini-9.0-flash-exp"), model("gemini-flash-latest"),
    model("gemini-9.0-flash-tts"), model("gemini-9.0-flash-image"), model("gemini-9.0-pro"),
    model("text-embedding-9"), model("gemini-9.0-flash-lite-001", actions=("countTokens",)),
]


def test_candidates_are_stable_flash_lite_first_newest_first():
    assert gemini_setup.rank_candidates(AVAILABLE) == ["gemini-9.0-flash-lite", "gemini-8.5-flash-lite", "gemini-9.0-flash"]


class FakeSetupClient:
    def __init__(self, broken=(), quota=(), list_error=None):
        self.inner = FakeModels()
        self.broken, self.quota, self.list_error = set(broken), set(quota), list_error
        self.models = self
        self.generated = []

    def list(self):
        if self.list_error:
            raise self.list_error
        return AVAILABLE

    def generate_content(self, *, model, contents, config):
        self.generated.append(model)
        if model in self.quota:
            raise errors.ClientError(429, {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": "q"}})
        if model in self.broken:
            return SimpleNamespace(text="not json")
        return self.inner.generate_content(model=model, contents=contents, config=config)


def run_verify(tmp_path, text, client, **kwargs):
    env = write(tmp_path / ".env", text)
    lines, seen_keys = [], []
    def factory(key):
        seen_keys.append(key)
        return client
    code = gemini_setup.verify(env, client_factory=factory, out=lines.append,
                               report_path=tmp_path / "report.json", **kwargs)
    return code, env, "\n".join(lines), seen_keys


def test_verify_selects_persists_and_documents(tmp_path):
    client = FakeSetupClient(broken={"gemini-9.0-flash-lite"})
    code, env, output, keys = run_verify(tmp_path, f"GEMINI_API_KEY={FAKE_KEY}\nGEMINI_MODEL=\nGEMINI_CONVERSATION_MODEL=\n", client)
    assert code == 0 and keys == [FAKE_KEY]
    values = local_env.read(env)
    assert values["GEMINI_API_KEY"] == FAKE_KEY
    assert values["GEMINI_MODEL"] == values["GEMINI_CONVERSATION_MODEL"] == "gemini-8.5-flash-lite"
    report = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    assert report["chosen"] == "gemini-8.5-flash-lite" and "structured JSON" in report["reason"]
    assert [p["model"] for p in report["probes"]] == ["gemini-9.0-flash-lite", "gemini-8.5-flash-lite"]
    assert report["probes"][0]["error"] == "ASSESSMENT_OUTPUT_INVALID"
    assert FAKE_KEY not in output and FAKE_KEY not in json.dumps(report)
    # Bounded: at most 2 calls per candidate.
    assert len(client.generated) == 3


def test_verify_keeps_a_configured_model_unless_reselect(tmp_path):
    client = FakeSetupClient()
    code, env, _, _ = run_verify(tmp_path, f"GEMINI_API_KEY={FAKE_KEY}\nGEMINI_MODEL=gemini-9.0-flash\n", client)
    assert code == 0 and local_env.read(env)["GEMINI_MODEL"] == "gemini-9.0-flash"
    assert set(client.generated) == {"gemini-9.0-flash"}
    client = FakeSetupClient()
    code, env, _, _ = run_verify(tmp_path, f"GEMINI_API_KEY={FAKE_KEY}\nGEMINI_MODEL=gemini-9.0-flash\n", client, reselect=True)
    assert local_env.read(env)["GEMINI_MODEL"] == "gemini-9.0-flash-lite"


@pytest.mark.parametrize("text", ["GEMINI_API_KEY=\n", "GEMINI_MODEL=x\n", "GEMINI_API_KEY=short\n"])
def test_verify_without_a_usable_key_makes_no_call(tmp_path, text):
    code, env, output, keys = run_verify(tmp_path, text, FakeSetupClient())
    assert code == 2 and keys == [] and env.read_text(encoding="utf-8") == text


def test_rejected_key_and_quota_change_nothing(tmp_path):
    text = f"GEMINI_API_KEY={FAKE_KEY}\n"
    rejected = FakeSetupClient(list_error=errors.ClientError(403, {"error": {"code": 403, "status": "PERMISSION_DENIED", "message": "k"}}))
    code, env, output, _ = run_verify(tmp_path, text, rejected)
    assert code == 3 and "KEY_REJECTED" in output and env.read_text(encoding="utf-8") == text
    quota = FakeSetupClient(quota={"gemini-9.0-flash-lite"})
    code, env, output, _ = run_verify(tmp_path, text, quota)
    assert code == 4 and "QUOTA" in output and quota.generated == ["gemini-9.0-flash-lite"]
    assert env.read_text(encoding="utf-8") == text


def test_check_reports_without_revealing(tmp_path):
    lines = []
    env = write(tmp_path / ".env", f"GEMINI_API_KEY={FAKE_KEY}\nGEMINI_MODEL=\n")
    assert gemini_setup.check(env, out=lines.append) == 0
    assert gemini_setup.check(env, require_models=True, out=lines.append) == 1
    assert gemini_setup.check(tmp_path / "missing", out=lines.append) == 1
    assert all(FAKE_KEY not in line for line in lines)
    assert any("not shown" in line for line in lines)
