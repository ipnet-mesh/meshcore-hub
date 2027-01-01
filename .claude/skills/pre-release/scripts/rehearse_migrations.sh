#!/usr/bin/env bash
# Rehearse the database upgrade from the last release to this checkout.
#
#   rehearse_migrations.sh <last-release-tag>
#
# Upgrades an empty scratch schema to the release's revision, then to head, back
# down and up again, and compares the result with the models. Only touches the
# throwaway test database (see docker-compose.test-db.yml), never the dev one.
set -euo pipefail

[ $# -eq 1 ] || { echo "usage: $0 <last-release-tag>" >&2; exit 2; }
tag=$1
cd "$(git rev-parse --show-toplevel)"
git rev-parse -q --verify "refs/tags/$tag" >/dev/null || { echo "no such tag: $tag" >&2; exit 2; }

container=meshcore-hub-test-postgres
schema=release_rehearsal
export DATABASE_URL=postgresql+psycopg2://meshcorehub:meshcorehub-test@127.0.0.1:55432/meshcorehub_test
export DATABASE_BACKEND=postgres DATABASE_SCHEMA=$schema

work=$(mktemp -d)
started=false
sql() { docker exec "$container" psql -X -q -At -v ON_ERROR_STOP=1 -U meshcorehub -d meshcorehub_test -c "$1"; }
dump() {
  docker exec "$container" pg_dump -s -n "$schema" -U meshcorehub -d meshcorehub_test |
    grep -vE '^(--|\\(un)?restrict|$)' >"$1"
}
step() {
  local label=$1
  shift
  if ! "$@" >"$work/log" 2>&1; then
    echo "FAILED: $label" >&2
    tail -25 "$work/log" >&2
    exit 1
  fi
  echo "ok: $label"
}
cleanup() {
  if $started; then
    make test-db-down >/dev/null 2>&1 || echo "could not stop the test database" >&2
  else
    sql "drop schema if exists $schema cascade" >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

heads() {
  python - "$1" <<'PY'
import sys
from alembic.script import ScriptDirectory

print(" ".join(ScriptDirectory(sys.argv[1]).get_heads()))
PY
}
git archive "$tag" alembic | tar -x -C "$work"
old=$(heads "$work/alembic")
new=$(heads alembic)
[ "$(wc -w <<<"$new")" -eq 1 ] || { echo "FAILED: several heads: $new" >&2; exit 1; }
if changed=$(git diff --name-only --diff-filter=MDR "$tag" -- alembic/versions) && [ -n "$changed" ]; then
  echo "FAILED: migrations already released in $tag were changed:" "$changed" >&2
  exit 1
fi
if [ "$old" = "$new" ]; then
  echo "No migrations since $tag (head $new)."
  exit 0
fi
echo "$tag is at $old, this checkout at $new. New migrations:"
git diff --name-only --diff-filter=A "$tag" -- alembic/versions | sed 's/^/  /'

if [ -z "$(docker ps -q -f "name=^$container$")" ]; then
  started=true
  step "start the test database" make test-db-up
fi
sql "drop schema if exists $schema cascade" 2>/dev/null
step "create the $tag schema" alembic upgrade "$old"
dump "$work/before"
step "upgrade to $new" alembic upgrade head
step "compare with the models" python - <<'PY'
import os
import sys

from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine

from meshcore_hub.common.models import Base

engine = create_engine(
    os.environ["DATABASE_URL"],
    connect_args={"options": f"-csearch_path={os.environ['DATABASE_SCHEMA']}"},
)
with engine.connect() as connection:
    context = MigrationContext.configure(connection, opts={"compare_type": True})
    diffs = compare_metadata(context, Base.metadata)
# "remove_*" is something extra in the database, which the app can live with.
# Anything else is something the models expect and the migrations never made.
missing = [d for d in diffs if isinstance(d, list) or not d[0].startswith("remove_")]
print(*missing, sep="\n")
sys.exit(bool(missing))
PY
step "downgrade to $old" alembic downgrade "$old"
dump "$work/after"
if ! diff -u "$work/before" "$work/after"; then
  echo "FAILED: downgrading does not restore the $tag schema" >&2
  exit 1
fi
echo "ok: downgrade restores the $tag schema"
step "upgrade again" alembic upgrade head
echo "PASSED. To go back to $tag: meshcore-hub db downgrade --revision $old"
