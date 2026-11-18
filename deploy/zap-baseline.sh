#!/usr/bin/env bash
# OWASP ZAP baseline scan (passive, safe for staging). Needs Docker. Usage: ./deploy/zap-baseline.sh https://staging.example.com/marketplace/
# Report: ./zap-report/report.html. Run against STAGING, not production, and keep the report as evidence.
set -euo pipefail
TARGET="${1:?usage: zap-baseline.sh <url>}"; mkdir -p zap-report && chmod 777 zap-report
docker run --rm -v "$PWD/zap-report:/zap/wrk:rw" -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t "$TARGET" -r report.html -J report.json -I
echo "Report written to zap-report/report.html"
