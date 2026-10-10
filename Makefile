SHELL := /bin/bash
PROFILE ?= course-local-scripted
MODE ?= chain
ENV := ./scripts/with-env.sh
COMPOSE := docker compose -f infra/compose.local.yaml

.PHONY: doctor bootstrap build typecheck lint test up stop down status check-services relay-bundle local-build deploy-local seed-demo demo-success demo-reject demo-expiry test-e2e cli test-scripted verify-scripted web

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
else ifeq ($(MODE),scripted)
demo-success: seed-demo
	$(ENV) node plugin/dist/local/scripted.js success $(TEMPLATE)
else
demo-success:
	@echo 'Implemented modes: chain (synthetic commitments), scripted (real Python verification); live/agy integration is deferred'; exit 2
endif

ifeq ($(MODE),scripted)
demo-reject: seed-demo
	$(ENV) node plugin/dist/local/scripted.js reject $(TEMPLATE)
else ifeq ($(MODE),chain)
demo-reject: seed-demo
	$(ENV) node plugin/dist/local/demo.js --scenario reject
else
demo-reject:
	@echo 'Implemented modes: chain and scripted; live/agy integration is deferred'; exit 2
endif

demo-expiry: seed-demo
	$(ENV) node plugin/dist/local/demo.js --scenario expiry

test-e2e: seed-demo
	$(ENV) npm --prefix plugin run test:local
	$(ENV) node plugin/dist/local/demo.js --scenario all

cli: local-build
	$(ENV) node plugin/dist/local/cli.js $(ARGS)

# Actual restricted Python execution, Kubo roundtrip and independent evaluator; modelCalls=0.
test-scripted: seed-demo
	$(ENV) node --test plugin/dist/local/storage.test.js
	RUN_EXECUTOR_DOCKER_TESTS=1 $(ENV) python -m unittest discover -s services/executor/tests -p 'test_*.py' -v
	$(ENV) node plugin/dist/local/scripted.js all
	$(ENV) node plugin/dist/local/verify-scripted.js all

verify-scripted: local-build
	$(ENV) node plugin/dist/local/verify-scripted.js $(if $(RUN),$(RUN),all)

# The Chinese workbench is read-only; role transactions remain in the local CLI.
web:
	cd frontend && ../scripts/with-env.sh npm run dev -- --hostname 127.0.0.1 --port 3000
