#!/usr/bin/env bash
# Upload COA ROSA source PDFs, Parquet tables, and CSV reports to Cloudflare R2.
#
# Usage:
#   R2_BUCKET="salaries" ./scripts/upload_to_r2.sh
#
# Then configure your frontend build environment:
#   VITE_R2_BASE_URL="https://salaries-assets.bettergov.ph" pnpm run build
#
# Requires: wrangler (or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID)

set -euo pipefail

R2_BUCKET="${R2_BUCKET:-salaries}"
R2_PREFIX="${R2_PREFIX:-}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

prefix_path() {
  if [ -n "${R2_PREFIX}" ]; then
    echo "${R2_PREFIX%/}/$1"
  else
    echo "$1"
  fi
}

echo "Uploading COA ROSA assets to r2://${R2_BUCKET}/${R2_PREFIX:+${R2_PREFIX%/}/}"

echo "1/3 Uploading 17 source PDFs..."
for f in "${ROOT_DIR}"/python/inputs/CY-*.pdf; do
  base="$(basename "$f")"
  key="$(prefix_path "pdfs/${base}")"
  echo "  -> ${key}"
  npx --yes wrangler r2 object put "${R2_BUCKET}/${key}" \
    --file "$f" \
    --content-type "application/pdf" \
    --remote
done

echo "2/3 Uploading 11 Parquet tables..."
for f in "${ROOT_DIR}"/python/parquet/*.parquet; do
  base="$(basename "$f")"
  key="$(prefix_path "parquet/${base}")"
  echo "  -> ${key}"
  npx --yes wrangler r2 object put "${R2_BUCKET}/${key}" \
    --file "$f" \
    --content-type "application/vnd.apache.parquet" \
    --remote
done

echo "3/3 Uploading analytical CSV reports & audit manifests..."
for f in "${ROOT_DIR}"/python/reports/*.csv; do
  base="$(basename "$f")"
  key="$(prefix_path "reports/${base}")"
  echo "  -> ${key}"
  npx --yes wrangler r2 object put "${R2_BUCKET}/${key}" \
    --file "$f" \
    --content-type "text/csv; charset=utf-8" \
    --remote
done

echo "Done! All assets uploaded to r2://${R2_BUCKET}/${R2_PREFIX:+${R2_PREFIX%/}/}"
