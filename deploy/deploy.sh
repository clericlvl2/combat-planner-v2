#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${DEPLOY_COPY:-}" ]]; then
  source_path="$(readlink -f "${BASH_SOURCE[0]}")"
  root="$(cd "$(dirname "$source_path")/.." && pwd)"
  copy="$(mktemp)"
  cp "$source_path" "$copy"
  DEPLOY_ROOT="$root" DEPLOY_COPY="$copy" exec bash "$copy"
fi
trap 'rm -f "$DEPLOY_COPY"' EXIT

root="$DEPLOY_ROOT"
deploy_dir="$root/deploy"
env_file="$deploy_dir/.env"
image_repository='ghcr.io/clericlvl2/combat-planner-v2'
health_attempts=12
health_interval=5
kept_snapshots=3
pull_attempts=3
pull_timeout=300
pull_interval=30

tag="${SSH_ORIGINAL_COMMAND:-}"
if [[ ! "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "refused: expected a release tag such as v1.2.3, got '${tag}'" >&2
  exit 1
fi

exec 9>"$root/.deploy.lock"
if ! flock -n 9; then
  echo 'refused: another deploy is running' >&2
  exit 1
fi

cd "$deploy_dir"

env_value() {
  sed -n "s/^$1=//p" "$env_file" | tail -n 1 | sed -e "s/^'\(.*\)'$/\1/" -e 's/^"\(.*\)"$/\1/'
}

set_app_image() {
  local line="APP_IMAGE=$1" next
  next="$(mktemp "$deploy_dir/.env.XXXXXX")" || return 1
  if grep -q '^APP_IMAGE=' "$env_file"; then
    awk -v line="$line" '/^APP_IMAGE=/ { print line; next } { print }' "$env_file" >"$next"
  else
    cat "$env_file" >"$next" && printf '%s\n' "$line" >>"$next"
  fi || { rm -f "$next"; return 1; }
  mv -f "$next" "$env_file" || { rm -f "$next"; return 1; }
}

health_url() {
  local url
  url="$(env_value BETTER_AUTH_URL)"
  url="${url//'${DOMAIN}'/$(env_value DOMAIN)}"
  printf '%s/api/health' "${url%/}"
}

healthy() {
  local url attempt
  url="$(health_url)"
  for ((attempt = 1; attempt <= health_attempts; attempt++)); do
    if curl -fsS --max-time 5 -o /dev/null "$url"; then
      echo "healthy: $url"
      return 0
    fi
    sleep "$health_interval"
  done
  echo "unhealthy: $url did not answer 200 within $((health_attempts * health_interval)) s" >&2
  return 1
}

snapshot_script='
const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const target = process.argv[1];
const keep = Number(process.argv[2]);
const dir = path.dirname(target);
fs.mkdirSync(dir, { recursive: true });
const db = new Database(process.env.DATABASE_PATH, { readonly: true, fileMustExist: true });
db.backup(target).then(
  () => {
    db.close();
    const old = fs
      .readdirSync(dir)
      .filter((name) => /^pre-.+\.db$/.test(name))
      .map((name) => ({ name, time: fs.statSync(path.join(dir, name)).mtimeMs }))
      .sort((a, b) => b.time - a.time)
      .slice(keep);
    for (const { name } of old) fs.unlinkSync(path.join(dir, name));
  },
  (error) => {
    console.error(error.message);
    process.exit(1);
  },
);
'

started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
previous_commit="$(git -C "$root" rev-parse HEAD)"
previous_image="$(env_value APP_IMAGE)"
new_image="$image_repository:${tag#v}"
snapshot="/data/backups/pre-$tag-$(date -u +%Y%m%dT%H%M%SZ).db"

echo "deploying $tag ($new_image) over $previous_commit ($previous_image)"

git -C "$root" fetch --tags origin
if ! git -C "$root" cat-file -e "refs/tags/$tag^{commit}:deploy/deploy.sh" 2>/dev/null; then
  echo "refused: $tag has no deploy/deploy.sh, so the next deploy could not run" >&2
  exit 1
fi
if ! git -C "$root" cat-file -e "refs/tags/$tag^{commit}:deploy/compose.yml" 2>/dev/null; then
  echo "refused: $tag has no deploy/compose.yml, so it could not be deployed" >&2
  exit 1
fi

tag_compose() {
  git -C "$root" show "refs/tags/$tag:deploy/compose.yml"
}

pull_with_retries() {
  local attempt
  for ((attempt = 1; attempt <= pull_attempts; attempt++)); do
    if tag_compose | APP_IMAGE="$new_image" timeout -k 30 "$pull_timeout" \
      docker compose --project-directory "$deploy_dir" -f - pull "$@"; then
      return 0
    fi
    echo "pull attempt $attempt of $pull_attempts failed" >&2
    if ((attempt < pull_attempts)); then
      sleep "$pull_interval"
    fi
  done
  return 1
}

pull_images() {
  pull_with_retries --policy missing caddy litestream || return 1
  pull_with_retries app || return 1
}

take_snapshot() {
  if [[ -n "$(docker compose ps -q --status running app)" ]]; then
    timeout -k 30 300 docker compose exec -T app node -e "$snapshot_script" "$snapshot" "$kept_snapshots"
  else
    timeout -k 30 300 docker compose run --rm --no-deps -T --entrypoint node app -e "$snapshot_script" "$snapshot" "$kept_snapshots"
  fi
}

failed_step=''

prepare() {
  tag_compose | APP_IMAGE="$new_image" docker compose --project-directory "$deploy_dir" -f - config -q ||
    { failed_step=config; return 1; }
  pull_images || { failed_step=pull; return 1; }
  take_snapshot || { failed_step=snapshot; return 1; }
  echo "snapshot: $snapshot in the data volume"
}

if ! prepare; then
  echo "deploy of $tag stopped before any change ($failed_step failed); no container was touched, the checkout is still $previous_commit" >&2
  exit 1
fi

if ! git -C "$root" checkout --detach "refs/tags/$tag"; then
  echo "deploy of $tag stopped before any change (checkout failed); no container was touched, the checkout is still $previous_commit" >&2
  exit 1
fi

switch_release() {
  set_app_image "$new_image" || return 1
  docker compose up -d --force-recreate --wait --pull never || return 1
  healthy || return 1
}

roll_back() {
  git -C "$root" checkout --detach "$previous_commit" || return 1
  set_app_image "$previous_image" || return 1
  docker compose up -d --force-recreate --wait || return 1
  healthy || return 1
}

if switch_release; then
  docker image prune -af || echo 'warning: image prune failed; the deploy itself succeeded' >&2
  echo "deployed $tag at $(git -C "$root" rev-parse HEAD)"
  exit 0
fi

echo "deploy of $tag failed; rolling back to $previous_commit ($previous_image)" >&2
if roll_back; then
  echo "rolled back to $previous_commit ($previous_image)" >&2
  exit 1
fi

snapshot_file="$(basename "$snapshot")"
cat >&2 <<EOF
rollback to $previous_commit ($previous_image) is not healthy either; no restore was attempted.
Read the logs first: docker compose logs app caddy
Restore only when the previous release fails on the database. The checkout and APP_IMAGE are already the previous release's.
Snapshot taken before the deploy, if the log above shows one: $snapshot in the data volume.
Copy it out of the volume before docker compose down or docker volume rm, as deploy in $deploy_dir:
  docker compose run --rm --no-deps -T --entrypoint cat app $snapshot > $root/$snapshot_file
Then follow deploy/README.md, Incidents, Restore from the pre-deploy snapshot.
Without a snapshot line above, restore from the bucket to the deploy start instead (deploy/README.md, Restore from the bucket, with -timestamp $started_at).
EOF
exit 2
