#!/bin/bash

# FocusFlow PostgreSQL Restore Script
# Usage: ./restore.sh <backup_file.sql.gz>

set -e

# Configuration
CONTAINER_NAME="focusflow-postgres"
POSTGRES_USER="${POSTGRES_USER:-focusflow}"
POSTGRES_DB="${POSTGRES_DB:-focusflow}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

if [ -z "$1" ]; then
    echo -e "${RED}Error: Please provide a backup file${NC}"
    echo "Usage: ./restore.sh <backup_file.sql.gz>"
    echo ""
    echo "Available backups:"
    ls -lh ./backups/*.sql.gz 2>/dev/null || echo "  No backups found in ./backups/"
    exit 1
fi

BACKUP_FILE="$1"

if [ ! -f "$BACKUP_FILE" ]; then
    echo -e "${RED}Error: Backup file '$BACKUP_FILE' not found${NC}"
    exit 1
fi

echo -e "${GREEN}=== FocusFlow PostgreSQL Restore ===${NC}"
echo -e "${YELLOW}Backup file: $BACKUP_FILE${NC}"

# Check if container is running
if ! docker ps | grep -q "$CONTAINER_NAME"; then
    echo -e "${RED}Error: Container '$CONTAINER_NAME' is not running${NC}"
    echo "Please start the application first with: docker compose -f docker-compose.prod.yml --env-file .env.prod up -d"
    exit 1
fi

# Below here, a pipeline fails if ANY part of it does, not only the last.
set -o pipefail

# Read the file to its end before touching anything. A backup cut short by a full
# disk or a broken copy still loads: up to the cut, and without an error.
if ! gunzip -c "$BACKUP_FILE" | tail -n 20 | grep 'PostgreSQL database dump complete' > /dev/null; then
    echo -e "${RED}Error: '$BACKUP_FILE' is damaged or incomplete. The database was not touched.${NC}"
    exit 1
fi

# Warning
echo -e "${RED}⚠️  WARNING: This will replace all data in the database!${NC}"
read -p "Are you sure you want to continue? (yes/no): " CONFIRM

if [ "$CONFIRM" != "yes" ]; then
    echo "Restore cancelled."
    exit 0
fi

echo -e "${YELLOW}Restoring backup...${NC}"

# Empty the database and load the backup as one transaction, so it ends up with
# all of the backup or exactly what it had before.
#
# Emptying it is not optional: a dump only creates, so on tables that already
# exist every statement fails. And psql exits 0 after failed statements unless
# ON_ERROR_STOP is set, which is how this script used to restore nothing and
# report success.
#
# COMMIT is sent only once the whole file has been read. To psql, input that
# breaks off is just input that ended.
if ! {
    echo 'BEGIN;'
    echo 'SET client_min_messages = warning;'
    echo 'DROP SCHEMA IF EXISTS public CASCADE;'
    echo 'CREATE SCHEMA public;'
    gunzip -c "$BACKUP_FILE" && echo 'COMMIT;'
} | docker exec -i "$CONTAINER_NAME" psql --quiet -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB" > /dev/null; then
    echo -e "${RED}✗ Restore failed, and nothing was changed. The reason is above.${NC}"
    exit 1
fi

echo -e "${GREEN}✓ Restore completed successfully${NC}"
echo "  If the backup is from an older version, bring its tables up to date with:"
echo "  docker compose -f docker-compose.prod.yml --env-file .env.prod up -d"
