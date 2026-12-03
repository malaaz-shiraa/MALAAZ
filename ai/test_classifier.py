from llm_classification import classify_request

requests = [
    "جعانة أنا وولادي",
    "محتاجين مياه للشرب",
    "ابني عنده سخونية ومحتاج علاج",
    "بيتنا اتهدم ومحتاجين مكان نقعد فيه",
    "محتاج مساعدة في استخراج أوراق"
]

for request in requests:

    prediction = classify_request(request)

    print("Request:", request)
    print("Prediction:", prediction)
    print("-" * 50)