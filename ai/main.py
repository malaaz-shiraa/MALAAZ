# main.py
# الـ Backend: بيستقبل الطلب من المتصفح، يصنفه (AI 1)، يحسب أولويته (AI 2)، ويحفظه بنفس شكل requests في الـ schema
# التشغيل: uvicorn main:app --reload   ثم افتحي http://127.0.0.1:8000/docs

import json
import math
import random
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from classifier import safe_classify
from priority import compute_priority

DATA_DIR = Path("Data")
CENTERS = {c["id"]: c for c in json.loads((DATA_DIR / "centers.json").read_text(encoding="utf-8"))}
REQUESTS_FILE = DATA_DIR / "requests.json"
REQUESTS: list[dict] = json.loads(REQUESTS_FILE.read_text(encoding="utf-8")) if REQUESTS_FILE.exists() else []

app = FastAPI(title="Malaaz API")


class NewRequest(BaseModel):
    text: str
    center_id: str                       # المتصفح بيحسب أقرب مركز ويبعت الـ id بس
    people_count: Optional[int] = None   # لو المواطن كتبه في خانة منفصلة


def _distance_km(a: dict, b: dict) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, [a["latitude"], a["longitude"], b["latitude"], b["longitude"]])
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def resolve_center(center_id: str) -> dict:
    """لو المركز out_of_service، الطلب يروح لأقرب مركز active من نفس النوع (زي ما الـ schema بيقول)"""
    center = CENTERS.get(center_id)
    if center is None:
        raise HTTPException(404, "المركز مش موجود")
    if center["operational_status"] == "active":
        return center
    candidates = [c for c in CENTERS.values() if c["type"] == center["type"] and c["operational_status"] == "active"]
    if not candidates:
        raise HTTPException(503, "مفيش مركز شغال دلوقتي")
    return min(candidates, key=lambda c: _distance_km(center, c))


def new_tracking_code() -> str:
    used = {r["tracking_code"] for r in REQUESTS}
    while True:
        code = f"MZ-{random.randint(1000, 9999)}"
        if code not in used:
            return code


def save() -> None:
    REQUESTS_FILE.write_text(json.dumps(REQUESTS, ensure_ascii=False, indent=2), encoding="utf-8")


@app.post("/requests")
def create_request(body: NewRequest):
    center = resolve_center(body.center_id)
    analysis = safe_classify(body.text)
    people = body.people_count or analysis.people_count
    score, reason = compute_priority(analysis.need_type, people, analysis.is_vulnerable,
                                     analysis.is_urgent, days_waiting=0, is_request=analysis.is_request)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    record = {
        "id": f"req_{len(REQUESTS) + 1:04d}",
        "tracking_code": new_tracking_code(),
        "text": body.text,
        "need_type": analysis.need_type,
        "people_count": people,
        "center_id": center["id"],
        "governorate": center["governorate"],
        "priority_score": score,
        "priority_reason": reason,
        "status": "new",
        "amount_spent": None,
        "created_at": now,
        "updated_at": now,
    }
    REQUESTS.append(record)
    save()
    return {
        "tracking_code": record["tracking_code"],
        "need_type": record["need_type"],
        "center_name": center["name"],
        "urgent": analysis.is_urgent,
        "message": "وصلنا طلبك. احتفظ بكود المتابعة." + (" لو الحالة خطيرة اتصل بالإسعاف على 123." if analysis.is_urgent else ""),
    }


@app.get("/requests/{tracking_code}")
def track_request(tracking_code: str):
    for r in REQUESTS:
        if r["tracking_code"] == tracking_code:
            return {k: r[k] for k in ("tracking_code", "need_type", "status", "created_at", "updated_at")}
    raise HTTPException(404, "الكود مش موجود")


@app.get("/requests")
def list_requests(status: str = "new"):
    """للمتطوعين: الطلبات مترتبة من الأعلى أولوية"""
    rows = [r for r in REQUESTS if r["status"] == status]
    return sorted(rows, key=lambda r: r["priority_score"], reverse=True)
