#!/usr/bin/env bash
# Starts everything for local development with one command:
#   1. PostgreSQL and Redis in Docker (published on localhost)
#   2. the backend API (port 3001) and the frontend (port 5173)
# Press Ctrl+C to stop the backend and frontend. The database keeps running; `npm run stop` stops it.
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.dev.yml)

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }

bold "Starting Afterword"

# --- Checks -----------------------------------------------------------------
command -v node >/dev/null || fail "Node.js is not installed (https://nodejs.org)."
command -v docker >/dev/null || fail "Docker is not installed (https://www.docker.com/products/docker-desktop)."

if [ ! -f backend/.env ]; then
  cp backend/.env.example backend/.env
  fail "Created backend/.env from the example. Fill in the keys (see README), then run this again."
fi

if ! docker info >/dev/null 2>&1; then
  if [ "$(uname)" = "Darwin" ] && [ -d "/Applications/Docker.app" ]; then
    echo "  Opening Docker Desktop…"
    open -a Docker
  else
    fail "Docker isn't running. Start Docker, then run this again."
  fi
  for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
  docker info >/dev/null 2>&1 || fail "Docker didn't start within 2 minutes."
fi
ok "Docker is running"

if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "  Installing dependencies…"
  npm install --no-audit --no-fund
fi
ok "Dependencies installed"

# A dev server that's already running would clash on these ports.
for port in 3001 5173; do
  if command -v lsof >/dev/null && lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    fail "Port $port is already in use. Is Afterword already running in another terminal? Stop it first (Ctrl+C there)."
  fi
done

# --- Database and cache -----------------------------------------------------
"${COMPOSE[@]}" up -d postgres redis >/dev/null 2>&1 || {
  "${COMPOSE[@]}" up -d postgres redis
  fail "Couldn't start PostgreSQL and Redis (see the Docker output above)."
}
printf '  Waiting for PostgreSQL and Redis'
for _ in $(seq 1 45); do
  if "${COMPOSE[@]}" exec -T postgres pg_isready -U afterword -d afterword >/dev/null 2>&1 \
    && "${COMPOSE[@]}" exec -T redis redis-cli ping >/dev/null 2>&1; then
    printf '\n'; ok "PostgreSQL (localhost:${POSTGRES_PORT:-5433}) and Redis (localhost:${REDIS_PORT:-6379}) are ready"
    READY=1; break
  fi
  printf '.'; sleep 2
done
[ "${READY:-0}" = 1 ] || { printf '\n'; fail "PostgreSQL or Redis didn't become ready. Check: docker compose logs postgres redis"; }

# --- Backend and frontend ---------------------------------------------------
# Job control gives each background job its own process group, so stopping a job stops
# everything it started (npm, nodemon, node, vite), not just the first process.
set -m
PIDS=()
cleanup() {
  trap - INT TERM EXIT
  printf '\n'; echo "Stopping the backend and frontend… (the database keeps running; npm run stop stops it)"
  for pid in ${PIDS[@]+"${PIDS[@]}"}; do kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true; done
  sleep 1
  for pid in ${PIDS[@]+"${PIDS[@]}"}; do kill -KILL -- "-$pid" 2>/dev/null || true; done
}
trap cleanup INT TERM EXIT

# Each line is labelled so the two logs can be told apart.
label() { awk -v tag="$1" '{ print tag " " $0; fflush() }'; }

(npm run dev --workspace=backend 2>&1 | label $'\033[35m[api]\033[0m') &
PIDS+=($!)
(npm run dev --workspace=frontend 2>&1 | label $'\033[36m[web]\033[0m') &
PIDS+=($!)

sleep 3
printf '\n'; bold "Afterword is starting at http://localhost:5173  (API on :3001, Ctrl+C to stop)"; printf '\n'

# Exit (and clean up) if either process stops.
while :; do
  for pid in ${PIDS[@]+"${PIDS[@]}"}; do
    if ! kill -0 "$pid" 2>/dev/null; then echo "A process stopped; shutting down the other one."; exit 1; fi
  done
  sleep 2
done
