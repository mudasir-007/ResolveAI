# ResolveAI + CredCollect Sandbox

Autonomous AI product & engineering agent (7-day MVP) with CredCollect sandbox, Docker Compose stack, minimal React console, and offline eval harness.

## Quick start (Docker)

```bash
cp .env.example .env
docker compose up -d --build
docker compose exec backend python -m app.db.seed
docker compose exec sandbox python seed_sandbox.py
curl http://localhost:8000/api/v1/health
```

- API: `http://localhost:8000` (OpenAPI `/docs`)
- Sandbox: `http://localhost:8001/sandbox/health`
- Frontend: `http://localhost:5173` (or container port 5173 mapped)
- Prometheus: `http://localhost:9090`
- Grafana: `http://localhost:3001` (admin / admin)

## Demo users (after seed)

| Email | Password | Role |
|---|---|---|
| reporter@resolveai.local | reporter123 | REPORTER |
| pm@resolveai.local | pm123456 | PRODUCT_MANAGER |
| engineer@resolveai.local | engineer123 | ENGINEER |
| admin@resolveai.local | admin123456 | ADMIN |

```bash
chmod +x scripts/demo_all_scenarios.sh
./scripts/demo_all_scenarios.sh
```

## Local dev (no Docker)

Requires PostgreSQL 16 + pgvector, Python 3.10+, Node 20+.

```bash
pip install -e ./backend -e ./sandbox
cd backend && alembic upgrade head && python -m app.db.seed
cd ../sandbox && python seed_sandbox.py
cd ../sandbox && pytest tests/test_dialer_compliance.py tests/test_whatsapp.py -q
uvicorn app.main:app --app-dir backend --reload
```

Set `LLM_USE_FAKE=true` for keyless runs.

## Evals

```bash
python evals/run_evals.py --suite mandatory_scenarios
```

See [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) for scope boundaries.