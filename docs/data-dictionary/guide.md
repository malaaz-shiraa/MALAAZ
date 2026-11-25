# Guide data dictionary

## Dataset summary

- Source: `data/source/guide.json`
- Top-level JSON type: array
- Records: 24
- Record type: object with two nested arrays of strings: `steps` and `warnings`
- All 11 fields occur in every record
- Unique identifier: `id` (24 distinct values; no duplicates)
- Exact duplicate records: none
- No explicit ordering field is present; source-array position is the only available ordering signal

## Fields

| Field           | Actual Type      | Required/Optional | Description                          | Example                                                                      | Notes                                                                                                                                                                   |
| --------------- | ---------------- | ----------------- | ------------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`            | string           | Required          | Article identifier                   | `gd_numbers_01`                                                              | Unique. All observed IDs follow `gd_<topic>_<two digits>`. The topic token is not always identical to `category` (`numbers` maps to contacts; `aid` maps to first aid). |
| `category`      | string           | Required          | Article category key                 | `contacts`                                                                   | Eight observed values are listed below.                                                                                                                                 |
| `icon`          | string           | Required          | Icon-name key for presentation       | `phone`                                                                      | 23 distinct values; `sun` is intentionally or coincidentally used twice. Compatibility with a particular icon-library version is not established by the data.           |
| `title`         | string           | Required          | Arabic article title                 | `أرقام الطوارئ`                                                              | Non-empty and unique.                                                                                                                                                   |
| `summary`       | string           | Required          | Short Arabic introduction            | `احفظ هذه الأرقام واكتبها على ورقة، فقد تنقطع الشبكة أو تنفد بطارية الهاتف.` | Non-empty; length range 53–110 characters.                                                                                                                              |
| `steps`         | array of strings | Required          | Ordered instructional items          | `["الإسعاف: 123", "الشرطة (النجدة): 122", …]`                                | Every array is non-empty, contains only strings, and has 3–8 items. Array order is meaningful for presentation.                                                         |
| `warnings`      | array of strings | Required          | Ordered warnings or cautionary notes | `["إذا لم تعمل الشبكة، توجّه إلى أقرب مركز مساعدة…", …]`                      | Every array is non-empty, contains only strings, and has 1–5 items.                                                                                                     |
| `source`        | string           | Required          | Human-readable source attribution    | `وزارة الداخلية المصرية / الحماية المدنية / GOV.UK`                          | Non-empty; 22 distinct strings. Multiple organizations may be combined in one string.                                                                                   |
| `source_url`    | string           | Required          | Source/reference URL                 | `https://www.gov.uk/foreign-travel-advice/egypt/getting-help`                | All values are syntactically valid HTTPS URLs; availability and content were not externally verified. There are 22 distinct URLs.                                       |
| `review_status` | string           | Required          | Editorial/expert review state        | `approved`                                                                   | Observed values: `approved`, `pending_expert_review`.                                                                                                                   |
| `updated_at`    | string           | Required          | Article update timestamp             | `2026-11-24T00:00:00Z`                                                       | All records contain the same valid UTC ISO 8601 timestamp.                                                                                                              |

“Required” means present in every supplied article; it is not yet an approved authoring contract.

## Observed distributions

### Categories

| Observed `category` | Count |
| ------------------- | ----: |
| `contacts`          |     1 |
| `water`             |     4 |
| `food`              |     2 |
| `first_aid`         |     5 |
| `safety`            |     6 |
| `shelter`           |     2 |
| `hygiene`           |     3 |
| `wellbeing`         |     1 |

### Review status

| Observed `review_status` | Count |
| ------------------------ | ----: |
| `approved`               |    17 |
| `pending_expert_review`  |     7 |

Pending-review articles must retain a visible review warning and should not be presented as expert-approved guidance.

## Emergency-number content

The single `contacts` article contains the following source values in its ordered `steps`: ambulance 123, police 122, civil defense/fire 180, mobile emergency 112, electricity 121, gas 129, water 125, and Cairo sanitation 175. Its warnings also contain MALAZ line 23202, explicitly labeled in the source text as a fictional project number rather than an official emergency number.

These values are documented as supplied. This audit does not independently verify that they are current or operational.

## Offline presentation metadata

The dataset contains stable IDs, categories, titles, summaries, icons, ordered step/warning arrays, source attribution, review state, and a common update timestamp. These fields are sufficient to render cached guide articles. There is no article sort key, category sort key, locale field, version number, cache version, or emergency-number-specific structured object. The application must not silently infer a durable order without an approved rule.

## Validation recommendations

These are proposed checks, not invented article content:

- Require a top-level array, unique non-empty `id`, and non-empty strings for all scalar fields.
- Restrict `category` and `review_status` to the observed values only after editorial approval.
- Require `steps` and `warnings` to be non-empty arrays of non-empty strings while preserving their order.
- Validate `source_url` as HTTPS syntax and separately monitor link availability; a syntactically valid URL does not prove source correctness.
- Validate `icon` against the exact frontend icon set/version when that dependency is introduced, with an accessible text fallback.
- Parse `updated_at` as ISO 8601 UTC.
- Add an explicit ordering contract before relying on source-array order across imports.
- Keep the source and review label visible, especially for the seven pending articles and safety/medical guidance.
- Consider a structured emergency-contact representation only through an approved future data migration; do not parse and overwrite the source article.
