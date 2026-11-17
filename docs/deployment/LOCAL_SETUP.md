# Local setup with Docker (Linux)

The repository's `docker-compose.yml` starts PostgreSQL with user `emarket`, database `emarket` and the password you set in `POSTGRES_PASSWORD`. The application reads `DATABASE_URL` from `.env`, so the two must match exactly.

```bash
cd ~/Desktop/sri-ranga-tech-emarket
cp .env.example .env            # only if .env does not exist yet
```
Edit `.env`:
```
DATABASE_URL=postgres://emarket:<POSTGRES_PASSWORD>@localhost:5432/emarket
PAYMENT_WEBHOOK_SECRET=<24+ random characters>
APP_DATA_KEY=<openssl rand -base64 32>
DIGILOCKER_SUBJECT_KEY=<openssl rand -base64 32>
LOG_EXPORT_KEY=<openssl rand -base64 32>
```
Start the database with the same password, then migrate and run:
```bash
export POSTGRES_PASSWORD='<POSTGRES_PASSWORD>' PAYMENT_WEBHOOK_SECRET='<same as .env>'
docker compose up -d db
npm run migrate && npm run seed && npm start
```
Health check: `curl -s localhost:4000/healthz` returns `{"ok":true}` when the database login works.

## "password authentication failed for user emarket"
That message means the password in `DATABASE_URL` is not the password the database was created with. Postgres stores the password the first time its volume is created; changing `POSTGRES_PASSWORD` later does not change it. Either put the original password in `.env`, or (development only, destroys local data) recreate the volume:
```bash
docker compose down -v && docker compose up -d db
```
The old `.env.example` value `change-me` only works if you used `change-me` as `POSTGRES_PASSWORD`.
