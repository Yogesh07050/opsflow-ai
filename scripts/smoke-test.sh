#!/usr/bin/env bash
# End-to-end smoke test against a running stack (default: the Compose stack on http://localhost:8088).
#
# Part 1 — platform: health → register owner → create organisation → switch → invite → second user
#          registers, accepts → member list → tenant isolation → audit trail.
# Part 2 — operations (uses the configured AI provider for real): upload a quotation PDF → create and
#          submit a purchase request → the workflow processes the document, enriches with AI and
#          validates against policy → the manager approves → purchase record, notifications, analytics.
#          Skipped automatically when no AI key is configured (GET /ai/status → configured=false).
#
#   ./scripts/smoke-test.sh                 # uses BASE_URL=http://localhost:8088
#   BASE_URL=http://localhost:8010 ./scripts/smoke-test.sh
#   SKIP_OPERATIONS=1 ./scripts/smoke-test.sh
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:8088}"
API="$BASE_URL/api/v1"
STAMP="$(date +%s%N | tail -c 10)"
OWNER_EMAIL="smoke-owner-$STAMP@example.com"
MEMBER_EMAIL="smoke-member-$STAMP@example.com"
PASSWORD="Sm0ke-Test-Passw0rd"
WORKFLOW_TIMEOUT="${WORKFLOW_TIMEOUT:-300}"   # seconds to wait for the AI/validation pipeline

need() { command -v "$1" >/dev/null 2>&1 || { echo "missing dependency: $1" >&2; exit 1; }; }
need curl; need python3

# json KEY — print a top-level field of the JSON document on stdin
json() { python3 -c 'import json,sys; print(json.load(sys.stdin)[sys.argv[1]])' "$1"; }
# jpath EXPR — evaluate a python expression over the parsed document `d`
jpath() { python3 -c 'import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))' "$1"; }
step() { printf '\n\033[1;34m▶ %s\033[0m\n' "$*"; }
ok()   { printf '  \033[32m✔\033[0m %s\n' "$*"; }
info() { printf '  \033[2m· %s\033[0m\n' "$*"; }
fail() { printf '  \033[31m✘ %s\033[0m\n' "$*" >&2; exit 1; }

# request METHOD PATH [TOKEN] [JSON_BODY] -> prints "<status>\n<body>"
request() {
  local method="$1" path="$2" token="${3:-}" body="${4:-}"
  local args=(-s -w $'\n%{http_code}' -X "$method" "$API$path" -H 'Accept: application/json')
  [[ -n "$token" ]] && args+=(-H "Authorization: Bearer $token")
  [[ -n "$body" ]] && args+=(-H 'Content-Type: application/json' --data "$body")
  curl "${args[@]}"
}
expect_status() { # expect_status RESPONSE EXPECTED LABEL
  local status; status="$(echo "$1" | tail -n1)"
  if [[ "$status" == "429" ]]; then
    fail "$3: rate limited (HTTP 429). Repeated runs exhaust REGISTER_RATE_LIMIT_PER_IP / AUTH_RATE_LIMIT_PER_IP — wait for the window or raise the limits in .env for development."
  fi
  [[ "$status" == "$2" ]] || fail "$3: expected HTTP $2, got $status: $(echo "$1" | head -n -1)"
  ok "$3 (HTTP $status)"
}
body_of() { echo "$1" | head -n -1; }
# wait_until SECONDS DESCRIPTION -- repeatedly evaluates the given shell expression until it prints "True"
wait_until() {
  local seconds="$1" what="$2"; shift 2
  local deadline=$(( $(date +%s) + seconds ))
  while :; do
    if [[ "$(eval "$*" 2>/dev/null || true)" == "True" ]]; then return 0; fi
    [[ $(date +%s) -lt $deadline ]] || fail "timed out after ${seconds}s waiting for $what"
    sleep 2
  done
}

step "Health"
curl -fsS "$BASE_URL/healthz" >/dev/null && ok "nginx /healthz"
curl -fsS "$BASE_URL/api/health" >/dev/null && ok "api /api/health"
READY="$(curl -s "$BASE_URL/api/health/ready")"
echo "$READY" | grep -q '"status":"ok"' || fail "readiness: $READY"
ok "api /api/health/ready → database + redis ok"

step "Owner registers"
R="$(request POST /auth/register '' "{\"email\":\"$OWNER_EMAIL\",\"password\":\"$PASSWORD\",\"full_name\":\"Smoke Owner\"}")"
expect_status "$R" 201 "register"
OWNER_TOKEN="$(body_of "$R" | json access_token)"

step "Owner creates an organisation and switches into it"
R="$(request POST /organizations "$OWNER_TOKEN" "{\"name\":\"Smoke Org $STAMP\"}")"
expect_status "$R" 201 "create organisation"
ORG_ID="$(body_of "$R" | json id)"
R="$(request POST /auth/switch-organization "$OWNER_TOKEN" "{\"organization_id\":\"$ORG_ID\"}")"
expect_status "$R" 200 "switch organisation"
OWNER_TOKEN="$(body_of "$R" | json access_token)"
ROLE="$(body_of "$R" | json role)"
[[ "$ROLE" == "OWNER" ]] || fail "expected OWNER role, got $ROLE"
ok "owner role confirmed"

step "Owner invites a manager"
R="$(request POST /organizations/members "$OWNER_TOKEN" "{\"email\":\"$MEMBER_EMAIL\",\"role\":\"MANAGER\"}")"
expect_status "$R" 201 "invite"
INVITE_TOKEN="$(body_of "$R" | json token)"
R="$(request GET "/organizations/invitations/$INVITE_TOKEN/preview")"
expect_status "$R" 200 "public invitation preview"

step "Invitee registers and accepts"
R="$(request POST /auth/register '' "{\"email\":\"$MEMBER_EMAIL\",\"password\":\"$PASSWORD\",\"full_name\":\"Smoke Manager\"}")"
expect_status "$R" 201 "register invitee"
MEMBER_TOKEN="$(body_of "$R" | json access_token)"
R="$(request POST /organizations/invitations/accept "$MEMBER_TOKEN" "{\"token\":\"$INVITE_TOKEN\"}")"
expect_status "$R" 200 "accept invitation"
R="$(request POST /auth/switch-organization "$MEMBER_TOKEN" "{\"organization_id\":\"$ORG_ID\"}")"
expect_status "$R" 200 "invitee switches into the organisation"
MEMBER_TOKEN="$(body_of "$R" | json access_token)"

step "Membership and permissions"
R="$(request GET /organizations/members "$OWNER_TOKEN")"
expect_status "$R" 200 "list members"
TOTAL="$(body_of "$R" | json total)"
[[ "$TOTAL" == "2" ]] || fail "expected 2 members, got $TOTAL"
ok "2 members listed"
R="$(request POST /organizations/members "$MEMBER_TOKEN" "{\"email\":\"x-$STAMP@example.com\",\"role\":\"EMPLOYEE\"}")"
expect_status "$R" 403 "manager cannot invite (RBAC)"

step "Tenant isolation"
R="$(request POST /auth/register '' "{\"email\":\"smoke-outsider-$STAMP@example.com\",\"password\":\"$PASSWORD\",\"full_name\":\"Outsider\"}")"
expect_status "$R" 201 "register outsider"
OUTSIDER_TOKEN="$(body_of "$R" | json access_token)"
R="$(request POST /auth/switch-organization "$OUTSIDER_TOKEN" "{\"organization_id\":\"$ORG_ID\"}")"
expect_status "$R" 403 "outsider cannot switch into a foreign organisation"

step "Audit trail"
R="$(request GET "/audit-logs?event_type=organization.invitation_accepted" "$OWNER_TOKEN")"
expect_status "$R" 200 "owner reads audit log"
COUNT="$(body_of "$R" | json total)"
[[ "$COUNT" -ge 1 ]] || fail "expected an invitation_accepted event"
ok "invitation acceptance recorded"
R="$(request GET /audit-logs "$MEMBER_TOKEN")"
expect_status "$R" 200 "manager reads audit log"

# ─────────────────────────────────────────────────────────────────────────────
# Part 2 — operations end to end (real document pipeline, real AI provider)
# ─────────────────────────────────────────────────────────────────────────────
if [[ "${SKIP_OPERATIONS:-0}" != "1" ]]; then
  step "AI provider"
  R="$(request GET /ai/status "$OWNER_TOKEN")"
  expect_status "$R" 200 "ai status"
  CONFIGURED="$(body_of "$R" | json configured)"
  info "provider: $(body_of "$R" | json provider) / $(body_of "$R" | json model) (configured=$CONFIGURED)"
  if [[ "$CONFIGURED" != "True" ]]; then
    info "no AI key configured — skipping the operations flow (set GROQ_API_KEY in .env to run it)"
  else
    step "Workflow templates and policies exist for the new organisation"
    R="$(request GET /workflows "$OWNER_TOKEN")"
    expect_status "$R" 200 "list workflow templates"
    KEYS="$(body_of "$R" | jpath 'sorted(x["key"] for x in d)')"
    [[ "$KEYS" == "['expense-standard', 'purchase-standard', 'vendor-onboarding-standard']" ]] || fail "unexpected templates: $KEYS"
    ok "three default templates"
    R="$(request GET /organizations/current/policies "$OWNER_TOKEN")"
    expect_status "$R" 200 "read policies"
    TIER_ROLES="$(body_of "$R" | jpath 'd["purchase"]["approval_tiers"][0]["roles"]')"
    [[ "$TIER_ROLES" == "['MANAGER']" ]] || fail "unexpected first tier roles: $TIER_ROLES"

    step "Employee joins and uploads a quotation"
    EMPLOYEE_EMAIL="smoke-employee-$STAMP@example.com"
    R="$(request POST /organizations/members "$OWNER_TOKEN" "{\"email\":\"$EMPLOYEE_EMAIL\",\"role\":\"EMPLOYEE\"}")"
    EMP_INVITE="$(body_of "$R" | json token)"
    R="$(request POST /auth/register '' "{\"email\":\"$EMPLOYEE_EMAIL\",\"password\":\"$PASSWORD\",\"full_name\":\"Smoke Employee\"}")"
    expect_status "$R" 201 "register employee"
    EMPLOYEE_TOKEN="$(body_of "$R" | json access_token)"
    request POST /organizations/invitations/accept "$EMPLOYEE_TOKEN" "{\"token\":\"$EMP_INVITE\"}" >/dev/null
    R="$(request POST /auth/switch-organization "$EMPLOYEE_TOKEN" "{\"organization_id\":\"$ORG_ID\"}")"
    EMPLOYEE_TOKEN="$(body_of "$R" | json access_token)"

    PDF="$(mktemp --suffix=.pdf)"
    python3 - "$PDF" <<'PY'
import sys
# A minimal, valid single-page PDF with a text layer (no libraries needed on the host).
lines = ["QUOTATION", "Vendor: Nimbus Tech Ltd", "Quote number: Q-2026-118", "Date: 2026-11-04",
         "3 x MacBook Pro 14 at 2,400.00 USD", "Subtotal 7,200.00 USD", "Total 7,200.00 USD"]
content = "BT /F1 12 Tf 72 720 Td 16 TL " + " ".join(f"({l}) Tj T*" for l in lines) + " ET"
objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    f"<< /Length {len(content)} >>\nstream\n{content}\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
]
out = bytearray(b"%PDF-1.4\n")
offsets = []
for i, obj in enumerate(objs, start=1):
    offsets.append(len(out))
    out += f"{i} 0 obj\n{obj}\nendobj\n".encode()
xref = len(out)
out += f"xref\n0 {len(objs)+1}\n0000000000 65535 f \n".encode()
for off in offsets:
    out += f"{off:010d} 00000 n \n".encode()
out += f"trailer\n<< /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
open(sys.argv[1], "wb").write(out)
PY
    R="$(curl -s -w $'\n%{http_code}' -X POST "$API/documents/upload" -H "Authorization: Bearer $EMPLOYEE_TOKEN" \
        -F "file=@$PDF;type=application/pdf;filename=quotation.pdf" -F "document_type=PURCHASE_QUOTATION")"
    rm -f "$PDF"
    expect_status "$R" 201 "upload quotation"
    DOC_ID="$(body_of "$R" | json id)"

    step "Employee submits a purchase request (7,200 USD → manager, then owner)"
    R="$(request POST /operations "$EMPLOYEE_TOKEN" "{\"request_type\":\"PURCHASE\",\"title\":\"Laptops for the new engineers\",\"description\":\"Three development machines for the hires starting next month.\",\"data\":{\"estimated_amount\":\"7200.00\",\"currency\":\"USD\",\"category\":\"Hardware\",\"business_justification\":\"Three engineers start on the 1st and need development machines on day one.\",\"vendor_name\":\"Nimbus Tech Ltd\",\"items\":[{\"description\":\"MacBook Pro 14\",\"quantity\":3,\"unit_price\":\"2400.00\"}]},\"document_ids\":[\"$DOC_ID\"],\"submit\":true}")"
    expect_status "$R" 201 "create + submit"
    REQ_ID="$(body_of "$R" | json id)"
    REQ_REF="$(body_of "$R" | json reference)"
    info "request $REQ_REF created"

    deadline=$(( $(date +%s) + WORKFLOW_TIMEOUT ))
    while :; do
      R="$(request GET "/operations/$REQ_ID" "$EMPLOYEE_TOKEN")"
      STATUS="$(body_of "$R" | json status)"
      case "$STATUS" in
        PENDING_APPROVAL|NEEDS_INFORMATION|FAILED|REJECTED|COMPLETED) break ;;
      esac
      [[ $(date +%s) -lt $deadline ]] || fail "workflow did not settle within ${WORKFLOW_TIMEOUT}s (status $STATUS)"
      sleep 3
    done
    info "status after processing: $STATUS"
    [[ "$STATUS" == "PENDING_APPROVAL" ]] || fail "expected PENDING_APPROVAL, got $STATUS: $(body_of "$R" | jpath 'd.get("failure_reason") or d.get("validation_result")')"
    ok "documents processed, AI enrichment done, policy validation passed"
    SUMMARY="$(body_of "$R" | jpath '(d["ai_summary"] or "")[:90]')"
    info "AI summary: $SUMMARY"
    ROLES="$(body_of "$R" | jpath 'd["validation_result"]["approval_roles"]')"
    [[ "$ROLES" == "['MANAGER', 'OWNER']" ]] || fail "expected the two-tier route, got $ROLES"
    QTOTAL="$(body_of "$R" | jpath 'd["validation_result"]["computed"].get("quotation_total")')"
    [[ "$QTOTAL" == "7200.00" ]] || fail "quotation total not extracted from the PDF: $QTOTAL"
    ok "quotation total 7,200.00 read from the document and matched against the request"

    step "Approvals"
    R="$(request GET "/approvals?request_id=$REQ_ID&status=PENDING" "$MEMBER_TOKEN")"
    expect_status "$R" 200 "manager inbox"
    APPROVAL_ID="$(body_of "$R" | jpath 'd["items"][0]["id"]')"
    [[ "$(body_of "$R" | jpath 'd["items"][0]["required_role"]')" == "MANAGER" ]] || fail "first tier should be MANAGER"
    R="$(request POST "/approvals/$APPROVAL_ID/approve" "$EMPLOYEE_TOKEN" '{"comment":"self"}')"
    expect_status "$R" 403 "submitter cannot approve"
    R="$(request POST "/approvals/$APPROVAL_ID/approve" "$MEMBER_TOKEN" '{"comment":"Quote matches."}')"
    expect_status "$R" 200 "manager approves tier 1"
    # The worker resumes the execution and creates the next tier asynchronously.
    wait_until 90 "the owner tier to be created" \
      "request GET '/approvals?request_id=$REQ_ID&status=PENDING' '$OWNER_TOKEN' | head -n -1 | jpath 'd[\"total\"] == 1'"
    ok "second tier created by the workflow"
    R="$(request GET "/approvals?request_id=$REQ_ID&status=PENDING" "$OWNER_TOKEN")"
    OWNER_APPROVAL="$(body_of "$R" | jpath 'd["items"][0]["id"]')"
    [[ "$(body_of "$R" | jpath 'd["items"][0]["required_role"]')" == "OWNER" ]] || fail "second tier should be OWNER"
    R="$(request POST "/approvals/$OWNER_APPROVAL/approve" "$OWNER_TOKEN" '{}')"
    expect_status "$R" 200 "owner approves tier 2"

    step "Outcome"
    wait_until 90 "the request to complete" \
      "request GET '/operations/$REQ_ID' '$EMPLOYEE_TOKEN' | head -n -1 | jpath 'd[\"status\"] == \"COMPLETED\"'"
    ok "request $REQ_REF completed"
    R="$(request GET /purchases "$OWNER_TOKEN")"
    expect_status "$R" 200 "purchase register"
    [[ "$(body_of "$R" | jpath 'd["items"][0]["reference"]')" == "PO-0001" ]] || fail "purchase record missing"
    ok "purchase record PO-0001 created once"
    R="$(request GET "/executions?request_id=$REQ_ID" "$OWNER_TOKEN")"
    [[ "$(body_of "$R" | jpath 'd["items"][0]["status"]')" == "COMPLETED" ]] || fail "execution not completed"
    ok "workflow execution completed"
    R="$(request GET /notifications "$EMPLOYEE_TOKEN")"
    [[ "$(body_of "$R" | jpath 'any(n["kind"]=="request_completed" for n in d["items"])')" == "True" ]] || fail "submitter not notified"
    ok "submitter notified"
    R="$(request GET /analytics/overview "$OWNER_TOKEN")"
    expect_status "$R" 200 "analytics overview"
    [[ "$(body_of "$R" | json completed)" == "1" ]] || fail "analytics should count one completed request"
    ok "analytics reflect the completed request"
    R="$(request GET "/operations/$REQ_ID/timeline" "$OWNER_TOKEN")"
    ENTRIES="$(body_of "$R" | jpath 'len(d["entries"])')"
    [[ "$ENTRIES" -ge 10 ]] || fail "timeline too short ($ENTRIES entries)"
    ok "timeline has $ENTRIES entries (audit, steps, approvals, document)"
  fi
fi

step "Session"
R="$(request POST /auth/logout "$OWNER_TOKEN")"
expect_status "$R" 204 "logout"

printf '\n\033[1;32mSmoke test passed against %s\033[0m\n' "$BASE_URL"
