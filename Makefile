SHELL := /bin/bash
PROFILE ?= course-local-scripted
ENV := ./scripts/with-env.sh
COMPOSE := docker compose -f infra/compose.local.yaml

.PHONY: doctor bootstrap build typecheck lint test up stop down status check-services relay-bundle

doctor:
	$(ENV) python scripts/doctor.py

bootstrap:
	python3 scripts/bootstrap.py

build:
	cd contracts && ../scripts/with-env.sh forge build --offline
	cd plugin && ../scripts/with-env.sh npm run build
	cd frontend && ../scripts/with-env.sh npm run build

typecheck:
	cd plugin && ../scripts/with-env.sh ./node_modules/.bin/tsc --noEmit
	cd relay && ../scripts/with-env.sh npm run typecheck
	cd frontend && ../scripts/with-env.sh ./node_modules/.bin/tsc --noEmit

lint:
	cd frontend && ../scripts/with-env.sh npm run lint

test:
	cd contracts && ../scripts/with-env.sh forge test --offline -vv

# M0: starts infrastructure only; application services come in later milestones.
up:
	@test "$(PROFILE)" = "course-local-scripted" || { echo 'Only PROFILE=course-local-scripted is prepared'; exit 2; }
	mkdir -p .local-data/anvil
	$(COMPOSE) up -d --wait --wait-timeout 60

stop:
	$(COMPOSE) stop

# Retain the SPEC command name while preserving containers, networks and data.
down: stop

status:
	$(COMPOSE) ps

check-services:
	$(ENV) python scripts/check-services.py

# --dry-run does not publish a Worker or access the author's deployment.
relay-bundle:
	cd relay && ../scripts/with-env.sh ./node_modules/.bin/wrangler deploy --dry-run --config wrangler.local.toml --outdir ../.cache/relay-bundle
