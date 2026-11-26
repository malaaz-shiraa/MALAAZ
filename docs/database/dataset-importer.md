# Dataset importer

The importer validates the three audited source files without modifying them. The
guide remains file-backed; its import run records a zero inserted count.

## Validation

From the repository root:

```sh
npm run data:validate --workspace server
```

Validation reads and hashes every source file, applies strict Zod schemas,
checks duplicate identifiers and tracking codes, and verifies request-to-center
references. It performs no database writes and does not load the database module.

## Initial import

The initial import is intentionally guarded and must not be run until separately
approved. It requires:

- an empty application database;
- `--confirm-initial-import`;
- approved positive tracking-code and HMAC-key version numbers;
- `MALAZ_IMPORT_TRACKING_HMAC_KEY` supplied through local secret management with
  at least 32 bytes of entropy.

For the initial audited import, both approved values are `1`:

- tracking-code format version `1` means the legacy `MZ-####` source format,
  normalized to uppercase without whitespace or the separator before HMAC;
- HMAC key version `1` means the first environment-specific lookup key.

Future MALAZ Crockford Base32 codes or rotated keys must receive new version
numbers. Changing either meaning while retaining version `1` is not allowed.

## Local HMAC key configuration

The checked-in `.env.example` intentionally leaves the key blank. Generate it
with a cryptographically secure random generator and append it directly to the
ignored `server/.env` without printing or passing the value as a command-line
argument. One safe local approach from the repository root is:

```sh
umask 077
key_file="$(mktemp)"
openssl rand -base64 32 > "$key_file"
printf '\nMALAZ_IMPORT_TRACKING_HMAC_KEY=' >> server/.env
tr -d '\n' < "$key_file" >> server/.env
printf '\n' >> server/.env
shred -u "$key_file"
unset key_file
```

If `shred` is unavailable, delete the temporary file using the platform's secure
local procedure. Check that the variable does not already exist before appending
it. The generated value is 32 random bytes encoded as Base64; the encoding is
longer than 32 bytes and passes the importer's minimum-length guard. Do not echo
the value, paste it into shell history, store it in source data, or commit
`server/.env`. Production and shared demo environments should use their secret
manager rather than a file.

The command shape is:

```sh
npm run data:apply-initial --workspace server -- \
  --confirm-initial-import \
  --tracking-code-version 1 \
  --hmac-key-version 1
```

Do not place the HMAC key on the command line or in Git. The importer normalizes
legacy codes only for HMAC-SHA-256 digest generation and never persists or logs
the raw code. Centers, requests, initial histories, legacy AI provenance, and
import-run records are written in one transaction. Any validation, relationship,
count, or source-integrity failure aborts the whole transaction.

An identical completed import is a verified no-op. A changed source hash,
incomplete prior run, unexpected database content, or mismatched recorded counts
requires manual review and is never overwritten automatically.
