# evaluate.py
# بيقيس AI 1 (التصنيف) و AI 2 (الأولوية) على requests.json
# التشغيل:
#   python evaluate.py data/requests.json            ← Gemini
#   python evaluate.py data/requests.json --fallback ← الكلمات المفتاحية بس (من غير API)
# النتايج بتتحفظ في predictions.jsonl، فلو وقف في النص وشغلتيه تاني بيكمل من مكانه.

import json
import os
import re
import sys
import time

from sklearn.metrics import classification_report, confusion_matrix

from priority import compute_priority

LABELS = ["food", "water", "medical", "shelter", "other"]
path = sys.argv[1]
use_fallback = "--fallback" in sys.argv
cache_file = "predictions_fallback.jsonl" if use_fallback else "predictions.jsonl"

BATCH_SIZE = 20

if use_fallback:
    from fallback import keyword_classify

    def predict_batch(texts):
        return [keyword_classify(t) for t in texts]
else:
    from classifier import classify_batch as predict_batch

requests = json.load(open(path, encoding="utf-8"))

cache = {}
if os.path.exists(cache_file):
    for line in open(cache_file, encoding="utf-8"):
        if line.strip():
            row = json.loads(line)
            cache[row["id"]] = row

todo = [req for req in requests if req["id"] not in cache]
print(f"محتاجين نصنف {len(todo)} طلب على {-(-len(todo) // BATCH_SIZE)} دفعة")

with open(cache_file, "a", encoding="utf-8") as out:
    for start in range(0, len(todo), BATCH_SIZE):
        batch = todo[start:start + BATCH_SIZE]
        results = predict_batch([req["text"] for req in batch])
        for req, result in zip(batch, results):
            row = {"id": req["id"], **result.model_dump()}
            cache[req["id"]] = row
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
        out.flush()  # كل دفعة بتتحفظ، فلو وقف يكمل من مكانه
        print(f"  خلصنا {min(start + BATCH_SIZE, len(todo))}/{len(todo)}")
        if not use_fallback:
            time.sleep(5)  # مسافة بين الدفعات عشان حد الطلبات في الدقيقة


def truth_flags(reason: str):
    parts = reason.split(" + ")
    days = 0
    for p in parts:
        if "منتظر" in p:
            days = int(re.findall(r"\d+", p)[0])
    return "فئة أولى بالرعاية" in parts, "حالة عاجلة" in parts, days, "مش طلب مساعدة" not in parts


y_true, y_pred, score_errors = [], [], []
people_ok = vul_ok = urg_ok = 0
for req in requests:
    p = cache[req["id"]]
    vul, urg, days, is_req = truth_flags(req["priority_reason"])
    y_true.append(req["need_type"])
    y_pred.append(p["need_type"])
    people_ok += (p["people_count"] or None) == (req["people_count"] or None)
    vul_ok += p["is_vulnerable"] == vul
    urg_ok += p["is_urgent"] == urg
    # الأيام بتيجي من created_at في الحقيقة، فبنثبتها هنا عشان نقيس شغل الموديل بس
    score, _ = compute_priority(p["need_type"], p["people_count"], p["is_vulnerable"], p["is_urgent"],
                                days, p["is_request"])
    score_errors.append(abs(score - req["priority_score"]))

n = len(requests)
print("=== AI 1: need_type ===")
print(classification_report(y_true, y_pred, labels=LABELS, zero_division=0))
print("Confusion matrix (rows = true, cols = predicted):", LABELS)
print(confusion_matrix(y_true, y_pred, labels=LABELS))
print("\n=== الحقول اللي بتأثر على الأولوية ===")
print(f"people_count صح:  {people_ok}/{n}")
print(f"is_vulnerable صح: {vul_ok}/{n}")
print(f"is_urgent صح:     {urg_ok}/{n}")
print("\n=== AI 2: priority_score ===")
print(f"متوسط الفرق (MAE): {sum(score_errors) / n:.1f} نقطة")
print(f"مطابق تمامًا: {sum(e == 0 for e in score_errors)}/{n}")
print(f"الفرق أكتر من 15 نقطة: {sum(e > 15 for e in score_errors)} طلب")

print("\n=== الأخطاء في التصنيف ===")
for req, pred in zip(requests, y_pred):
    if pred != req["need_type"]:
        print(f"{req['need_type']:>8} → {pred:<8} | {req['text']}")
