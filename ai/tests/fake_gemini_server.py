# Runs the REAL assessment app (assess_api.create_app) on 127.0.0.1 with the
# fake Gemini client, for MALAZ's Express-side contract and database tests.
# Test-only: never used by the preview scripts.
#   python tests/fake_gemini_server.py <port>
# Token from MALAZ_AI_SERVICE_TOKEN; model id "fake-gemini-test".

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))

import uvicorn  # noqa: E402

from assess_api import create_app  # noqa: E402
from assess_core import GeminiAnalyzer, Settings  # noqa: E402
from fake_gemini import FakeClient  # noqa: E402

settings = Settings.from_env({
    "MALAZ_AI_SERVICE_TOKEN": os.environ["MALAZ_AI_SERVICE_TOKEN"],
    "GEMINI_ENABLED": "1",
    "GEMINI_MODEL": "fake-gemini-test",
    "GEMINI_API_KEY": "fake-key-not-used",
    "ASSESS_DEADLINE_MS": os.environ.get("ASSESS_DEADLINE_MS", "1000"),
})
app = create_app(settings, GeminiAnalyzer(settings, client_factory=lambda: FakeClient(delay_s=3)))
uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), log_level="warning", access_log=False)
