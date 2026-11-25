# Dataset quality and integrity report

## Audit scope and integrity baseline

This audit parsed and inspected the three source files without formatting, normalizing, rewriting, renaming, or staging them.

| Dataset         |          Size | SHA-256 before audit                                               | Actual records |
| --------------- | ------------: | ------------------------------------------------------------------ | -------------: |
| `centers.json`  | 200,480 bytes | `7de119f77fccc4ac1515948ddf5ad90f4cb2dffbcff45f46c22d1ceacab2e498` |            495 |
| `requests.json` |  92,792 bytes | `31c953316aceae6f76a29dff6962300b820574ab0fc2091a0627f274f5810b32` |            200 |
| `guide.json`    |  37,432 bytes | `e083071824eebd70c6ef2f2794a3a7cfc80669197b095ed485409adcea82d95d` |             24 |

All files are valid JSON arrays. Post-audit hashes must be compared with this baseline before handoff.

## Cross-dataset quality summary

| Check                                                   | Result                                                             |
| ------------------------------------------------------- | ------------------------------------------------------------------ |
| Malformed JSON                                          | None                                                               |
| Malformed top-level records                             | None observed                                                      |
| Missing object fields                                   | None; every record in each file has that file’s complete field set |
| Exact duplicate records                                 | None                                                               |
| Duplicate primary/source IDs                            | None                                                               |
| Unexpected types                                        | None relative to each field’s observed type set                    |
| Leading/trailing whitespace in inspected scalar strings | None                                                               |
| Invalid ISO-style timestamps                            | None                                                               |
| Broken request-to-center references                     | None                                                               |
| Source files modified during audit                      | Pending final hash verification                                    |

## Centers findings

### Passed checks

- 495 unique IDs, consecutively numbered `ctr_001`–`ctr_495`.
- Four location types: 12 aid centers, 226 hospitals, 131 clinics, and 126 water points.
- Exactly 12 MALAZ-managed aid centers are present.
- All coordinates are numeric, globally valid, unique as coordinate pairs, and within the supplied Cairo/Giza bounding box.
- No required-present string is empty.
- All status timestamps use the same valid `YYYY-MM-DDTHH:mm:ssZ` representation.

### Quality considerations

- `name` is not unique: there are 365 distinct values across 495 records. Eight names are duplicated; the generic name `نقطة مياه شرب` occurs 123 times. IDs, not names, must identify centers.
- `phone` is null for 423 records. Of 72 non-null values, 19 contain separators consistent with compound/multiple contact values. Treat this field as raw source text until a normalization policy exists.
- `managed_by` is null for all 483 non-aid locations and `ملاذ` for all 12 aid centers.
- `status_note` is null everywhere, so its future non-null data type is not demonstrated.
- `operational_status` is `active` everywhere. The file cannot validate proposed inactive, damaged, or closed states or transitions.
- All 483 OSM records lack a dataset-level OSM snapshot date, object identifier, or license/provenance metadata beyond `source: osm`.
- Coordinate range validation does not establish real-world positional accuracy.

## Requests findings

### Passed checks

- 200 unique sequential request IDs and 200 unique tracking codes.
- No missing fields, exact duplicate records, duplicate request texts, or empty request texts.
- All 200 center references resolve to the 12 MALAZ aid centers.
- All request governorates match the referenced centers.
- All non-null people counts are positive integers from 1 to 50.
- All priority scores are integers; the observed range is 5 to 86.
- All timestamps are valid UTC ISO strings, and no update precedes creation.
- No obvious email addresses, long digit sequences resembling phone numbers, or coordinate-like decimal values were detected in request text. This is a pattern check, not proof that free text contains no personal or sensitive information.

### Quality considerations

- `people_count` is null in 107/200 records (53.5%). The application needs an explicit distinction between unknown, not stated, and failed classification if those meanings matter.
- Public tracking codes contain only four decimal digits after `MZ-`. Although unique in this file, the namespace is small and potentially enumerable; production generation and lookup protections are unresolved.
- The priority scale is undocumented. Observing values 5–86 does not establish minimum/maximum rules or operational thresholds.
- Classification and priority fields have no AI provider, model/rule version, confidence, evaluation timestamp, or manual override provenance.
- Free-text requests concern humanitarian and medical needs and are inherently sensitive even without explicit identity fields. Access, retention, logging, and redaction policies are needed.
- Evidence strongly suggests demo seed data, but no explicit provenance flag confirms this.

## Guide findings

### Passed checks

- 24 unique IDs and titles; no duplicates or empty scalar fields.
- Every `steps` and `warnings` value is a non-empty array containing only strings.
- Every `source_url` is syntactically valid HTTPS.
- Every record includes source attribution, review state, and a valid UTC update timestamp.
- Emergency numbers and the fictional MALAZ number are clearly distinguishable in the supplied contacts article.

### Quality considerations

- Seven articles are `pending_expert_review`; this is significant for medical and safety guidance and must be visible to users.
- No explicit article or category order exists. Array position is the only current ordering signal, and ID suffixes are not reliably sequential in source order.
- URLs were syntax-checked only. This audit did not verify reachability, currency, licensing, or whether the linked content supports every statement.
- Sources and URLs are denormalized strings; 22 distinct values exist across 24 articles.
- Emergency contacts are embedded in prose arrays rather than structured contact objects, limiting machine validation and direct dialing.
- Guidance content may become stale. A review owner, review date policy, and offline cache version are not present.

## Privacy and sensitivity

- Centers include public-facing phone/contact text and precise facility coordinates. No citizen coordinates appear.
- Requests contain no name or phone fields, but `text` is uncontrolled free text and may receive personal data in future submissions. It must be treated as sensitive operational data.
- Guide content contains emergency and medical advice. Incorrect or outdated content could cause harm even though it is not personal data.
- No credentials, API keys, authentication secrets, or account records were observed in the three dataset schemas.

## Unresolved decisions affecting database design

1. What request status transitions are allowed among the observed `new`, `in_review`, and `delivered` states? Are cancellation, rejection, or reopening required?
2. Which center operational statuses are valid, and what transitions and audit information are required?
3. When a center closes, do existing requests remain assigned, move automatically, or require an NGO decision? How is reassignment history retained?
4. What is the priority-score range, interpretation, threshold policy, and manual override behavior?
5. Must production tracking codes retain the observed format? What entropy, uniqueness scope, collision handling, and rate limiting are required?
6. Are source string IDs retained as database primary keys, mapped to internal IDs, or preserved as external/source identifiers?
7. Is request `governorate` authoritative stored data or derived from the assigned center?
8. Which fields are accepted from a new citizen request? The dataset includes many server-generated fields that citizens must not control.
9. What does null `people_count` mean, and may NGO staff correct classification and population values?
10. Are only aid centers assignable, or may future requests target hospitals, clinics, or water points?
11. Which guide ordering rule should be authoritative, and how should pending-review articles behave offline?
12. What retention, deletion, access-control, and audit policies apply to request free text and AI recommendations?
13. What provenance metadata is required for AI recommendations and human overrides?
14. How will OSM provenance, licensing, refresh cadence, and source-record identity be recorded?
