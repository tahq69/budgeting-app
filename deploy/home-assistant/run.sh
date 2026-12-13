#!/bin/sh
# Start the budget app inside Home Assistant: migrate the database in /data, then serve on the
# ingress port. No --proxy-headers: the client address must stay the Supervisor's (172.30.32.2).
set -e
cd /repo/apps/api
alembic upgrade head
exec uvicorn app.main:app --host 0.0.0.0 --port 8099
