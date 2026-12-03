# MALAZ demo baseline dataset

The files in this directory are the **official MALAZ demo baseline**: the data
the preview and demo environments are seeded from, identical on every
developer machine. Field names and values follow
[`schemas/malaz-data-schema.md`](schemas/malaz-data-schema.md) (data schema
v1); the product requirements behind them are in
[`../plan-add.pdf`](../plan-add.pdf).

| File                           | Records | SHA-256                                                            |
| ------------------------------ | ------: | ------------------------------------------------------------------ |
| `source/centers.json`          |     495 | `bf203cfedef1dc571a3c4636dc022168b4f1eedd165065a56f8f42a41bd57f4e` |
| `source/requests.json`         |     200 | `0627801eb3bf27a2954d362ca3663e21b8a86724c39a2ef4fe7e3fc047ec0a15` |
| `source/donations.json`        |     300 | `9822deaecea5aecb105ce031bafb73359db9fc2c8c30b4476c2e9743ab1af107` |
| `source/guide.json`            |      31 | `255264d797905cfce1a4302284a6ef2935ee6988aa361f2bc7a54a7d3f8eb244` |
| `schemas/malaz-data-schema.md` |       — | `af022e10f15a3955b78d65a19e8e68f20bbb5ee0277826c727cad9898b6d3ae5` |

The importer accepts only these exact files: the hashes and counts are pinned
in `server/src/modules/imports/imports.schemas.js`. Changing a file is a
reviewed change to the code and this table together, never a silent edit.

## What is synthetic and what is public

- **Synthetic (demo only):** all 200 assistance requests (texts, tracking
  codes, priorities, statuses, expenses), all 300 donations (donor names are a
  first name and an initial, or a generic organization type), and the 12 aid
  centers' operational data (`managed_by: "ملاذ"`, demo phone `23202`). No
  record describes a real person's request or donation.
- **Public reference data:** the 226 hospitals, 131 clinics and 126 water
  points (`source: "osm"`) are real, publicly listed places from
  OpenStreetMap (© OpenStreetMap contributors, ODbL), with the names and
  phone numbers published there. Some clinics are named after their doctor.
  The two `out_of_service` states are demo values.
- **Guide:** 31 awareness articles summarized from the cited official sources
  (WHO, CDC, UNICEF, Red Cross, …), each with its source and URL.

The files contain no API keys, passwords, tokens, connection strings, emails
or national ID numbers; request texts contain no phone numbers or links.

## Expected contents

| Dataset   | Breakdown                                                                                 |
| --------- | ----------------------------------------------------------------------------------------- |
| Centers   | 12 aid centers, 226 hospitals, 131 clinics, 126 water points; 2 out of service            |
| Requests  | 75 `new`, 63 `in_review`, 62 `delivered` (each delivered one has an expense)              |
| Donations | 300: 126 anonymous, 3 in kind, 121 general (not earmarked), 55 earmarked to an aid center |
| Guide     | 31 articles in 9 categories, all `approved`                                               |

All timestamps are UTC (`…Z`), from 2026-11-14 to 2026-11-24. Every request
references an existing active aid center in the same governorate; every
earmarked donation references an existing aid center.

Expected financial figures (EGP), as served by `GET /api/v1/stats/public` and
`GET /api/v1/stats/shortages` after import:

| Figure                                  |                                     Value |
| --------------------------------------- | ----------------------------------------: |
| Incoming (`SUM(donations.amount)`)      |                                   154,800 |
| Expenses (`SUM(requests.amount_spent)`) |                                   118,770 |
| Balance                                 |                                    36,030 |
| Delivered requests                      |                                        62 |
| Underfunded need types (threshold 0.5)  | medical (1,750 earmarked vs 27,540 spent) |

## Validating (no database)

```sh
npm run data:validate -w server
```

`data:validate` checks centers, requests and the guide against the schema
(unique ids and tracking codes, cross-references, pinned hashes and counts)
and writes nothing. `donations.json` is validated the same way as the first
step of every `finance` run below, including its dry run.

## Importing into a fresh, isolated database

Use a new, empty PostgreSQL database that is **not** a development, preview or
production database. Commands run from `server/`; keep secrets in the
environment, never in files you commit.

```sh
cd server
export DATABASE_URL='postgresql://<owner>@127.0.0.1:<port>/<new_empty_database>'
unset MALAZ_MIGRATION_DATABASE_URL    # or set it to the same isolated database
export MALAZ_IMPORT_TRACKING_HMAC_KEY="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"

# 1. Schema
npx prisma migrate deploy --config prisma.config.js

# 2. Centers, requests (with their expenses) and guide check: empty database only
node scripts/import-datasets.js apply-initial \
  --confirm-initial-import --tracking-code-version 1 --hmac-key-version 1

# 3. Donations: dry run first (read-only transaction, nothing written)
node scripts/import-datasets.js finance

# 4. Donations: apply
node scripts/import-datasets.js finance --apply --confirm-finance-import
```

Expected reports:

- `apply-initial`: `Initial dataset import completed and verified.`
- `finance` dry run: `donations: records=300 inserted=300 … rejected=0`,
  `request expenses: records=62 … skipped=62` (already set by step 2),
  `Database writes performed: 0.`
- `finance --apply`: `inserted=300`, `Database writes performed: 300.`
- Running step 2 or 4 again is idempotent: `apply-initial` reports the import
  is already complete, and `finance --apply` reports `skipped=300`,
  `skipped=62` and `Database writes performed: 0.`

The `finance` import also works on a database seeded from the earlier
baseline: it fills the expense of requests that are still `delivered` (keeping
their `updated_at`), skips requests staff have changed since, and rejects the
whole run, writing nothing, if a stored value differs. Details:
[`docs/database/import-strategy.md`](../docs/database/import-strategy.md).

## Tests that use these files

`server/test/imports.test.js`, `finance-import.test.js`, `stats.test.js`,
`citizen-api.test.js` (guide), `ai.priority-formula.test.js` and
`ai.providers.test.js` read `data/source/` directly; the validation tests fail
if a file differs from the pinned hash or count.
