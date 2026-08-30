#!/bin/sh
# Nightly pg_dump with retention, run as a long-lived compose service.
#
# There was no backup of any kind. postgres-data was a single local volume:
# no dump, no PITR, no off-host copy, no restore runbook. It holds
# star_transactions and creator_earnings, and the latter is genuinely
# unreconstructible — revenue is attributed per message with no audit row to
# replay from.
#
# Restore:
#   gunzip -c backups/agent_launchpad-YYYYmmdd-HHMMSS.sql.gz \
#     | docker compose -f docker-compose.prod.yml exec -T postgres \
#         psql -U postgres -d agent_launchpad
#
# This writes to a local bind mount, which survives a container rebuild but NOT
# the loss of the host. Ship ./backups off-box.
set -eu

RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
INTERVAL_SECONDS="${BACKUP_INTERVAL_SECONDS:-86400}"
DB="${POSTGRES_DB:-agent_launchpad}"
HOST="${POSTGRES_HOST:-postgres}"
USER="${POSTGRES_USER:-postgres}"

mkdir -p /backups

while true; do
  STAMP="$(date -u +%Y%m%d-%H%M%S)"
  TARGET="/backups/${DB}-${STAMP}.sql.gz"

  echo "[backup] dumping ${DB} -> ${TARGET}"
  if pg_dump -h "$HOST" -U "$USER" -d "$DB" | gzip > "${TARGET}.partial"; then
    # Rename only on success, so a truncated dump is never mistaken for a good one.
    mv "${TARGET}.partial" "$TARGET"
    echo "[backup] ok ($(du -h "$TARGET" | cut -f1))"
  else
    echo "[backup] FAILED" >&2
    rm -f "${TARGET}.partial"
  fi

  echo "[backup] pruning dumps older than ${RETENTION_DAYS} days"
  find /backups -name "${DB}-*.sql.gz" -mtime "+${RETENTION_DAYS}" -delete || true

  sleep "$INTERVAL_SECONDS"
done
