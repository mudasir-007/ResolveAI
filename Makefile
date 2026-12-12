.PHONY: up down logs migrate seed test test-sandbox test-backend eval demo package

up:
	docker compose up -d --build

down:
	docker compose down

logs:
	docker compose logs -f backend sandbox

migrate:
	cd backend && alembic upgrade head

seed:
	cd backend && python -m app.db.seed

test-sandbox:
	cd sandbox && python -m pytest tests -q

test-backend:
	cd backend && python -m pytest tests -q

test: test-sandbox test-backend

eval:
	cd evals && python run_evals.py --suite mandatory_scenarios

demo:
	./scripts/demo_all_scenarios.sh

package:
	zip -r resolveai-project.zip . -x '*.git*' 'node_modules/*' '.venv/*' 'frontend/node_modules/*' 'sandbox/.git/*'