# Dataset relationships

## Observed relationship map

```text
centers.json (495)
  id [unique]
    ^
    | requests.center_id (200/200 valid)
    |
requests.json (200)

guide.json (24)
  no observed identifier reference to either dataset
```

## Request-to-center relationship

`requests.center_id` references `centers.id`.

- All 200 request references resolve successfully.
- There are no orphaned or malformed center references.
- All references target the 12 records whose `type` is `aid_center`.
- All 12 aid centers are referenced at least once.
- No request references a hospital, clinic, or water point.
- Every request’s `governorate` equals its referenced center’s `governorate`.
- Requests per aid center range from 3 to 40.

This is a many-requests-to-one-center relationship in the supplied data. Whether center assignment may later change, and whether assignment history must be preserved, are unresolved business decisions.

## Geographic derivation

Requests do not contain latitude or longitude. Their `governorate` value may have been copied from the assigned center, but the dataset does not record derivation. The value must not be interpreted as citizen GPS location.

The center coordinates provide the reference data required for client-side nearest-center calculation. Only the selected `center_id` needs to cross the client/server boundary.

## Guide relationships

Guide records have no `center_id`, `request_id`, or other cross-dataset identifier. Their categories are presentation/editorial categories and do not exactly match request `need_type` values:

- Shared concepts exist for `water` and `food`.
- Guide `first_aid` is not request `medical`.
- Guide categories such as `contacts`, `safety`, `hygiene`, and `wellbeing` have no direct request-category equivalent.
- Request categories `medical`, `shelter`, and `other` should not be joined to guide categories without an approved mapping.

## Identifier observations

| Entity        | Observed format          | Observed uniqueness | Relationship role                                           |
| ------------- | ------------------------ | ------------------- | ----------------------------------------------------------- |
| Center        | `ctr_` + 3 digits        | 495/495 unique      | Primary/source identifier; referenced by requests           |
| Request       | `req_` + 4 digits        | 200/200 unique      | Request identifier; not referenced by another supplied file |
| Tracking code | `MZ-` + 4 digits         | 200/200 unique      | Public lookup value; not a cross-dataset foreign key        |
| Guide article | `gd_<topic>_` + 2 digits | 24/24 unique        | Standalone article identifier                               |

The formats describe current data only. Future identifier type, length, generation, and whether source IDs become database primary keys require approval.

## Proposed relational validation

- During import, load or validate centers before requests and reject any unresolved `center_id`.
- Enforce uniqueness for each dataset’s `id`; independently enforce tracking-code uniqueness.
- Validate request assignment to an allowed center type according to an explicit business rule.
- Do not derive, store, or transmit citizen coordinates from these relationships.
- Do not create a guide/request foreign key from superficial category-name similarity.
- Decide whether request governorate remains stored data or becomes a derived display value from the assigned center.
