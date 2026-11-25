# Centers data dictionary

## Dataset summary

- Source: `data/source/centers.json`
- Top-level JSON type: array
- Records: 495
- Record type: flat object; there are no nested objects or arrays
- All 13 fields occur in every record
- Unique identifier: `id` (495 distinct values; no duplicates)
- Exact duplicate records: none

## Fields

| Field                | Actual Type    | Required/Optional | Description                                 | Example                 | Notes                                                                                                                               |
| -------------------- | -------------- | ----------------- | ------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `id`                 | string         | Required          | Dataset identifier for a location           | `ctr_001`               | Unique. All observed values match `ctr_` plus three digits and run consecutively from `ctr_001` through `ctr_495`.                  |
| `name`               | string         | Required          | Display name of the location                | `مركز شباب الحي السادس` | Non-empty. Names are not unique; 365 distinct names exist.                                                                          |
| `type`               | string         | Required          | Location category                           | `aid_center`            | Observed values are listed below.                                                                                                   |
| `latitude`           | number         | Required          | Latitude in decimal degrees                 | `29.943826`             | Observed range: 29.920158 to 30.145972.                                                                                             |
| `longitude`          | number         | Required          | Longitude in decimal degrees                | `30.917183`             | Observed range: 30.912549 to 31.532383.                                                                                             |
| `governorate`        | string         | Required          | Governorate label in Arabic                 | `الجيزة`                | Observed values: `القاهرة`, `الجيزة`.                                                                                               |
| `city`               | string         | Required          | City, district, or locality label in Arabic | `مدينة 6 أكتوبر`        | 53 distinct values. The precise administrative level is unknown.                                                                    |
| `phone`              | string or null | Optional/nullable | Source-provided contact phone text          | null                    | Null in 423 records. Some non-null strings contain multiple phone values or separators; it is not a normalized single-number field. |
| `source`             | string         | Required          | Origin of the record                        | `manual`                | Observed values: `manual`, `osm`. The exact import provenance/version is not included.                                              |
| `managed_by`         | string or null | Optional/nullable | Organization managing the location          | `ملاذ`                  | `ملاذ` for all 12 aid centers; null for the other 483 records.                                                                      |
| `operational_status` | string         | Required          | Current operational state                   | `active`                | Every record is `active`; the dataset does not establish any other valid state.                                                     |
| `status_note`        | null           | Optional/nullable | Intended note about operational status      | null                    | Null in all 495 records, so the future non-null type and semantics are not demonstrated by this dataset.                            |
| `status_updated_at`  | string         | Required          | Time associated with the operational status | `2026-11-24T00:00:00Z`  | All records contain the same valid UTC ISO 8601 timestamp.                                                                          |

“Required” means the field is present in every supplied record; it is not yet an approved API or database requirement.

## Observed distributions

### Location types

| Observed `type` | Count |
| --------------- | ----: |
| `aid_center`    |    12 |
| `hospital`      |   226 |
| `clinic`        |   131 |
| `water_point`   |   126 |

The dataset does contain exactly 12 aid centers. Their identifiers are `ctr_001` through `ctr_012`; seven are in Cairo and five are in Giza. All 12 have `source: manual`, `managed_by: ملاذ`, and `operational_status: active`.

### Geography and provenance

| Field/value           | Count |
| --------------------- | ----: |
| Governorate `القاهرة` |   335 |
| Governorate `الجيزة`  |   160 |
| Source `osm`          |   483 |
| Source `manual`       |    12 |

All coordinate pairs are unique and valid against global latitude/longitude ranges. They also fall within a compact Cairo/Giza-area bounding box. Geographic accuracy against the real-world locations was not independently verified.

## Map and nearest-center requirements

The observed fields needed to render a map marker are `id`, `name`, `type`, `latitude`, `longitude`, and `operational_status`. `governorate` and `city` support labels and filtering.

Client-side nearest-aid-center calculation requires, at minimum, `id`, `type`, `latitude`, `longitude`, and `operational_status`. The client must filter to `type === "aid_center"` and an approved active-status value before calculating distance. The supplied dataset demonstrates only `active`; other status values must not be invented from this file.

## Validation recommendations

These are proposed checks, not additional observed values:

- Require a top-level array of objects and reject unknown fields during controlled imports.
- Require all fields currently present in every record; allow null only for `phone`, `managed_by`, and `status_note` until requirements say otherwise.
- Require `id` to be a non-empty unique string. The observed `^ctr_\\d{3}$` pattern may be enforced for this import only, pending a decision on future identifier growth.
- Require finite numeric latitude in `[-90, 90]` and longitude in `[-180, 180]`; optionally apply an approved Cairo/Giza service-area boundary as a separate business check.
- Restrict categorical fields to their observed values only after product approval. In particular, the single observed operational status is not a complete transition model.
- Preserve `phone` as raw source text during import. Normalize into separate contact records only after a phone-data policy is approved.
- Parse `status_updated_at` as an ISO 8601 UTC timestamp while preserving the original source file.
- Do not use `name` as an identifier: eight names are repeated, including the generic `نقطة مياه شرب` 123 times.
