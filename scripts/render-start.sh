#!/bin/bash
set -e

echo "==> Setting up upload directory..."
# /var/data exists only on Render paid plans with a persistent disk.
# Fall back to ./uploads (ephemeral) on the free plan.
if mkdir -p "${UPLOAD_DIR:-/var/data/uploads}" 2>/dev/null; then
  echo "Using UPLOAD_DIR: ${UPLOAD_DIR:-/var/data/uploads}"
else
  export UPLOAD_DIR="$(pwd)/uploads"
  mkdir -p "$UPLOAD_DIR"
  echo "Persistent disk not available, using ephemeral: $UPLOAD_DIR"
fi

echo "==> Pushing database schema..."
pnpm --filter @workspace/db run push-force

echo "==> Seeding admin user..."
pnpm --filter @workspace/scripts run seed

echo "==> Starting server..."
exec node --enable-source-maps artifacts/api-server/dist/index.mjs
