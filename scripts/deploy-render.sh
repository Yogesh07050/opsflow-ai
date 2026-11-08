#!/usr/bin/env bash
# One command from a clean checkout to a Render deployment:
#   1. creates the GitHub repository if it does not exist (private by default) and pushes main
#   2. opens Render's "Deploy to Render" page for this repository, which provisions everything
#      from render.yaml and asks for the four secrets (GROQ_API_KEY, S3_ENDPOINT_URL,
#      S3_ACCESS_KEY, S3_SECRET_KEY)
#
#   ./scripts/deploy-render.sh                 # repo Yogesh07050/opsflow-ai, private
#   REPO=you/other-name VISIBILITY=public ./scripts/deploy-render.sh
set -euo pipefail

REPO="${REPO:-Yogesh07050/opsflow-ai}"
VISIBILITY="${VISIBILITY:-private}"
cd "$(dirname "$0")/.."

command -v gh >/dev/null || { echo "GitHub CLI (gh) is required: https://cli.github.com" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "run: gh auth login" >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "commit or stash your changes first" >&2; exit 1; }

if ! git remote get-url origin >/dev/null 2>&1; then
  if gh repo view "$REPO" >/dev/null 2>&1; then
    git remote add origin "https://github.com/$REPO.git"
  else
    gh repo create "$REPO" "--$VISIBILITY" --source . --remote origin \
      --description "OpsFlow AI — AI-assisted business operations platform"
  fi
fi
git push -u origin main
URL="https://render.com/deploy?repo=https://github.com/$REPO"
echo
echo "Pushed. Finish the deployment in the browser (one click, then paste the four secrets):"
echo "  $URL"
if command -v xdg-open >/dev/null; then xdg-open "$URL" >/dev/null 2>&1 || true
elif command -v open >/dev/null; then open "$URL" || true; fi
