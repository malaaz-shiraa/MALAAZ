# ملاذ – شكل البيانات (Data Schema v1)

> القاعدة: أسماء الحقول والقيم بالإنجليزي في الكود، والعرض للمستخدم بالعربي.
> أي تعديل على الملف ده لازم التيم كله يعرف بيه قبل ما يتنفذ.

---

## 1. المراكز `centers`

| الحقل | النوع | مطلوب؟ | ملاحظات |
| --- | --- | --- | --- |
| `id` | string | ✅ | مثال: `ctr_001` |
| `name` | string | ✅ | الاسم بالعربي |
| `type` | enum | ✅ | `hospital` / `clinic` / `water_point` / `shelter` / `aid_center` |
| `latitude` | number | ✅ | مش `lat` |
| `longitude` | number | ✅ | مش `lng` |
| `governorate` | string | ✅ | المحافظة بالعربي، مثال: `القاهرة` |
| `city` | string | ❌ | الحي أو المدينة |
| `phone` | string | ❌ | `null` لو مش متاح |
| `source` | enum | ✅ | `osm` / `hdx` / `manual` |
| `managed_by` | string | ❌ | اسم المنظمة اللي ماسكة المركز، و`null` للمستشفيات ونقط المياه |
| `operational_status` | enum | ✅ | `active` / `out_of_service` / `full` (الأخيرة لمراكز الإيواء) |
| `status_note` | string | ❌ | سبب الحالة، مثال: `اتضرر في القصف` |
| `status_updated_at` | string | ✅ | ISO date |

> أي مركز `out_of_service` بيظهر رمادي على الخريطة، والطلبات الجديدة بتروح لأقرب مركز `active` بعده.

```json
{
  "id": "ctr_001",
  "name": "مستشفى الدمرداش",
  "type": "hospital",
  "latitude": 30.0754,
  "longitude": 31.2777,
  "governorate": "القاهرة",
  "city": "العباسية",
  "phone": null,
  "source": "osm",
  "managed_by": null,
  "operational_status": "active",
  "status_note": null,
  "status_updated_at": "2026-11-24T00:00:00Z"
}
```

---

## 2. طلبات المساعدة `requests`

| الحقل | النوع | مطلوب؟ | مين بيملاه |
| --- | --- | --- | --- |
| `id` | string | ✅ | الـBackend، مثال: `req_0001` |
| `tracking_code` | string | ✅ | الـBackend، كود قصير يتابع بيه المواطن طلبه، مثال: `MZ-4821` |
| `text` | string | ✅ | المواطن |
| `need_type` | enum | ✅ | AI 1: `water` / `food` / `medical` / `shelter` / `other` |
| `people_count` | number | ❌ | AI 1 (من النص) أو المواطن، `null` لو مش معروف |
| `center_id` | string | ✅ | المتصفح: أقرب مركز (من غير ما الإحداثيات تتبعت) |
| `governorate` | string | ✅ | من المركز |
| `priority_score` | number | ✅ | AI 2: من 0 لـ100 |
| `priority_reason` | string | ✅ | AI 2: سبب الأولوية بالعربي |
| `status` | enum | ✅ | `new` / `in_review` / `delivered` |
| `amount_spent` | number \| null | ✅ | المبلغ اللي اتصرف على الطلب بالجنيه. بيتملى بس لو `status` = `delivered`، وغير كده `null` |
| `created_at` | string | ✅ | ISO date، مثال: `2026-11-24T10:30:00Z` |
| `updated_at` | string | ✅ | ISO date |

```json
{
  "id": "req_0001",
  "tracking_code": "MZ-4821",
  "text": "محتاجين مية شرب ضروري احنا ٥ أفراد ومعانا طفل صغير",
  "need_type": "water",
  "people_count": 5,
  "center_id": "ctr_014",
  "governorate": "الجيزة",
  "priority_score": 78,
  "priority_reason": "احتياج مياه + وجود طفل",
  "status": "new",
  "amount_spent": null,
  "created_at": "2026-11-24T10:30:00Z",
  "updated_at": "2026-11-24T10:30:00Z"
}
```

---

## 3. الدليل الإرشادي `guide_articles`

بيتخزن كملف JSON ثابت، والـPWA بتحفظه عشان يشتغل Offline.

| الحقل | النوع | مطلوب؟ | ملاحظات |
| --- | --- | --- | --- |
| `id` | string | ✅ | مثال: `gd_water_01` |
| `category` | enum | ✅ | `contacts` / `water` / `food` / `first_aid` / `shelter` / `hygiene` / `safety` / `wellbeing` / `maternal` |
| `review_status` | enum | ✅ | `approved` / `pending_expert_review` / `needs_revision` |
| `icon` | string | ✅ | اسم أيقونة من Lucide، مثال: `cooking-pot` |
| `title` | string | ✅ | بالعربي |
| `summary` | string | ✅ | سطر أو اتنين |
| `steps` | string[] | ✅ | الخطوات بالترتيب |
| `warnings` | string[] | ❌ | تحذيرات مهمة |
| `source` | string | ✅ | المصدر (WHO، الهلال الأحمر، ...) |
| `source_url` | string | ✅ | رابط المصدر |
| `updated_at` | string | ✅ | ISO date |

> **حالة المراجعة:** المقالات اتراجعت على مصادرها (WHO، CDC، UNICEF، الصليب الأحمر)، والمقالات الطبية راجعتها طالبة طب. قبل أي نشر حقيقي لازم يراجعها متخصصون (طوارئ، ونسا وتوليد، وأطفال، وصحة عامة).
>
> **في الواجهة:** يظهر تحت كل مقالة سطر ثابت: «إرشادات توعوية من مصادر رسمية، ولا تغني عن الطبيب. اتصل بالإسعاف على 123.»

```json
{
  "id": "gd_water_01",
  "category": "water",
  "title": "تنقية المياه بالغلي",
  "summary": "أسهل طريقة لقتل الجراثيم في المياه لو مفيش مياه نضيفة.",
  "steps": [
    "صفّي المياه بقماشة نضيفة لو فيها شوائب",
    "اغلي المياه لحد ما تفور فوران قوي لمدة دقيقة كاملة",
    "سيبها تبرد في إناء نضيف ومغطى"
  ],
  "warnings": ["الغلي مش بيشيل الكيماويات أو التلوث الصناعي"],
  "source": "WHO",
  "updated_at": "2026-11-24T00:00:00Z"
}
```

> المحتوى الطبي والإسعافات الأولية لازم يتنقل من مصادر موثوقة ويتكتب المصدر، ومنألفش أي معلومة.

---

## 4. التبرعات `donations`

كل سطر = تبرع دخل للمبادرة. كل المبالغ بالجنيه المصري، والتبرعات اللي من بره متحوّلة لجنيه.

| الحقل | النوع | مطلوب؟ | ملاحظات |
| --- | --- | --- | --- |
| `id` | string | ✅ | مثال: `don_0001` |
| `amount` | number | ✅ | المبلغ بالجنيه. لو التبرع عيني = قيمته التقديرية |
| `channel` | enum | ✅ | `vodafone_cash` / `etisalat_cash` / `orange_cash` / `instapay` / `bank_transfer` / `card` / `in_kind` |
| `donor_type` | enum | ✅ | `individual` / `organization` / `company` / `government` |
| `donor_name` | string \| null | ❌ | `null` = متبرع مجهول. **مبيظهرش في صفحة الشفافية العامة** |
| `country` | string | ✅ | بلد المتبرع بالعربي، مثال: «مصر» |
| `earmark_need_type` | enum \| null | ❌ | البند لو المتبرع وجّهه: `food` / `water` / `medical` / `shelter` / `other`. `null` = تبرع عام |
| `earmark_center_id` | string \| null | ❌ | المنطقة لو متوجّه، بنفس `center_id` بتاع الطلبات |
| `in_kind_description` | string \| null | ❌ | وصف التبرع العيني، مثال: «100 بطانية» |
| `created_at` | string | ✅ | ISO date |

```json
{
  "id": "don_0001",
  "amount": 500,
  "channel": "vodafone_cash",
  "donor_type": "individual",
  "donor_name": null,
  "country": "مصر",
  "earmark_need_type": "water",
  "earmark_center_id": "ctr_005",
  "in_kind_description": null,
  "created_at": "2026-11-16T14:20:00Z"
}
```

**أرقام الداشبورد بتتحسب كده:**
- الوارد = مجموع `donations.amount`
- المصروف = مجموع `requests.amount_spent`
- الرصيد = الوارد − المصروف
- تغطية البند = الوارد المتوجّه للبند مقارنة بالمصروف عليه، وعدد طلباته اللي اتسلّمت من إجمالي طلباته

> **لو الطلبات زادت:** شغّلوا `python3 -I scripts/make_donations.py out/requests.json out/donations.json`. بيملا `amount_spent` للطلبات المتسلّمة الجديدة (ومبيغيرش القديم)، وبيعمل تبرعات تكفيها (عددها 300 على الأقل، أو 1.5 × عدد الطلبات).

---

