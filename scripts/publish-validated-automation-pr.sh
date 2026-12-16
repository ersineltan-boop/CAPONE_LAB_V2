#!/usr/bin/env bash
set -euo pipefail

: "${GH_TOKEN:?GH_TOKEN is required}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
: "${AUTOMATION_BRANCH:?AUTOMATION_BRANCH is required}"
: "${AUTOMATION_COMMIT_MESSAGE:?AUTOMATION_COMMIT_MESSAGE is required}"
: "${AUTOMATION_PR_TITLE:?AUTOMATION_PR_TITLE is required}"
: "${AUTOMATION_PR_BODY:?AUTOMATION_PR_BODY is required}"

base_sha="$(git rev-parse HEAD)"
dispatch_ci="${AUTOMATION_DISPATCH_CI:-false}"
if [[ "$dispatch_ci" == "true" ]] && [[
  "$AUTOMATION_BRANCH" != "automation/complete-refresh" ||
  "${GITHUB_WORKFLOW_REF:-}" != "$GITHUB_REPOSITORY/.github/workflows/capone-refresh-cycle.yml@refs/heads/main" ||
  "${GITHUB_REF:-}" != "refs/heads/main"
]]; then
  echo "Only the consolidated workflow on main can dispatch publication CI." >&2
  exit 1
fi
if [[ "$dispatch_ci" == "true" ]]; then
  if [[ ! "${GITHUB_RUN_ID:-}" =~ ^[1-9][0-9]*$ || ! "${GITHUB_RUN_ATTEMPT:-}" =~ ^[1-9][0-9]*$ ]]; then
    echo "Invalid consolidated refresh run ID or attempt." >&2
    exit 1
  fi
  # Each workflow attempt owns its ref. Leave prior unmerged deliveries available for review.
  AUTOMATION_BRANCH="automation/complete-refresh-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
fi

require_unchanged_main() {
  git fetch origin main:refs/remotes/origin/main
  local current_main
  current_main="$(git rev-parse refs/remotes/origin/main)"
  if [[ "$current_main" != "$base_sha" ]]; then
    echo "Main moved during this automation run (${base_sha} -> ${current_main}); refusing stale merge." >&2
    return 1
  fi
}

# Only a forward move confined to known presentation files can reuse a collection.
# Read both sides of renames as separate paths. No deletions, symlinks or mode changes.
require_ui_only_advance() {
  local next="$1" entry path
  if ! git merge-base --is-ancestor "$base_sha" "$next"; then
    echo "Main is not a descendant of the collection base. Refusing replay." >&2
    return 1
  fi
  git diff --no-renames --raw -z "$base_sha" "$next" -- |
    while IFS= read -r -d '' entry && IFS= read -r -d '' path; do
      case "$path" in
        src/App.tsx|src/index.css|src/components/Header.tsx|public/icons/brand-flags.svg|\
        src/components/brands/BrandCountry.tsx|src/components/brands/BrandPreview.tsx|\
        src/components/brands/BrandsIndex.tsx|src/components/marketplaces/MarketplacesIndex.tsx|\
        src/brands/countryGrouping.ts|src/catalog/brandIndexFromSummary.ts|src/catalog/CatalogFreshnessLine.tsx|\
        src/navigation/primaryNav.ts|src/navigation/appNavigation.ts|\
        src/presentation/marketplaceDirectory.ts|src/presentation/marketplaceCoverage.ts|\
        src/presentation/turkishDates.ts|src/presentation/turkishLabels.ts|\
        src/trendResearch/TrendResearch.tsx|src/trendResearch/trends.ts|src/trendResearch/deepDive.ts) ;;
        *) printf 'Main changed outside the UI allowlist: %q. Refusing replay.\n' "$path" >&2; return 1 ;;
      esac
      if [[ ! "$entry" =~ ^:(100644|000000)[[:space:]]100644[[:space:]].*[[:space:]][AM]$ ]] ||
          ! git diff --quiet --cached "$base_sha" -- "$path"; then
        printf 'Unsafe UI mode, deletion or delivery overlap: %q. Refusing replay.\n' "$path" >&2
        return 1
      fi
    done
  # Even a presentation module can start touching persistent state or delivery inputs.
  local protected='localStorage|sessionStorage|indexedDB|[Ss]upabase|document[.]cookie|/(registry|storage|auth|collector|refresh|scripts|data)/'
  if ! git diff --quiet --no-renames -G "$protected" "$base_sha" "$next" --; then
    echo "UI change touches persistence or delivery inputs. Refusing replay." >&2
    return 1
  fi
  # The staging policy permits generated data and the generated brand registry only.
  git diff --quiet --cached "$base_sha" -- . ':(exclude)data/**' ':(exclude)src/registry/data/brands.ts' || {
    echo "Unexpected generated code. Refusing replay." >&2
    return 1
  }
}

# Hash the raw paths, modes and full before/after object IDs, not a formatted patch.
delivery_digest() {
  git diff --raw --no-abbrev --no-renames -z "$@" -- | sha256sum
}

validate_replayed_delivery() (
  local check_dir
  check_dir="$(mktemp -d)"
  git worktree add --quiet --detach "$check_dir" "$1"
  trap 'git worktree remove --force "$check_dir"' EXIT
  # Dependency files cannot change above. Test only committed files, never hydrated
  # working catalogs, collector leftovers or uncommitted changes in the main checkout.
  ln -s "$PWD/node_modules" "$check_dir/node_modules"
  unset GH_TOKEN GITHUB_TOKEN GITHUB_OUTPUT GITHUB_ENV GITHUB_PATH
  (
    cd "$check_dir"
    npm test
    NODE_OPTIONS=--max-old-space-size=4096 npm run build
  )
)

wait_for_vercel() {
  local sha="$1"
  local target="$2"
  local state="missing"
  local target_url=""
  local payload=""
  for _attempt in $(seq 1 120); do
    payload="$(gh api "repos/${GITHUB_REPOSITORY}/commits/${sha}/status")"
    state="$(jq -r '[.statuses[] | select(.context == "Vercel")][0].state // "missing"' <<< "$payload")"
    target_url="$(jq -r '[.statuses[] | select(.context == "Vercel")][0].target_url // ""' <<< "$payload")"
    case "$state" in
      success)
        echo "Vercel ${target} is ready: ${target_url:-status target unavailable}"
        VERCEL_URL="$target_url"
        return 0
        ;;
      error|failure)
        echo "Vercel ${target} failed for ${sha}: ${target_url:-no target URL}" >&2
        return 1
        ;;
    esac
    sleep 15
  done
  echo "Timed out waiting for Vercel ${target} for ${sha} (last state: ${state})." >&2
  return 1
}

if git ls-remote --exit-code --heads origin "refs/heads/${AUTOMATION_BRANCH}" >/dev/null 2>&1; then
  if [[ "$dispatch_ci" == "true" ]]; then
    echo "Consolidated delivery branch already exists. Refusing to overwrite it." >&2
    exit 1
  fi
  git fetch origin "refs/heads/${AUTOMATION_BRANCH}:refs/remotes/origin/${AUTOMATION_BRANCH}"
elif [[ "$?" != 2 && "$dispatch_ci" == "true" ]]; then
  echo "Could not verify availability of the consolidated delivery branch." >&2
  exit 1
fi

# One pre-publication replay at most. Later races still stop publication.
replay_digest=""
if [[ "$dispatch_ci" == "true" ]]; then
  git fetch origin main:refs/remotes/origin/main
  current_main="$(git rev-parse refs/remotes/origin/main)"
  if [[ "$current_main" != "$base_sha" ]]; then
    require_ui_only_advance "$current_main"
    replay_digest="$(delivery_digest --cached "$base_sha")"
    echo "Replaying the staged collection across UI changes ($base_sha -> $current_main)."
    base_sha="$current_main"
  fi
fi
git switch -C "$AUTOMATION_BRANCH" "$base_sha"
git commit -m "$AUTOMATION_COMMIT_MESSAGE"
head_sha="$(git rev-parse HEAD)"
if [[ "$dispatch_ci" == "true" ]] && ! git diff --quiet "$base_sha" "$head_sha" -- .github/workflows/capone-ci.yml; then
  echo "Refusing to dispatch a CI workflow modified by the generated delivery." >&2
  exit 1
fi
if [[ -n "$replay_digest" ]]; then
  if [[ "$(git rev-parse HEAD^)" != "$base_sha" || "$(delivery_digest "$base_sha" "$head_sha")" != "$replay_digest" ]]; then
    echo "Replayed delivery differs from the staged collection. Refusing publication." >&2
    exit 1
  fi
  validate_replayed_delivery "$head_sha"
  require_unchanged_main
fi
if [[ "$dispatch_ci" == "true" ]]; then
  git push --set-upstream origin "$AUTOMATION_BRANCH"
else
  git push --force-with-lease --set-upstream origin "$AUTOMATION_BRANCH"
fi

# The Vercel Git integration attaches this status to a branch preview. A
# generated delivery is never merged until its exact commit is READY.
VERCEL_URL=""
wait_for_vercel "$head_sha" "preview"
preview_status_url="$VERCEL_URL"

# Even with the shared workflow queue, a human merge can move main while a
# long collector is running. Never rebase generated data without rerunning its
# gates against the new base.
require_unchanged_main

pr_url="$(gh pr list \
  --head "$AUTOMATION_BRANCH" \
  --base main \
  --state open \
  --json url \
  --jq '.[0].url // ""')"
if [[ -z "$pr_url" ]]; then
  pr_url="$(gh pr create \
    --base main \
    --head "$AUTOMATION_BRANCH" \
    --title "$AUTOMATION_PR_TITLE" \
    --body "$AUTOMATION_PR_BODY")"
else
  pr_number="${pr_url##*/}"
  gh api "repos/${GITHUB_REPOSITORY}/pulls/${pr_number}" \
    --method PATCH \
    -f title="$AUTOMATION_PR_TITLE" \
    -f body="$AUTOMATION_PR_BODY" >/dev/null
fi

pr_number="${pr_url##*/}"
ci_args=("$head_sha")
if [[ "$dispatch_ci" == "true" ]]; then
  require_unchanged_main
  pr="$(gh api "repos/${GITHUB_REPOSITORY}/pulls/${pr_number}")"
  if ! jq -e --arg sha "$head_sha" --arg base "$base_sha" --arg branch "$AUTOMATION_BRANCH" --arg repo "$GITHUB_REPOSITORY" '
    .state == "open" and .head.sha == $sha and .head.ref == $branch and .head.repo.full_name == $repo and
    .base.sha == $base and .base.ref == "main" and .base.repo.full_name == $repo
  ' <<< "$pr" >/dev/null; then
    echo "Pull request does not match the consolidated delivery; publication stopped." >&2
    exit 1
  fi
  # GITHUB_TOKEN-created pull requests can require a human to start their CI.
  # Request the same test/build workflow explicitly and validate that run alone.
  dispatch_payload="$(gh api --method POST -H 'X-GitHub-Api-Version: 2026-03-10' \
    "repos/${GITHUB_REPOSITORY}/actions/workflows/capone-ci.yml/dispatches" -f "ref=$AUTOMATION_BRANCH")"
  dispatch_run_id="$(jq -er '.workflow_run_id | select(type == "number" and . > 0 and . == floor)' <<< "$dispatch_payload")"
  ci_args+=("$dispatch_run_id" "$AUTOMATION_BRANCH")
fi
bash "$(dirname "${BASH_SOURCE[0]}")/wait-for-pr-ci.sh" "${ci_args[@]}"
require_unchanged_main
merged="false"
for _attempt in $(seq 1 12); do
  # Recheck on retries: approvals/check reruns can change while merging waits.
  bash "$(dirname "${BASH_SOURCE[0]}")/wait-for-pr-ci.sh" "${ci_args[@]}"
  require_unchanged_main
  if gh pr merge "$pr_url" \
    --squash \
    --delete-branch \
    --match-head-commit "$head_sha"; then
    merged="true"
    break
  fi
  sleep 10
done
if [[ "$merged" != "true" ]]; then
  echo "Validated PR could not be merged automatically: $pr_url" >&2
  exit 1
fi

merge_sha="$(gh api "repos/${GITHUB_REPOSITORY}/pulls/${pr_number}" --jq '.merge_commit_sha // ""')"
if [[ -z "$merge_sha" ]]; then
  echo "Merged PR has no merge commit SHA: $pr_url" >&2
  exit 1
fi

# Failed Vercel production builds do not replace its last-good deployment.
VERCEL_URL=""
wait_for_vercel "$merge_sha" "production"
production_status_url="$VERCEL_URL"

if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  {
    echo "branch=$AUTOMATION_BRANCH"
    echo "head_sha=$head_sha"
    echo "merge_sha=$merge_sha"
    echo "pr_url=$pr_url"
    echo "preview_status_url=$preview_status_url"
    echo "production_status_url=$production_status_url"
    echo "merged=true"
  } >> "$GITHUB_OUTPUT"
fi
