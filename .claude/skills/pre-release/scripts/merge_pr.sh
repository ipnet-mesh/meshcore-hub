#!/usr/bin/env bash
# Merge one already-reviewed and approved PR, if every check passes.
#
#   merge_pr.sh <pr-number> <reviewed-head-sha>
#
# Stops if the PR changed since review. Updates the branch from main when it is
# behind (the branch rules require it), waits for CI, then merges that exact
# commit. Takes about five minutes, so run it in the background, one PR at a
# time: each merge puts the next PR behind again.
set -euo pipefail

[ $# -eq 2 ] || { echo "usage: $0 <pr-number> <reviewed-head-sha>" >&2; exit 2; }
pr=$1
reviewed=$2
# Not required by the branch rules, but a release should not go without them.
expected=("Lint" "Test" "Build Package" "Frontend" "E2E (Playwright)")

stop() { echo "PR #$pr NOT merged: $*" >&2; exit 1; }
# gh prints usage hints on stderr; an unreadable PR gives "" and stops below.
field() { gh pr view "$pr" --json "$1" -q ".$1" 2>/dev/null || true; }

[ "$(field state)" = OPEN ] || stop "it is not open"
[ "$(field baseRefName)" = main ] || stop "it does not target main"
head=$(field headRefOid)
[ "$head" = "$reviewed" ] || stop "its head is $head, not the reviewed $reviewed"

behind=$(gh api "repos/{owner}/{repo}/compare/main...$head" -q .behind_by)
if [ "$behind" -gt 0 ]; then
  gh pr update-branch "$pr" >/dev/null || stop "could not update the branch"
  for _ in $(seq 20); do
    head=$(field headRefOid)
    [ "$head" = "$reviewed" ] || break
    sleep 2
  done
  # The new head must be the reviewed commit merged with main, nothing else.
  [ "$(gh api "repos/{owner}/{repo}/commits/$head" -q '.parents[0].sha')" = "$reviewed" ] ||
    stop "unexpected new head $head"
  sleep 20 # give GitHub time to register the new checks
fi

echo "PR #$pr: waiting for checks on $head"
timeout 1200 gh pr checks "$pr" --watch --interval 15 >/dev/null 2>&1 || {
  gh pr checks "$pr" 2>/dev/null | cut -f1,2 || true
  stop "checks failed or timed out"
}
results=$(gh pr checks "$pr" 2>/dev/null | cut -f1,2)
for name in "${expected[@]}"; do
  grep -qxF "$name"$'\t'"pass" <<<"$results" || stop "'$name' has not passed"
done

gh pr merge "$pr" --merge --match-head-commit "$head" || stop "GitHub refused the merge"
[ "$(field state)" = MERGED ] || stop "GitHub does not report it as merged"
echo "PR #$pr merged as $(gh pr view "$pr" --json mergeCommit -q .mergeCommit.oid 2>/dev/null)"
