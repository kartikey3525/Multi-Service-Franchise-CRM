.PHONY: up check migrate seed catalogue test

# These targets are wired as their implementation milestones land.
up:
	docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build

check:
	pnpm lint && pnpm typecheck && pnpm format:check && pnpm build

migrate:
	docker compose -f docker-compose.yml -f docker-compose.dev.yml run --build --rm migrate

seed:
	docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm api node dist/seed/index.js

catalogue:
	@test -z "$(MODE)" || test "$(MODE)" = apply
	docker compose -f docker-compose.yml -f docker-compose.dev.yml run --build --rm api node dist/catalogue-import.js $(if $(filter apply,$(MODE)),--apply,)

test:
	pnpm --filter @crm/shared test
	docker compose -f docker-compose.yml -f docker-compose.dev.yml run --build --rm api-test
