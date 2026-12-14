#!/usr/bin/env bash
# Portable logical backup for Postgres (Neon-compatible).
# Usage: DATABASE_URL=... BACKUP_DIR=... db/logical-backup.sh
# The URL is never printed. Use the direct (unpooled) connection string.
set -euo pipefail
umask 077

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_DIR:?BACKUP_DIR is required}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-35}"

case "$DATABASE_URL" in
  *-pooler*) echo "Use the direct (unpooled) DATABASE_URL for backups." >&2; exit 1 ;;
esac
command -v pg_dump >/dev/null || { echo "pg_dump is required" >&2; exit 1; }

mkdir -p -- "$BACKUP_DIR"
tmp=$(mktemp "$BACKUP_DIR/.backup.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT

pg_dump --format=custom --file="$tmp" "$DATABASE_URL"
# The TOC must parse before the archive is accepted.
pg_restore --list "$tmp" >/dev/null

sum=$(sha256sum "$tmp" | cut -d' ' -f1)
final="$BACKUP_DIR/course-$(date -u +%Y%m%dT%H%M%SZ)-$sum.dump"
mv -- "$tmp" "$final"
printf '%s  %s\n' "$sum" "$(basename "$final")" > "$final.sha256"

find "$BACKUP_DIR" -maxdepth 1 -name 'course-*.dump' -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -name 'course-*.dump.sha256' -mtime +"$RETENTION_DAYS" -delete

echo "backup written: $(basename "$final") ($(wc -c < "$final") bytes, retention ${RETENTION_DAYS}d)"
