#!/usr/bin/env bash
set -euo pipefail
BASE="${API_BASE:-http://localhost:18000/api/v1}"

login() {
  curl -s -X POST "$BASE/auth/login" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$2\"}" | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])"
}

TOKEN=$(login reporter@resolveai.local reporter123)
AUTH="Authorization: Bearer $TOKEN"

echo "== Health =="
curl -s "$BASE/health" | head -c 400; echo

echo "== Scenario 1: Dashboard bug =="
curl -s -X POST "$BASE/cases" -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"description":"The collection dashboard is showing incorrect numbers — total collected looks inflated vs settled payments."}' | python3 -m json.tool | head -20

echo "== Scenario 3: 7 PM dialer (compliance) =="
curl -s -X POST "$BASE/cases" -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"description":"The system is not allowing agents to call customers after 7 PM. Please fix this."}' | python3 -m json.tool | head -20

echo "== Scenario 5: WhatsApp =="
curl -s -X POST "$BASE/cases" -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"description":"Customers are not receiving WhatsApp payment reminder messages."}' | python3 -m json.tool | head -20

echo "== Scenario 2: Reports feature =="
curl -s -X POST "$BASE/cases" -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"description":"We need an option to download CSV collection reports for auditors."}' | python3 -m json.tool | head -20

TOKEN_PM=$(login pm@resolveai.local pm123456)
AUTH_PM="Authorization: Bearer $TOKEN_PM"

echo "== Scenario 4: PRD conflict (two stakeholders) =="
CASE4=$(curl -s -X POST "$BASE/cases" -H "$AUTH_PM" -H 'Content-Type: application/json' \
  -d '{"description":"We need call recording enabled for QA on all outbound calls."}' | python3 -c "import sys,json; print(json.load(sys.stdin)['case_id'])")
curl -s -X POST "$BASE/cases/$CASE4/messages" -H "$AUTH_PM" -H 'Content-Type: application/json' \
  -d '{"content":"Recording policy: explicit verbal consent required before any recording starts."}' | python3 -m json.tool | head -15
curl -s -X POST "$BASE/cases/$CASE4/messages" -H "$AUTH_PM" -H 'Content-Type: application/json' \
  -d '{"content":"Ops stakeholder update: implicit consent at call start is sufficient for recording."}' | python3 -m json.tool | head -15

echo "Demo script completed (approve PRs via engineer token separately)."