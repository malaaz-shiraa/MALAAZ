# Production deployment (https://malaaz.0xcode7.xyz)

How MALAZ actually runs in production since the public launch (v1.2.0,
4 Dec 2026). For the hosting-independent requirements, see
[deployment-guide.md](deployment-guide.md).

The server's address, the SSH keys, the database passwords, the HMAC keys
and the backup decryption identity are **not** in this repository. The
operator holds them privately (`~/.config/malaaz-production/` on the
operator's machine). The non-secret record on the server is
`/var/www/malaaz/DEPLOYMENT.md`.

## 1. Shape

```text
Visitor ──HTTPS──> Cloudflare (proxied, SSL mode Full (Strict))
                     │  HTTPS, Let's Encrypt certificate checked by Cloudflare
                     ▼
              nginx :443 on the VPS  ── only Cloudflare's IP ranges; others get 444
                │  static files: /var/www/malaaz/current/client/dist
                │  /api/  ──> 127.0.0.1:3100
                ▼
              malaaz-api (systemd, Node 24, user malaaz)
                │
                ▼
              PostgreSQL 16 (local socket/loopback), database malaaz
```

- **Host:** a Contabo VPS, Ubuntu 24.04, shared with another project
  (**waed**: PM2 on port 3000, its own nginx sites and certificates). Never
  stop, restart or reconfigure waed, and never reboot without a
  maintenance window agreed with its owner.
- **No Docker.** Native packages: nginx, PostgreSQL 16, Node 24
  (NodeSource), certbot, fail2ban, ufw.
- **AI:** `AI_PROVIDER=mock` and `CONVERSATION_AI_PROVIDER=mock`, meaning
  the local deterministic rules. Gemini is not configured and no citizen
  text leaves the server. Enabling it needs the approvals in
  [ai-operations.md](ai-operations.md).

## 2. Layout

| Path                                             | What                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| `/var/www/malaaz/releases/<tag>`                 | One directory per release (`git archive` of the tag, built in place) |
| `/var/www/malaaz/current`                        | Symlink to the live release                                          |
| `/var/www/malaaz/DEPLOYMENT.md`                  | Non-secret record of the installation                                |
| `/etc/malaaz/api.env`, `/etc/malaaz/migrate.env` | Secrets (root, mode 600). Never print them.                          |
| `/usr/local/sbin/malaaz-*`                       | Operator tools (§4)                                                  |
| `/var/backups/malaaz/`                           | Encrypted backups (root:malaaz-backup, 750; files 640)               |
| `/etc/nginx/sites-available/malaaz.0xcode7.xyz`  | The site                                                             |
| `/etc/nginx/snippets/malaaz-*.conf`              | Security headers, Cloudflare real-IP ranges                          |
| `/var/log/nginx/malaaz.{access,error}.log`       | nginx logs                                                           |

## 3. Services and ports

| Unit                               | Kind                         | Notes                                                                 |
| ---------------------------------- | ---------------------------- | --------------------------------------------------------------------- |
| `malaaz-api.service`               | API, enabled at boot         | `127.0.0.1:3100` only. One instance (in-memory rate limits).          |
| `malaaz-backup.timer`              | daily 03:30 (+ up to 10 min) | Encrypted `pg_dump`; keeps 30 days on the server                      |
| `malaaz-idempotency-cleanup.timer` | Sundays 04:15                | Deletes expired idempotency records (90-day retention)                |
| `malaaz-cloudflare-ips.timer`      | monthly                      | Refreshes Cloudflare's ranges, runs `nginx -t`, reloads only if valid |
| `certbot.timer` (system)           | twice daily                  | Renews the Let's Encrypt certificate (HTTP-01 via the acme location)  |
| `postgresql`, `nginx` (system)     | shared                       | Also used by other sites: reload, don't restart, nginx                |

Ports open in ufw: 22, 80 and 443 (needed by waed and certificate
renewal). MALAZ itself answers only Cloudflare (nginx `444` otherwise).
The API, PostgreSQL and port 3100 are not reachable from outside.

## 4. Everyday commands (as root on the server)

```bash
# Status and logs
systemctl status malaaz-api --no-pager
journalctl -u malaaz-api -n 200 --no-pager          # JSON logs; secrets and request text are redacted
curl -s http://127.0.0.1:3100/api/v1/health/ready    # {"status":"ready",...}
tail -f /var/log/nginx/malaaz.error.log
systemctl list-timers 'malaaz*' --no-pager

# Start, stop, restart (MALAZ only)
systemctl restart malaaz-api
systemctl stop malaaz-api
systemctl start malaaz-api

# nginx: ALWAYS test before reloading; never restart (shared with waed)
nginx -t && systemctl reload nginx

# Run a server script with the API's or the migration role's environment
malaaz-run api npm run -s <script>
malaaz-run migrate npm run -s db:migrate:deploy

# SQL as the owner role (reads SQL from stdin; prefer read-only queries)
echo "SELECT count(*) FROM centers WHERE is_demonstration;" | malaaz-sql

# Backups
systemctl start malaaz-backup.service                 # an extra backup now
ls -l /var/backups/malaaz/
malaaz-restore-drill /var/backups/malaaz/<file>.dump.age <identity file>   # into a throwaway database
```

## 5. Releasing a new version

1. Tag the release in Git after the full gate set
   (`bash scripts/ci.sh --database --browser`).
2. On the server, as `malaaz`: `git archive <tag>` (or a tarball of it)
   into `/var/www/malaaz/releases/<tag>`, then `npm ci`,
   `npm run prisma:generate --workspace server` and the client build
   (`npm run build`).
3. Take a backup: `systemctl start malaaz-backup.service`, and check the
   new file.
4. **Read every new migration** (`server/prisma/migrations/*/migration.sql`).
   Apply only additive, reviewed migrations. Never `migrate reset`,
   `db push`, `DROP` or `TRUNCATE`.
5. Switch: `ln -sfn releases/<tag> /var/www/malaaz/current`, then
   `malaaz-run migrate npm run -s db:migrate:deploy`.
6. Re-grant the runtime role (idempotent):
   `runuser -u postgres -- psql -d malaaz -v ON_ERROR_STOP=1 -v owner=malaaz_owner -v runtime=malaaz_app -f /var/www/malaaz/current/server/scripts/sql/runtime-role.sql`
   (see [database-operations.md](database-operations.md)).
7. `systemctl restart malaaz-api`, then check readiness, the home page
   and `/api/v1/centers` through the public URL.
8. Rollback: point `current` back at the previous release and restart.
   If the release applied migrations, read
   [rollback-plan.md](rollback-plan.md) §2.1 first.

The service worker picks up the new build at the next visit (the
precache name follows the build hash); `index.html` and
`service-worker.js` are served with `Cache-Control: no-cache`.

## 6. Backups

- **On the server:** daily, `pg_dump -Fc` encrypted with `age` to a public
  key; the private identity isn't on the server. Kept **30 days**. The
  restore drill (`malaaz-restore-drill`) passed on the backups taken at
  installation and before the launch; repeat it monthly.
- **Off-site:** a pull, so the server holds no credentials for anywhere
  else. The operator's machine runs `malaaz-offsite-pull` daily at 06:00
  (systemd user timer, `Persistent=true`). It connects as the restricted
  account `malaaz-offsite`, whose key is forced to
  `rrsync -ro /var/backups/malaaz/` (read-only, no shell, no forwarding).
  It copies only `malaaz-*.dump.age` files, keeps **90 days** locally in
  `~/MalaazOffsiteBackups/`, and warns when the newest copy is older than
  36 hours.
  - The user timer runs only while that user is logged in, unless
    lingering is enabled (`loginctl enable-linger <user>`). A second
    off-site target (another machine, or object storage with a separate
    key) is recommended.
- **Secrets backup:** the configuration secrets (env files, HMAC keys) were
  backed up separately and encrypted, and are held by the operator. Without
  the HMAC keys, existing tracking codes can't be verified after a restore.
- **Restore:** [database-operations.md](database-operations.md) §5. Always
  restore into a new database first.

## 7. Security state

- **TLS:** Cloudflare Full (Strict); origin certificate from Let's Encrypt,
  renewed by certbot. HTTP redirects to HTTPS.
- **Headers (nginx):** HSTS `max-age=31536000; includeSubDomains`, CSP,
  `X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
  `robots.txt` excludes `/staff`, `/api/` and `/offline-requests`.
- **Origin isolation:** nginx accepts only Cloudflare's ranges and takes
  the visitor IP from `CF-Connecting-IP`; the API trusts one proxy hop.
- **Rate limits:** in the API, per visitor IP: login 5 per 15 minutes,
  request submission 5 per minute, tracking 10 per minute, donations 10 per
  minute, statistics 60 per minute, chatbot 40 per minute, staff AI 30 per
  minute.
- **Database:** the API connects as `malaaz_app` (no DDL, no trigger
  control); migrations run as `malaaz_owner`. PostgreSQL listens on
  loopback only.
- **SSH:** fail2ban protects `sshd`. Root password login is still enabled,
  because other administrators of this shared host sign in with a password;
  disabling it would lock them out. Switch to keys only after every
  administrator has a key installed.
- **OS updates:** a kernel update and a few package updates (systemd,
  nftables, libtiff) were pending at launch, with a reboot required. They
  were not applied, because a reboot would interrupt waed. Apply them in a
  maintenance window agreed with waed's owner:
  `apt update && apt upgrade`, then reboot, then check both projects.
- **Staff accounts:** one platform administrator. Passwords follow the
  12-character policy; MFA is not available yet
  ([security-review.md](security-review.md) §2.2).

## 8. Data in production

- 495 centers from the repository dataset: 483 OpenStreetMap places
  (hospitals, clinics, water points) and 12 synthetic aid centers, which
  are flagged as demonstration records and never shown publicly or
  offered to citizens.
- No synthetic requests or donations were loaded. One system test request
  made before the launch was cancelled with a recorded reason; its history
  is kept.
- With no verified aid center yet, citizens' requests are received
  **pending triage**: the platform administrator sees them on the
  dashboard and routes them once real centers are added
  (**مراكز المساعدة → إضافة مركز**).
- Donations are recorded only. No money is collected online.
