# Competition demo

The demo runs on the **isolated preview** (`malaz_qa` on its own PostgreSQL
cluster, `127.0.0.1:55433`), never on `malaz_dev`. It contains exactly the
plan's data:

- 495 locations, including the 12 aid centers;
- the 200 seed requests;
- the 24 guide articles, 7 of them labelled "قيد المراجعة" (under review).

## 1. Prepare (once)

```bash
scripts/preview/setup-database.sh                 # isolated DB, migrations, least-privilege role, seed data
scripts/preview/start.sh --rebuild                # API 127.0.0.1:3001 + web 127.0.0.1:4173
scripts/preview/admin.sh <username> "<name>"      # platform_admin (hidden password prompt)
scripts/preview/demo-setup.sh                     # organization "ملاذ" + ngo_admin, ngo_operator, ngo_viewer
```

`demo-setup.sh`:

- asks which platform administrator is the audited actor;
- creates the organization **ملاذ**;
- assigns it **exactly the 12 aid centers**, with audit and ownership
  history, and verifies the count;
- creates `malaz.admin`, `malaz.operator` and `malaz.viewer` (usernames
  editable) with hidden password prompts of at least 12 characters.

No password is hardcoded, stored or printed. The script refuses any database
other than the preview's `malaz_qa`, so demo accounts and ownership can never
reach `malaz_dev`. It is safe to re-run.

To start over: `scripts/preview/stop.sh && scripts/preview/setup-database.sh --reset --yes`,
then the two interactive commands again.

## 2. Expose to the jury (optional)

```bash
scripts/preview/tunnel.sh --public     # https://malaz.0xcode7.xyz
scripts/preview/status.sh
scripts/preview/stop.sh --tunnel       # take it offline again
```

On the public hostname:

- plain HTTP page loads are redirected to HTTPS (308);
- every other plain-HTTP request is refused (`HTTPS_REQUIRED`), so passwords
  and tracking codes are never sent unencrypted.

## 3. Walkthrough (the plan's 8-step scenario)

| #   | Who              | Do                                                                                                                                | Show                                                                                                                  |
| --- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1   | Citizen (phone)  | Open the site once, then switch to airplane mode. Open **دليل الطوارئ** and an article.                                           | The guide, the emergency numbers (23202 marked "رقم تجريبي") and the center list work offline. "قيد المراجعة" labels. |
| 2   | Citizen          | Back online. **طلب مساعدة**: write in Arabic, e.g. `احنا ٦ افراد ومعانا ست حامل ومحتاجين مية شرب ضروري`. Press **حدد أقرب مركز**. | The nearest active aid center is chosen on the device; location is never sent (only `center_id` + text).              |
| 3–4 | Citizen          | Send.                                                                                                                             | Tracking code. AI: water, 6 people, priority with reason `احتياج مياه + 6 أفراد + حالة عاجلة + فئة أكثر عرضة للخطر`.  |
| 5   | `malaz.operator` | **طلبات المساعدة**, sorted by priority; filter by need, center or status. Open the request.                                       | Priority reason. Tab **تقييمات الذكاء الاصطناعي** shows "نموذج محاكاة ثابت · الإصدار 2": simulated, staff decide.     |
| 6   | `malaz.operator` | **قبول ومراجعة**, then **تأكيد التسليم**.                                                                                         | New → in review → delivered, recorded in history.                                                                     |
| 7   | Citizen          | **متابعة طلب**, enter the code.                                                                                                   | New status and pickup center.                                                                                         |
| 8   | `malaz.admin`    | Open the center → **تغيير الحالة** → damaged, with a note. Then the citizen requests again from the same place.                   | Center grey on the map; GPS picks the next nearest active center.                                                     |
| +   | Citizen          | Airplane mode, submit, back online.                                                                                               | Saved on the device, sent automatically exactly once; the code stays on the device (deletable).                       |
| +   | `malaz.viewer`   | Open a request.                                                                                                                   | Read-only; the server refuses changes.                                                                                |
| +   | Dashboard        | **نظرة عامة**                                                                                                                     | Statistics by need, governorate and day; map of the 12 centers with request counts.                                   |

### Finance and transparency

| #   | Who              | Do                                                                                | Show                                                                                                                                            |
| --- | ---------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Citizen          | **الشفافية** (`/transparency`).                                                   | Aggregates only: incoming, expenses, balance, average expense per delivered request, funding split, channels, underfunded need types. No names. |
| F2  | Citizen          | **تبرّع لبند رعاية طبية** from the shortage card, then the five steps of **تبرّع**. | The need is preselected. The receipt says no money was collected (manual payment; no gateway). A double click records one donation.             |
| F3  | Citizen          | Back to **الشفافية**, **تحديث**.                                                  | Incoming and the medical shortage move by the donated amount.                                                                                   |
| F4  | `malaz.operator` | **تأكيد التسليم** on a request, with the amount spent.                            | **المالية** (`/staff/finance`): expenses and delivered requests of the organization's own centers only; donor names are never shown here.       |
| F5  | `demo.platform`  | **المالية** → **سجل التبرعات** (`/staff/donations`).                              | Platform-wide figures, trends and channels; the donor register (platform administrators only). `malaz.viewer` and `partner.admin` are refused.  |

Reopen the damaged center afterwards (**تغيير الحالة** → active, with a
note). History is kept by design.
