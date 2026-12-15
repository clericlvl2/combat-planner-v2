import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vite-plus/test';

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../deploy/deploy.sh');
const previousImage = 'ghcr.io/clericlvl2/combat-planner-v2:0.1.0';
const newImage = 'ghcr.io/clericlvl2/combat-planner-v2:0.2.0';

const fakes = {
  git: `#!/usr/bin/env bash
echo "git $*" >> "$FAKE_LOG"
[ "$1" = -C ] && shift 2
case "$1" in
  rev-parse) cat "$FAKE_HEAD" ;;
  fetch) ;;
  cat-file)
    case "$*" in
      *:deploy/compose.yml) [ -z "\${FAKE_TAG_WITHOUT_COMPOSE:-}" ] ;;
      *) [ -z "\${FAKE_TAG_WITHOUT_SCRIPT:-}" ] ;;
    esac
    ;;
  show)
    [ -z "\${FAKE_SHOW_FAILS:-}" ] || exit 1
    printf 'services:\\n  app:\\n    image: stub\\n' ;;
  checkout)
    [ -z "\${FAKE_CHECKOUT_FAILS:-}" ] || exit 1
    printf '%s\\n' "\${3#refs/tags/}" > "$FAKE_HEAD"
    printf 'echo MUTATED\\nexit 99\\n' > "$FAKE_ROOT/deploy/deploy.sh"
    ;;
  *) exit 1 ;;
esac
`,
  docker: `#!/usr/bin/env bash
echo "docker $*" >> "$FAKE_LOG"
if [ "$1 $2" = 'compose up' ]; then
  sed -n 's/^APP_IMAGE=//p' "$FAKE_ROOT/deploy/.env" > "$FAKE_RUNNING"
fi
if [ "$1 $2" = 'compose ps' ]; then
  [ -n "\${FAKE_APP_NOT_RUNNING:-}" ] || echo app-container
  exit 0
fi
case " $* " in
  *' up '*'--pull never'*)
    [ -z "\${FAKE_UP_FAILS:-}" ] || exit 1
    ;;
esac
if [ "$1 $2" = 'compose exec' ] && [ -n "\${FAKE_SNAPSHOT_FAILS:-}" ]; then exit 1; fi
if [ "$1 $2" = 'compose run' ] && [ -n "\${FAKE_SNAPSHOT_FAILS:-}" ]; then exit 1; fi
case " $* " in
  *' config '*)
    echo "APP_IMAGE=$APP_IMAGE" >> "$FAKE_LOG"
    cat > /dev/null
    [ -z "\${FAKE_CONFIG_FAILS:-}" ] || exit 1
    ;;
  *' pull --policy missing caddy litestream '*)
    echo "APP_IMAGE=$APP_IMAGE" >> "$FAKE_LOG"
    cat > /dev/null
    ;;
  *' pull app '*)
    echo "APP_IMAGE=$APP_IMAGE" >> "$FAKE_LOG"
    cat > /dev/null
    pulls="$(grep -c '^docker .* pull app$' "$FAKE_LOG")"
    [ "$pulls" -gt "\${FAKE_PULL_FAILS:-0}" ] || exit 1
    ;;
esac
exit 0
`,
  curl: `#!/usr/bin/env bash
echo "curl $*" >> "$FAKE_LOG"
running="$(cat "$FAKE_RUNNING")"
for bad in \${FAKE_UNHEALTHY:-}; do
  [ "$running" = "$bad" ] && exit 22
done
exit 0
`,
  flock: `#!/usr/bin/env bash
[ -z "\${FAKE_LOCKED:-}" ]
`,
  sleep: `#!/usr/bin/env bash
echo "sleep $*" >> "$FAKE_LOG"
exit 0
`,
  timeout: `#!/usr/bin/env bash
echo "timeout $*" >> "$FAKE_LOG"
if [ "$1" = -k ]; then shift 2; fi
shift
exec "$@"
`,
  awk: `#!/usr/bin/env bash
[ -z "\${FAKE_AWK_FAILS:-}" ] || exit 1
exec /usr/bin/awk "$@"
`,
};

const temporaryDirectories = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function setUp() {
  const base = mkdtempSync(path.join(tmpdir(), 'deploy-test-'));
  temporaryDirectories.push(base);
  const root = path.join(base, 'opt');
  const bin = path.join(base, 'bin');
  const temp = path.join(base, 'tmp');
  for (const directory of [path.join(root, 'deploy'), bin, temp]) {
    mkdirSync(directory, { recursive: true });
  }
  copyFileSync(script, path.join(root, 'deploy/deploy.sh'));
  writeFileSync(
    path.join(root, 'deploy/.env'),
    [
      `APP_IMAGE=${previousImage}`,
      'DOMAIN=planner.example.test',
      'BETTER_AUTH_URL=https://${DOMAIN}',
      "ADMIN_PASSWORD_HASH='$2a$14$hash'",
      '',
    ].join('\n'),
  );
  for (const [name, body] of Object.entries(fakes)) {
    writeFileSync(path.join(bin, name), body);
    chmodSync(path.join(bin, name), 0o755);
  }
  const files = {
    log: path.join(base, 'calls.log'),
    head: path.join(base, 'head'),
    running: path.join(base, 'running'),
  };
  writeFileSync(files.log, '');
  writeFileSync(files.head, 'previous-commit\n');
  writeFileSync(files.running, `${previousImage}\n`);

  const run = (tag, env = {}) => {
    const result = spawnSync('bash', [path.join(root, 'deploy/deploy.sh')], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        TMPDIR: temp,
        FAKE_LOG: files.log,
        FAKE_HEAD: files.head,
        FAKE_RUNNING: files.running,
        FAKE_ROOT: root,
        ...(tag === undefined ? {} : { SSH_ORIGINAL_COMMAND: tag }),
        ...env,
      },
    });
    return {
      status: result.status,
      output: result.stdout + result.stderr,
      calls: readFileSync(files.log, 'utf8'),
      head: readFileSync(files.head, 'utf8').trim(),
      running: readFileSync(files.running, 'utf8').trim(),
      env: readFileSync(path.join(root, 'deploy/.env'), 'utf8'),
      temp: readdirSync(temp),
    };
  };
  const readEnv = () => readFileSync(path.join(root, 'deploy/.env'), 'utf8');
  const deployFiles = () => readdirSync(path.join(root, 'deploy'), { encoding: 'utf8' });
  return { run, readEnv, deployFiles };
}

describe('deploy.sh', () => {
  it('refuses a value that is not a release tag', () => {
    const { run } = setUp();
    for (const tag of [undefined, '', 'main', 'v1.2', 'v1.2.3; rm -rf /', 'v1.2.3 ', '1.2.3']) {
      const result = run(tag);
      expect(result.status).toBe(1);
      expect(result.output).toContain('refused: expected a release tag');
      expect(result.calls).toBe('');
    }
  });

  it('refuses while another deploy holds the lock', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_LOCKED: '1' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('another deploy is running');
    expect(result.calls).toBe('');
  });

  it('refuses a tag without the deploy script and changes nothing', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_TAG_WITHOUT_SCRIPT: '1' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('has no deploy/deploy.sh');
    expect(result.calls).not.toContain('checkout');
    expect(result.calls).not.toContain('docker');
  });

  it('refuses a tag without the compose file and changes nothing', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_TAG_WITHOUT_COMPOSE: '1' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('has no deploy/compose.yml');
    expect(result.calls).not.toContain('checkout');
    expect(result.calls).not.toContain('docker');
  });

  it('deploys the files and the image of the tag', () => {
    const { run } = setUp();
    const result = run('v0.2.0');
    expect(result.status).toBe(0);
    expect(result.head).toBe('v0.2.0');
    expect(result.running).toBe(newImage);
    expect(result.env).toContain(`APP_IMAGE=${newImage}\n`);
    expect(result.env).not.toContain(previousImage);
    expect(result.env).toContain("ADMIN_PASSWORD_HASH='$2a$14$hash'\n");
    const fragments = [
      /git -C \S+ fetch --tags origin\n/,
      /git -C \S+ cat-file -e \S+:deploy\/compose\.yml\n/,
      /docker compose --project-directory \S+ -f - config -q\n/,
      /docker compose --project-directory \S+ -f - pull --policy missing caddy litestream\n/,
      /docker compose --project-directory \S+ -f - pull app\n/,
      /docker compose ps -q --status running app\n/,
      /docker compose exec -T app node -e [\s\S]*\/data\/backups\/pre-v0\.2\.0-\d{8}T\d{6}Z\.db 3\n/,
      /git -C \S+ checkout --detach refs\/tags\/v0\.2\.0\n/,
      /docker compose up -d --force-recreate --wait --pull never\n/,
      /curl -fsS --max-time 5 -o \/dev\/null https:\/\/planner\.example\.test\/api\/health\n/,
      /docker image prune -af\n/,
    ];
    let position = 0;
    for (const fragment of fragments) {
      const found = result.calls.slice(position).match(fragment);
      expect(found, String(fragment)).not.toBeNull();
      position += found.index + found[0].length;
    }
    expect(result.calls.match(new RegExp(`^APP_IMAGE=${newImage}$`, 'gm'))).toHaveLength(3);
    expect(result.calls).toMatch(/show refs\/tags\/v0\.2\.0:deploy\/compose\.yml\n/);
    expect(result.calls).toContain('timeout -k 30 300 docker compose --project-directory');
    expect(result.calls).toContain('timeout -k 30 300 docker compose exec -T app');
    expect(result.calls).not.toContain('compose run');
    expect(result.output).toContain('deployed v0.2.0 at v0.2.0');
  });

  it('runs from a copy, so the checkout cannot change the running script', () => {
    const { run } = setUp();
    const result = run('v0.2.0');
    expect(result.status).toBe(0);
    expect(result.output).not.toContain('MUTATED');
    expect(result.output).toContain('deployed v0.2.0');
    expect(result.running).toBe(newImage);
    expect(result.temp).toEqual([]);
  });

  it('rolls back to the previous release when the new one is unhealthy', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_UNHEALTHY: newImage });
    expect(result.status).toBe(1);
    expect(result.head).toBe('previous-commit');
    expect(result.running).toBe(previousImage);
    expect(result.env).toContain(`APP_IMAGE=${previousImage}\n`);
    expect(result.calls.match(/^curl /gm)).toHaveLength(13);
    expect(result.calls).not.toContain('image prune');
    expect(result.output).toContain(`rolled back to previous-commit (${previousImage})`);
    expect(result.temp).toEqual([]);
  });

  it('retries the pull and deploys when a later attempt succeeds', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_PULL_FAILS: '2' });
    expect(result.status).toBe(0);
    expect(result.calls.match(/^docker .* pull app$/gm)).toHaveLength(3);
    expect(result.calls.match(/^sleep 30$/gm)).toHaveLength(2);
    expect(result.head).toBe('v0.2.0');
  });

  it('stops before any change when every pull attempt fails', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_PULL_FAILS: '3' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('stopped before any change (pull failed)');
    expect(result.calls.match(/^docker .* pull app$/gm)).toHaveLength(3);
    expect(result.calls).not.toContain('compose exec');
    expect(result.head).toBe('previous-commit');
    expect(result.env).toContain(`APP_IMAGE=${previousImage}\n`);
    expect(result.calls).not.toContain('checkout');
    expect(result.calls).not.toContain('compose up');
    expect(result.calls).not.toContain('image prune');
    expect(result.temp).toEqual([]);
  });

  it("stops before any change when the tag's compose file is invalid", () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_CONFIG_FAILS: '1' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('stopped before any change (config failed)');
    expect(result.calls).not.toMatch(/^docker .* pull /m);
    expect(result.calls).not.toContain('timeout');
    expect(result.calls).not.toContain('compose exec');
    expect(result.head).toBe('previous-commit');
    expect(result.env).toContain(`APP_IMAGE=${previousImage}\n`);
    expect(result.calls).not.toContain('checkout');
    expect(result.calls).not.toContain('compose up');
    expect(result.calls).not.toContain('image prune');
    expect(result.temp).toEqual([]);
  });

  it('snapshots through a one-off container when the app is not running', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_APP_NOT_RUNNING: '1' });
    expect(result.status).toBe(0);
    expect(result.calls).toContain(
      'timeout -k 30 300 docker compose run --rm --no-deps -T --entrypoint node app',
    );
    expect(result.calls).not.toContain('compose exec');
    expect(result.output).toContain('deployed v0.2.0');
  });

  it('stops before any change when git show fails inside the config step', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_SHOW_FAILS: '1' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('stopped before any change (config failed)');
    expect(result.head).toBe('previous-commit');
    expect(result.env).toContain(`APP_IMAGE=${previousImage}\n`);
    expect(result.calls).not.toContain('compose up');
  });

  it('stops before any change when the checkout fails', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_CHECKOUT_FAILS: '1' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('stopped before any change (checkout failed)');
    expect(result.head).toBe('previous-commit');
    expect(result.env).toContain(`APP_IMAGE=${previousImage}\n`);
    expect(result.calls).not.toContain('compose up');
    expect(result.calls).not.toContain('image prune');
    expect(result.temp).toEqual([]);
  });

  it('rolls back when the recreate with the new image fails', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_UP_FAILS: '1' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('rolled back to previous-commit');
    expect(result.head).toBe('previous-commit');
    expect(result.env).toContain(`APP_IMAGE=${previousImage}\n`);
    expect(result.calls).not.toContain('image prune');
  });

  it('leaves .env byte-identical when it cannot be rewritten', () => {
    const { run, readEnv, deployFiles } = setUp();
    const before = readEnv();
    const result = run('v0.2.0', { FAKE_AWK_FAILS: '1' });
    expect(result.status).toBe(2);
    expect(result.env).toBe(before);
    expect(result.calls).not.toContain('compose up');
    expect(result.calls).not.toContain('image prune');
    expect(result.temp).toEqual([]);
    expect(deployFiles().filter((name) => name.startsWith('.env.'))).toEqual([]);
  });

  it('stops before any change when the snapshot fails', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_SNAPSHOT_FAILS: '1' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('stopped before any change (snapshot failed)');
    expect(result.calls).toContain('compose exec -T app');
    expect(result.calls).not.toContain('compose run');
    expect(result.head).toBe('previous-commit');
    expect(result.env).toContain(`APP_IMAGE=${previousImage}\n`);
    expect(result.calls).not.toContain('checkout');
    expect(result.calls).not.toContain('compose up');
    expect(result.calls).not.toContain('image prune');
    expect(result.temp).toEqual([]);
  });

  it('prints the restore steps and leaves the database alone when the rollback is unhealthy too', () => {
    const { run } = setUp();
    const result = run('v0.2.0', { FAKE_UNHEALTHY: `${newImage} ${previousImage}` });
    expect(result.status).toBe(2);
    expect(result.output).toMatch(
      /\/data\/backups\/pre-v0\.2\.0-\d{8}T\d{6}Z\.db in the data volume/,
    );
    expect(result.output).toMatch(
      /--entrypoint cat app \/data\/backups\/pre-v0\.2\.0-\d{8}T\d{6}Z\.db > \S+\/pre-v0\.2\.0-\d{8}T\d{6}Z\.db/,
    );
    expect(result.output).toMatch(/-timestamp \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/);
    expect(result.output).toContain('no restore was attempted');
    expect(result.calls).not.toMatch(/volume rm|restore/);
  });
});
