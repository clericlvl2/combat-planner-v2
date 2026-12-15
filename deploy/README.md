# Deploy

Combat Planner in production on one Ubuntu 24.04 VPS (`linux/amd64`, 1 GB RAM, 10 GB disk):
HTTPS on a domain and a continuous SQLite backup to Yandex Object Storage.

`compose.yml` runs three services:

- `app`: the release image `ghcr.io/clericlvl2/combat-planner-v2:<version>`, pulled anonymously.
  No port is published; only Caddy reaches it. It gets the auth secrets, the optional `GOOGLE_*`
  and `GITHUB_*` sign-in pairs and `ADMIN_PAGE=1` (the owner's status page `/admin`), never the
  bucket key. It runs the database migrations on every start.
- `caddy`: `caddy:2` on ports 80/tcp and 443/tcp+udp with automatic Let's Encrypt certificates
  for `DOMAIN` and `www.DOMAIN`; proxies `DOMAIN` to `app:3000`, redirects `www.DOMAIN`, answers
  413 to a body over 64 KiB under `/api/` and asks for `ADMIN_USER` and its password (checked
  against `ADMIN_PASSWORD_HASH`) on `/admin*`. It refuses to start while either variable is empty.
- `litestream`: `litestream/litestream:0.5` (0.5.20 or later: earlier versions exceed the bucket's free LIST quota), replicating
  `/data/combat-planner.db` to the bucket every 5 min and serving Prometheus metrics on port 9090
  inside the compose network, read by the status page. It runs as uid 1000, like `app`, and starts
  once `app` is healthy, so `app` creates the `data` volume with the right owner.

`caddy` and `litestream` are pinned by image digest. Every container has a read-only root
filesystem and memory limits: `app` 512 MB, `caddy` and `litestream` 128 MB.

Every setting lives in `deploy/.env` on the server only; `.env.example` says where each value comes
from. The app refuses to start on a wrong setting and names the variable in
`docker compose logs app`. Litestream copies only the database: `BETTER_AUTH_SECRET` and
`LINK_SECRET` are kept in the password manager. Wrong secrets, or a
changed `DOMAIN`, sign everyone out and break every shared player link; accounts and combats stay.

Placeholders: `<server-ip>`, `<bucket>`, `<domain>` (`DOMAIN`), `~/.ssh/<key>` (the operator's SSH
key), `<tag>` (a release tag, `vX.Y.Z`) and `<version>` (the tag without the `v`; image tags have none).

## First setup

Prerequisites:

- SSH access as `root` by key, e.g. `ssh -i ~/.ssh/<key> root@<server-ip>`.
- A domain whose `A` records for the bare name and `www` point to the server (`dig +short <domain>`).
- A Yandex Object Storage bucket (standard class, public access off, versioning off: Litestream
  deletes its own old files) and a service account with the folder role `storage.editor` and a
  static access key.

Commands run as root: log in as `root` until step 1 restarts SSH, afterwards as `deploy` and
`sudo -i`. Commands marked "As `deploy`" run without `sudo`.

1. **Base system.**
   - `lsb_release -d` shows Ubuntu 24.04; on another release confirm Docker's apt repository for
     it first. Then `apt update && apt upgrade -y`.
   - Create the user `deploy` with sudo and root's keys; keep the password chosen at the prompt in
     the password manager.

     ```sh
     adduser --gecos '' deploy
     usermod -aG sudo deploy
     install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
     install -m 600 -o deploy -g deploy /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
     ```

   - Refuse root and password logins. The name sorts before `50-cloud-init.conf`, and the first
     value of a setting wins:

     ```sh
     printf 'PasswordAuthentication no\nPermitRootLogin no\n' > /etc/ssh/sshd_config.d/00-hardening.conf
     sshd -T | grep -E '^(passwordauthentication|permitrootlogin) '
     ```

     Both read `no`. Run `systemctl restart ssh` only after `ssh -i ~/.ssh/<key>
     deploy@<server-ip>` and `sudo -i` work from a second terminal.

2. **Swap.**

   ```sh
   fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
   echo '/swapfile none swap sw 0 0' >> /etc/fstab
   echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf
   sysctl -p /etc/sysctl.d/99-swap.conf
   ```

3. **Firewall.**

   ```sh
   ufw allow OpenSSH
   ufw allow 80,443/tcp
   ufw allow 443/udp
   ufw enable
   ```

   Ports published by Docker bypass ufw; `compose.yml` publishes only Caddy's.

4. **Docker.** Docker Engine with the compose plugin from Docker's apt repository, in place of
   Ubuntu's `docker.io` packages:

   ```sh
   apt-get remove -y docker.io docker-compose docker-compose-v2 podman-docker containerd runc
   apt-get install -y ca-certificates curl git
   install -m 0755 -d /etc/apt/keyrings
   curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
   chmod a+r /etc/apt/keyrings/docker.asc
   echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
   apt-get update
   apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
   echo '{"log-driver": "local", "log-opts": {"max-size": "10m", "max-file": "3"}}' > /etc/docker/daemon.json
   systemctl daemon-reload && systemctl reset-failed docker.service docker.socket
   systemctl restart docker.socket docker
   usermod -aG docker deploy
   ```

   Log in again as `deploy` for the group to apply; `docker compose version` prints a version.

5. **Files.** The checkout is read-only on the server and always on a release tag (detached
   `HEAD`), the same release as the app image; only `deploy/.env` is added. `<tag>` is the latest
   [release](https://github.com/clericlvl2/combat-planner-v2/releases).

   ```sh
   git clone --branch <tag> https://github.com/clericlvl2/combat-planner-v2 /opt/combat-planner
   chown -R deploy:deploy /opt/combat-planner
   ```

   As `deploy`, `cd /opt/combat-planner/deploy`, then `cp .env.example .env`, `chmod 600 .env` and
   `nano .env`: set `APP_IMAGE` to `ghcr.io/clericlvl2/combat-planner-v2:<version>`.

6. **Registry check.** As `deploy`: `docker pull "$(sed -n 's/^APP_IMAGE=//p' .env)"`. When ghcr.io
   does not answer from the server, move the image by hand: `docker pull
   --platform linux/amd64 <image>`, `docker save <image> | gzip` and `scp` on the operator's
   machine (the image is multi-arch), `docker load` on the server. Also `docker pull` the `caddy`
   and `litestream` images of `compose.yml` (Docker Hub): a `docker save`/`docker load` copy
   carries no repo digest and does not satisfy a digest-pinned image.

7. **Secrets.** As `deploy`, run `openssl rand -hex 32` twice, then `nano .env` and fill in:
   - `DOMAIN`: the bare domain, e.g. `planner.example.com`;
   - `BETTER_AUTH_SECRET` and `LINK_SECRET`: the two generated values;
   - `LITESTREAM_BUCKET`: `<bucket>`; `LITESTREAM_ACCESS_KEY_ID` and
     `LITESTREAM_SECRET_ACCESS_KEY` from the Yandex console;
   - `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` from a GitHub OAuth App with the callback URL
     `https://<domain>/api/auth/callback/github`; without them `/api/health/checks` stays 503;
   - optionally `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` with the redirect URI
     `https://<domain>/api/auth/callback/google`; an empty pair keeps that sign-in off. A change to
     a pair takes `docker compose up -d app`.

   Save the file, then set `ADMIN_USER` and `ADMIN_PASSWORD_HASH` by [Admin page](#admin-page)
   steps 1–2: hashing needs every other variable in `.env` already saved.

   Copy the two secrets into the password manager, then `clear`. Never pass secrets as command
   arguments.

8. **Start.** Without the `A` records Caddy cannot obtain the certificate.

   ```sh
   docker compose up -d
   docker compose ps
   curl -fsS https://<domain>/api/health
   docker compose logs litestream
   ```

   - `app` is healthy, `caddy` and `litestream` running.
   - `curl` prints `{"status":"ok"}`; the first certificate takes Caddy up to a minute.
   - The Litestream log shows replication and no errors; the bucket lists `combat-planner.db/`.

9. **Smoke.** From a phone: sign up, create a combat, add a unit, share the player link; open it on
   a second device, where a change by the DM appears within a second.
10. **Restore drill.** Run the [restore drill](#restore-drill) once, then set up the
    [Deploy key](#deploy-key) and [Monitoring](#monitoring).

## Admin page

`https://<domain>/admin` shows server load, usage, a 14-day table, the status of every part of the
stack and the newest errors. The page reloads every 30 s; checks run every minute, the database
`quick_check` every 10 min. Login setup, as `deploy` in `/opt/combat-planner/deploy`:

1. Choose a login and a long password; keep both in the password manager.
2. `docker compose run --rm --no-deps caddy caddy hash-password` asks for the password twice and
   prints its hash. `nano .env`: set `ADMIN_USER` to the login and `ADMIN_PASSWORD_HASH` to the
   hash in single quotes, e.g. `ADMIN_PASSWORD_HASH='$2a$14$…'`: unquoted, Compose reads each `$`
   as a variable. Then `clear`.
3. When the stack already runs: `docker compose up -d --force-recreate caddy app litestream`.

«Последние ошибки» lists the newest 20 uncaught browser errors and unhandled server errors the app
records, without address, user, header, URL query or fragment. The check «Ошибки за час» turns red
from 1 server error or 10 browser errors in the last hour.

## Monitoring

`GET /api/health/checks` exists while `ADMIN_PAGE=1`, outside the admin login: `200
{"status":"ok"}` while no row of the section «Проверки» on `/admin` is red, `503
{"status":"problem"}` otherwise, with no row names. It does not see the section with server load,
app memory, free disk and database size: a full disk or overload turns those rows red on `/admin`
and leaves this endpoint at 200. It stays 503 while GitHub sign-in is unconfigured.

The Docker healthcheck and `deploy.sh` read only `/api/health`: a red check never restarts the
container or rolls back a deploy. UptimeRobot e-mails the owner; in its dashboard:

1. HTTP(s) keyword monitor `https://<domain>/api/health`, keyword `ok`, interval 5 min.
2. HTTP(s) monitor `https://<domain>/api/health/checks`, alert on any status other than 200,
   interval 5 min.

The first alert means the site is down, the second a red row on `/admin` ([Incidents](#incidents)).

## Deploy

A release deploys itself: the `release` workflow ends with the job `deploy`
(`.github/workflows/deploy.yml`), which waits in the GitHub environment `production` until the
owner presses "Review deployments" → "Approve and deploy" on the run. A manual run deploys any
released tag, the current one (redeploy) or an older one (rollback):

```sh
gh workflow run deploy -f tag=<tag>
```

The job refuses a tag that is not `vX.Y.Z` or has no GitHub Release, then runs `deploy/deploy.sh`
as `deploy` through the deploy key ([Deploy key](#deploy-key)); the script's output is the job log
and its exit code the result ([Deploy exit codes](#deploy-exit-codes)).

`deploy.sh` refuses to run beside another deploy (`/opt/combat-planner/.deploy.lock`) and refuses a
tag without `deploy/deploy.sh` or `deploy/compose.yml`. It touches nothing until the tag's images
are local and the data is saved: it validates the tag's `compose.yml` (`config`) and pulls its
images in two pulls: `caddy` and `litestream` with `--policy missing` (digest-pinned, Docker Hub),
then `app` with the default policy (ghcr.io, so a re-pushed tag is refreshed). Each pull has 3
attempts of up to 5 min (`timeout -k 30`), 30 s apart. Relative paths in the tag's `compose.yml`
resolve against the running checkout during `config` and `pull`. It then snapshots the database
through the running app into the `data` volume (`/data/backups/pre-<tag>-<UTC time>.db`, the newest
3 stay; limited to 5 min), through a one-off `docker compose run` when the app is not running. Only
then it checks out the tag (a failed checkout stops the deploy before any change), sets `APP_IMAGE` in `.env`, recreates the containers with `--pull never` and retries
`<BETTER_AUTH_URL>/api/health` 12 times, 5 s apart. On success it runs `docker image prune -af`.
On failure after the checkout it checks out the previous commit, restores the previous `APP_IMAGE`
and recreates the containers. It runs from a copy of itself taken before the checkout, so a change
to `deploy.sh` applies from the next deploy: the release that ships a `deploy.sh` change deploys
with the previous script.

Run `docker image prune -af` by hand only while the stack is up: with no containers it also
removes the `caddy` and `litestream` images, and the stack then needs Docker Hub and ghcr.io.

The app migrates the database on every start, and a release's code may not run on a schema
migrated by a newer one: a rollback to an older tag across a migration needs the database restored
first ([Restore from the pre-deploy snapshot](#restore-from-the-pre-deploy-snapshot)).

## Deploy key

One-time setup of the deploy button. The private key lives only on the operator's machine and in
the GitHub secret and is never printed or pasted. The key is created once; a new server reuses it
(steps 2–4).

1. On the operator's machine, create the key:

   ```sh
   ssh-keygen -t ed25519 -N '' -C 'github-deploy' -f ~/.ssh/combat_planner_github_deploy
   ```

2. Allow it on the server for `deploy/deploy.sh` only (`command=` fixes the script, `restrict`
   turns off forwarding and the PTY):

   ```sh
   printf 'command="/opt/combat-planner/deploy/deploy.sh",restrict %s\n' \
     "$(cat ~/.ssh/combat_planner_github_deploy.pub)" \
     | ssh -i ~/.ssh/<key> deploy@<server-ip> 'cat >> ~/.ssh/authorized_keys'
   ```

3. Read the server's host key and check it against the server's own; the two fingerprints must be
   equal, otherwise stop:

   ```sh
   ssh-keyscan -t ed25519 <server-ip> > /tmp/combat_planner_known_hosts
   ssh-keygen -lf /tmp/combat_planner_known_hosts
   ssh -i ~/.ssh/<key> deploy@<server-ip> 'ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub'
   ```

4. Create the GitHub environment `production` with the owner as its required reviewer, and its
   three secrets (on a new server only `DEPLOY_HOST` and `DEPLOY_KNOWN_HOSTS` change):

   ```sh
   gh api -X PUT repos/clericlvl2/combat-planner-v2/environments/production --input - <<EOF
   {"reviewers": [{"type": "User", "id": $(gh api user --jq .id)}]}
   EOF
   gh secret set DEPLOY_HOST --env production --repo clericlvl2/combat-planner-v2 --body '<server-ip>'
   gh secret set DEPLOY_KNOWN_HOSTS --env production --repo clericlvl2/combat-planner-v2 < /tmp/combat_planner_known_hosts
   gh secret set DEPLOY_SSH_KEY --env production --repo clericlvl2/combat-planner-v2 < ~/.ssh/combat_planner_github_deploy
   rm /tmp/combat_planner_known_hosts
   ```

5. Test: `gh workflow run deploy -f tag=<tag>` and approve the run; the job ends green.

Revoke the key by deleting its line from `/home/deploy/.ssh/authorized_keys` and the GitHub secret.

## Manual deploy

For emergencies, e.g. when GitHub Actions is down. Production runs released code only: the image
and the `deploy/` files of the same release tag. Never deploy a tag older than v0.3.0: it has no
`deploy/deploy.sh`, and the deploy key can run nothing else. A manual deploy takes no lock and no
automatic snapshot.

As `deploy`, in `/opt/combat-planner/deploy`:

1. Snapshot the database through the running app, before anything is recreated:

   ```sh
   docker compose exec -T app node -e "
   const Database = require('better-sqlite3');
   require('node:fs').mkdirSync('/data/backups', { recursive: true });
   const db = new Database(process.env.DATABASE_PATH, { readonly: true, fileMustExist: true });
   db.backup('/data/backups/pre-<tag>-manual.db').then(() => db.close(), (e) => {
     console.error(e.message);
     process.exit(1);
   });
   "
   ```

2. Check out the release's files:

   ```sh
   git fetch --tags origin && git checkout --detach <tag>
   ```

3. `nano .env`: set `APP_IMAGE` to `ghcr.io/clericlvl2/combat-planner-v2:<version>`.
4. Pull the image and recreate the containers (a bind-mounted file such as `Caddyfile` reaches its
   container only when the container is recreated):

   ```sh
   docker compose pull --policy missing && docker compose up -d --force-recreate --wait
   curl -fsS https://<domain>/api/health
   ```

Rollback is the same with the previous tag; across a migration restore first
`pre-<tag>-manual.db` ([Restore from the pre-deploy snapshot](#restore-from-the-pre-deploy-snapshot),
with that file) or the bucket with `-timestamp` before the manual deploy.

## Incidents

Commands run as `deploy`, in `/opt/combat-planner/deploy`.

### Site down

The UptimeRobot alert on `/api/health`:

```sh
docker compose ps
docker compose logs --tail=200 app caddy litestream
df -h /var/lib/docker
free -h
docker compose up -d
```

- A container missing or restarting: read its log; the app names a wrong `.env` setting. After a
  deploy: [Deploy exit codes](#deploy-exit-codes).
- Disk full: `docker system df` and `du -xh / --max-depth=2 | sort -h | tail` find the consumer;
  `docker image prune -af` only while all three containers exist. Then `docker compose up -d`.
- The database damaged or lost: [Restore from the bucket](#restore-from-the-bucket).

### A red row on /admin

- «Сайт отвечает (/api/health)», «Перенаправление с www», «Сертификат TLS» (under 14 days left):
  the public site as the server sees it; start with `docker compose logs caddy`, DNS and ports.
- «База данных: SELECT 1», «quick_check»: the database does not answer or is corrupt; restore.
- «Litestream»: no sync for over 5 min, errors in the last 15 min, or changes not uploaded for over
  15 min; read `docker compose logs litestream` (bucket, key, network). Backups are stale
  meanwhile.
- «Вход через GitHub»: `GITHUB_CLIENT_ID` or `GITHUB_CLIENT_SECRET` is unset in `.env`.
- «Очистка ссылок игроков»: no sweep for over 3 min; `docker compose restart app`.
- «Ошибки за час»: read «Последние ошибки», then `docker compose logs app`.
- Not seen by the monitor: «Нагрузка» (5-min load above 1.5 × cores), «Память приложения» (above
  80% of the 512 MB limit), «Свободно на /data» (under 1 GB).

### Deploy exit codes

- **0**: deployed.
- **The job fails before the script runs**: the workflow refused a tag without a GitHub Release, or
  SSH exited 255 (host key mismatch against `DEPLOY_KNOWN_HOSTS`, wrong deploy key, server
  unreachable). Nothing was changed on the server.
- **1, `refused: …`**: nothing changed; the line names the cause (not a `vX.Y.Z` tag, another
  deploy running, a tag without `deploy/deploy.sh` or `deploy/compose.yml`). Fix it and run again.
- **1, `stopped before any change (config|pull|snapshot|checkout failed)`**: no container, checkout
  or `.env` was changed. `config`: the tag's `compose.yml` is invalid, or the tag needs a variable
  that the server's `deploy/.env` lacks. `pull`: the registry is not
  reachable from the server (step 6 of [First setup](#first-setup)). `snapshot`: read
  `docker compose logs app`.
- **1, `rolled back to <commit> (<image>)`**: the new release failed (recreate or health check)
  and the previous one runs again. Find the cause in the job log and `docker compose logs
  app`. The new release may have migrated the database before it failed; when the old release
  misbehaves on it, restore the [pre-deploy snapshot](#restore-from-the-pre-deploy-snapshot).
- **1, any other message**: a git command failed before the containers were touched.
- **2**: the rollback is unhealthy too and the script restored nothing; the new release has
  started and may have migrated the database. The checkout and `APP_IMAGE` are the previous
  release's. Read `docker compose logs app caddy` first; restore only when the old release fails on
  the database. The log prints the snapshot path and the copy command: follow
  [Restore from the pre-deploy snapshot](#restore-from-the-pre-deploy-snapshot), or without a
  snapshot line restore from the bucket with `-timestamp` set to the deploy start time in the log.

### Restore from the pre-deploy snapshot

`/data/backups/pre-<tag>-<UTC time>.db` in the `data` volume is the database exactly as it was
before the deploy of `<tag>`. The newest 3 stay; `docker volume rm` deletes them all.

1. Copy the snapshot out of the volume to the host, before `docker compose down` and
   `docker volume rm`. The command works with the containers present or gone (`--entrypoint ls app
   /data/backups` lists the snapshots):

   ```sh
   docker compose run --rm --no-deps -T --entrypoint cat app /data/backups/<snapshot>.db > /opt/combat-planner/<snapshot>.db
   chmod 644 /opt/combat-planner/<snapshot>.db
   ```

2. Set the previous release as in [Manual deploy](#manual-deploy) steps 2–3 and do not start the
   stack: the newer image would migrate the restored database again. After a `deploy.sh` rollback
   this is already done.
3. Replace the volume and put the snapshot in:

   ```sh
   docker compose down
   docker volume rm combat-planner_data
   docker compose run --rm --no-deps -v /opt/combat-planner:/restore:ro --entrypoint cp \
     app /restore/<snapshot>.db /data/combat-planner.db
   docker compose up -d --wait
   curl -fsS https://<domain>/api/health
   ```

4. Changes after the snapshot (the seconds before the restart) are lost; delete the host copy once
   the data checks out.
5. `docker compose logs litestream` shows a sync and no errors and the «Litestream» row on `/admin`
   is green within 5 min (15 min after an error); then run the [restore drill](#restore-drill).

### Restore from the bucket

The bucket holds the changes of the last 24 h (Litestream's default snapshot retention). Without
`-timestamp`, `restore` returns the latest replicated state, which contains any damage older than
5 min. With `-timestamp <RFC 3339, UTC>`, e.g. `2026-10-22T10:00:00Z`, it returns the last
replicated state strictly before that moment, possibly a few minutes earlier. Choose the moment
before the bad action, migration or deletion before anything is deleted: after 24 h the damaged
state is the only one left.

The release to run is the one that wrote the restored state, or a newer one; across a migration
that is the older release ([Manual deploy](#manual-deploy) steps 2–3 before starting).

**On a new server**: [First setup](#first-setup) steps 1–7 with the `<tag>` and `APP_IMAGE` of the
last deployed release (the last green run of `gh run list --workflow deploy`, else the latest
release) and the secrets and `DOMAIN` from the password manager, then create the `data` volume
through `app`, so it belongs to uid 1000, and restore into it (`-timestamp <RFC 3339, UTC>` before
the path for a moment before damage):

```sh
docker compose run --rm --no-deps --entrypoint true app
docker compose run --rm --no-deps litestream restore /data/combat-planner.db
```

Then [First setup](#first-setup) step 8 onwards, after the `A` records point to the new server.
Accounts, sessions, combats and player links work as before the loss, except for at most the last
5 min of changes. Redo [Deploy key](#deploy-key) steps 2–4 with the existing key (its `.pub` line
in `authorized_keys`, `DEPLOY_HOST`, `DEPLOY_KNOWN_HOSTS`); do not create a new key. Finish with
the checks of step 5 of the snapshot procedure.

**In place**: `restore` refuses to overwrite an existing database, so the volume is replaced, which
deletes the pre-deploy snapshots with it. First copy out any snapshot still wanted (step 1 of the
pre-deploy procedure) and, when the restore reverts a migration, set the previous release's
checkout and `APP_IMAGE` as in [Manual deploy](#manual-deploy) steps 2–3. Then (without
`-timestamp <…>` the latest replicated state comes back):

```sh
docker compose down
docker volume rm combat-planner_data
docker compose run --rm --no-deps --entrypoint true app
docker compose run --rm --no-deps litestream restore -timestamp <RFC 3339, UTC> /data/combat-planner.db
docker compose up -d --wait
curl -fsS https://<domain>/api/health
```

Finish with the checks of step 5 of the snapshot procedure.

### Restore drill

Restores the replica into a side file and checks the data; production keeps running. Run it once
after setup, then periodically (e.g. quarterly) and after any change to the bucket, the key or
`litestream.yml`.

```sh
docker compose run --rm --no-deps litestream restore -o /data/restore-test.db /data/combat-planner.db
docker compose run --rm --no-deps -e DATABASE_PATH=/data/restore-test.db app node -e "
const db = require('better-sqlite3')(process.env.DATABASE_PATH, { readonly: true });
console.log(db.pragma('integrity_check'));
console.log(db.prepare('select (select count(*) from user) as users, (select count(*) from combats) as combats').get());
"
docker compose exec app rm -f /data/restore-test.db /data/restore-test.db-wal /data/restore-test.db-shm
```

`integrity_check` prints `ok`; the counts match the app up to the last 5 min of changes.
