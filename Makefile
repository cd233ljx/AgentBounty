SHELL := /bin/bash
PROFILE ?= course-local-scripted
MODE ?= chain
ENV := ./scripts/with-env.sh
COMPOSE := docker compose -f infra/compose.local.yaml

.PHONY: doctor bootstrap build typecheck lint test up stop down status check-services relay-bundle local-build deploy-local seed-demo demo-success demo-reject demo-expiry test-e2e cli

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

# Starts infrastructure only; application services come in later milestones.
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

# M1: genuine local transactions with synthetic commitments; no AI execution.
local-build:
	cd contracts && ../scripts/with-env.sh forge build --offline
	cd plugin && ../scripts/with-env.sh npm run build

deploy-local: local-build
	$(ENV) node plugin/dist/local/deploy.js

seed-demo: deploy-local
	$(ENV) node plugin/dist/local/deploy.js --seed

ifeq ($(MODE),chain)
demo-success: seed-demo
	$(ENV) node plugin/dist/local/demo.js --scenario success
else
demo-success:
	@test "$(MODE)" = "chain" || { echo 'Only MODE=chain is implemented; this demo does not call a model'; exit 2; }
endif

demo-reject: seed-demo
	$(ENV) node plugin/dist/local/demo.js --scenario reject

demo-expiry: seed-demo
	$(ENV) node plugin/dist/local/demo.js --scenario expiry

test-e2e: seed-demo
	$(ENV) npm --prefix plugin run test:local
	$(ENV) node plugin/dist/local/demo.js --scenario all

cli: local-build
	$(ENV) node plugin/dist/local/cli.js $(ARGS)
