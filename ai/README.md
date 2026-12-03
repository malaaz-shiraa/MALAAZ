# Malaaz API (ملاذ)

Backend for the Malaaz aid platform. A citizen sends a free-text request (usually Egyptian Arabic). The backend:

1. **Classifies** it (AI 1, Gemini): `need_type` plus a few facts extracted from the text.
2. **Scores its priority** (AI 2, plain rules in code, no model call).
3. **Saves** it and returns a tracking code.

Volunteers then read the saved requests, sorted by priority.

---

## 1. Setup

Requires Python 3.11+.

```bash
conda create -n competition python=3.11 -y
conda activate competition
pip install -r r.txt
```

Create a `.env` file in the project root:

```
GEMINI_API_KEY=your_key_here
# optional, defaults to gemini-3.8-flash
GEMINI_MODEL=gemini-3.5-flash-lite
```

Get a key from Google AI Studio. Never commit `.env`.

## 2. Run

```bash
python -m uvicorn main:app --reload
```

- API: http://127.0.0.1:8000
- Interactive docs (try every endpoint in the browser): http://127.0.0.1:8000/docs

Use `python -m uvicorn` rather than `uvicorn` if Windows blocks `uvicorn.exe` ("Access is denied").

Run it from the project root: `main.py` reads `data/centers.json` relative to the working directory.

---

## 3. API reference

Base URL: `http://127.0.0.1:8000`. All bodies are JSON (UTF-8).

### `POST /requests` - submit a request

Body:

| Field | Type | Required | Notes |
|---|---|---|---|
| `text` | string | yes | The citizen's message |
| `center_id` | string | yes | e.g. `ctr_001`. The frontend picks the nearest center and sends only the id |
| `people_count` | integer | no | If sent, it overrides the count the AI extracts from the text |

```json
{ "text": "جعانة أنا وولادي ومحتاجين أكل", "center_id": "ctr_001", "people_count": 3 }
```

Response `200`:

```json
{
  "tracking_code": "MZ-5120",
  "need_type": "food",
  "center_name": "مركز شباب الحي السادس",
  "urgent": false,
  "message": "وصلنا طلبك. احتفظ بكود المتابعة."
}
```

- `urgent: true` appends "call the ambulance on 123" to `message`.
- If the chosen center is not `active`, the request is routed to the nearest `active` center of the **same type**. `center_name` shows the center that actually received it.

Errors:

| Code | When |
|---|---|
| `404` | `center_id` does not exist |
| `503` | No active center of that type |
| `422` | Missing or invalid body fields |

### `GET /requests/{tracking_code}` - citizen tracking

Returns `tracking_code`, `need_type`, `status`, `created_at`, `updated_at`. `404` if the code is unknown.

### `GET /requests?status=new` - volunteer queue

Returns full request records with that `status`, **sorted by `priority_score` descending**. `status` defaults to `new`. Values in the data: `new`, `in_review`, `delivered`.

### Request record (as stored)

```json
{
  "id": "req_0204",
  "tracking_code": "MZ-5120",
  "text": "...",
  "need_type": "food",
  "people_count": 3,
  "center_id": "ctr_001",
  "governorate": "الجيزة",
  "priority_score": 50,
  "priority_reason": "احتياج غذاء + فئة أولى بالرعاية",
  "status": "new",
  "amount_spent": null,
  "created_at": "2026-12-02T20:21:38Z",
  "updated_at": "2026-12-02T20:21:38Z"
}
```

`need_type` is one of `food`, `water`, `medical`, `shelter`, `other`. `priority_score` is 0-100.

---

## 4. Things the frontend must know

These are gaps in the current backend, not bugs in your code:

- **No CORS.** `main.py` does not add CORS middleware, so a browser app on another origin (e.g. `localhost:3000`) will be blocked. Add `CORSMiddleware` from `fastapi.middleware.cors` to `main.py`.
- **No endpoint for centers.** The frontend must load `Data/centers.json` itself (copy or serve it) and compute the nearest center from the user's location. Only `center_id` is sent to the API.
- **No endpoint to change a request's `status` or `amount_spent`.** Volunteers can read the queue, but nothing updates it yet.
- **No auth.** `GET /requests` is public.
- **`priority_score` does not grow with waiting time yet.** The rule supports waiting days, but a request is scored once at creation (`days_waiting=0`) and never re-scored.

## 5. How priority is computed (`priority.py`)

| Part | Points |
|---|---|
| Base: food 35, water 45, medical 50, shelter 35, other 15 | |
| Vulnerable person (child, elderly, pregnant, disabled, chronic illness) | +15 |
| Urgent (life-threatening or getting worse now) | +15 |
| 5 or more people | +people count (capped at 15) |
| Each waiting day | +2 (capped at 10) |

The total is capped at 100. A message that is not a request (thanks, volunteering, greeting) scores 5. `priority_reason` lists what contributed, in Arabic.

---

## 6. Project layout

| File | Role |
|---|---|
| `main.py` | FastAPI app and endpoints |
| `classifier.py` | Gemini classification (`safe_classify`), retries, falls back to keywords on failure |
| `fallback.py` | Keyword classifier, used when Gemini fails and as an evaluation baseline |
| `priority.py` | Priority score rules |
| `schemas.py` | `RequestAnalysis` model and Arabic text normalisation |
| `Data/centers.json` | Aid centers, hospitals, clinics, water points (495 centers, Cairo and Giza) |
| `Data/requests.json` | Saved requests. This is the API's storage |
| `evaluate.py` | Measures classification accuracy (not needed to run the API) |
| `test_API.py` | One-off check that the Gemini key works |
| `*.ipynb` | Analysis and experiments (not needed to run the API) |

## 7. Known behaviour and limits

- **Storage is one JSON file**, loaded into memory at startup and fully rewritten on every request. There is no locking, so run a **single** uvicorn process and do not use multiple workers. Replace with a database before real traffic.
- **Folder name case:** the code reads `data/` (lowercase) but the folder is `Data/`. This works on Windows. On Linux, rename the folder or fix the path in `main.py`.
- **Gemini free tier** is limited (about 5 requests per minute per model). On 429 or "server busy" errors, `classifier.py` retries and then falls back to keyword classification. The response does **not** say which one produced the result. Check the server log for `Gemini failed, using keywords:`.
- **`Data/requests.json` is also the evaluation data.** Test requests you send through the API are added to it. Copy the file before testing if you want to keep the original 200 records for `evaluate.py`.

## 8. Quick test

```bash
curl -X POST http://127.0.0.1:8000/requests \
  -H "Content-Type: application/json" \
  -d '{"text":"محتاجين مياه للشرب","center_id":"ctr_001"}'

curl http://127.0.0.1:8000/requests?status=new
```
