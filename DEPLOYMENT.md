# Looking after a FocusFlow in production

Backups, restores, logs and updates. To set one up, follow
[docs/DEPLOY.md](docs/DEPLOY.md) first.

Run the commands below in the folder that holds `docker-compose.prod.yml` and
`.env.prod`. Every `docker compose` command needs `--env-file .env.prod`, also
`logs` and `down`: without it Compose finds none of your settings and refuses.

## Data Backup

### Automated Backup Script

```bash
# Backup to ./backups directory
./backup.sh

# Backup to custom directory
./backup.sh /path/to/backups
```

The backup script:
- Creates a timestamped SQL dump
- Compresses it with gzip
- Stores it in the backup directory
- Shows backup size and recent backups

### Manual Backup

```bash
# Create backup directory
mkdir -p ./backups

# Dump database
docker exec focusflow-postgres pg_dump -U focusflow focusflow > ./backups/manual_backup.sql

# Compress
gzip ./backups/manual_backup.sql
```

### External Backup Directory

PostgreSQL data is stored at:
```
./data/postgres  (or your configured POSTGRES_DATA_DIR)
```

You can backup this entire directory:

```bash
# Stop the container first
docker compose -f docker-compose.prod.yml --env-file .env.prod stop postgres

# Copy the data directory. It belongs to the container's own user, hence sudo.
# Leave it that way: Postgres cannot read files that belong to someone else.
sudo cp -a ./data/postgres ./backups/postgres_data_$(date +%Y%m%d)

# Restart the container
docker compose -f docker-compose.prod.yml --env-file .env.prod start postgres
```

## Data Restore

### Using Restore Script

```bash
./restore.sh ./backups/focusflow_backup_20241201_120000.sql.gz
```

The restore script:
- Checks that the backup file is complete before touching the database
- Replaces everything in the database, or changes nothing if any part fails

A backup taken before an upgrade brings back that version's tables. Start the
stack again afterwards to migrate them:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```

### Manual Restore

Check the backup first. This must print `PostgreSQL database dump complete`. If it
prints nothing the file is cut short, and restoring it would replace your data
with part of it:

```bash
gunzip -c ./backups/focusflow_backup_20241201_120000.sql.gz | tail -n 20 | grep 'dump complete'
```

```bash
# Empty the database and load the backup, as one transaction
{ echo 'BEGIN; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'
  gunzip -c ./backups/focusflow_backup_20241201_120000.sql.gz && echo 'COMMIT;'
} | docker exec -i focusflow-postgres psql -v ON_ERROR_STOP=1 -U focusflow focusflow
```

## Maintenance

### View Logs

```bash
# All services
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f

# Specific service
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f app
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f postgres
```

### Update Application

Set `IMAGE_TAG` in `.env.prod` to the new version, then:

```bash
# Every image, not just app: the migrations come in one of their own
docker compose -f docker-compose.prod.yml --env-file .env.prod pull

# Migrates the database, then restarts what changed
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```

### Stop Services

```bash
# Your data stays where it is, in POSTGRES_DATA_DIR
docker compose -f docker-compose.prod.yml --env-file .env.prod down
```

### Database Access

```bash
# Connect to PostgreSQL
docker exec -it focusflow-postgres psql -U focusflow focusflow
```

### Monitoring

```bash
# Check container health
docker ps

# Check disk usage
sudo du -sh ./data/postgres

# Check PostgreSQL connections
docker exec focusflow-postgres psql -U focusflow -c "SELECT count(*) FROM pg_stat_activity;"
```

## Troubleshooting

### Container won't start

```bash
# Check logs
docker compose -f docker-compose.prod.yml --env-file .env.prod logs app

# Check if something else already uses the web ports
sudo ss -tlnp | grep -E ':(80|443) '
```

### Database connection issues

```bash
# Verify PostgreSQL is running
docker exec focusflow-postgres pg_isready -U focusflow

# Check database exists
docker exec focusflow-postgres psql -U focusflow -l
```
