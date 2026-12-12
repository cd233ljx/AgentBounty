SHELL := /bin/bash
PROFILE ?= course-local-scripted
MODE ?= chain
ROLE ?= provider
ENV := ./scripts/with-env.sh
COMPOSE := docker compose -f infra/compose.local.yaml

.PHONY: doctor bootstrap build typecheck lint test up stop down status check-services relay-bundle local-build deploy-local seed-demo demo-success demo-reject demo-expiry test-e2e cli test-scripted verify-scripted test-live verify-live web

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
	@case "$(PROFILE)" in course-local-scripted|course-local-live) ;; *) echo 'Supported profiles: course-local-scripted, course-local-live'; exit 2;; esac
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
else ifeq ($(MODE),live)
demo-success: seed-demo
	$(ENV) node plugin/dist/local/live.js success $(TEMPLATE)
else
demo-success:
	@echo 'Supported modes: chain, scripted, live'; exit 2
endif

ifeq ($(MODE),scripted)
demo-reject: seed-demo
	$(ENV) node plugin/dist/local/scripted.js reject $(TEMPLATE)
else ifeq ($(MODE),chain)
demo-reject: seed-demo
	$(ENV) node plugin/dist/local/demo.js --scenario reject
else
demo-reject:
	@echo 'demo-reject supports MODE=chain or MODE=scripted; live model output uses the evaluator verdict'; exit 2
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

# Explicitly invokes the authenticated local agy CLI; PROFILE alone never starts a model.
test-live: seed-demo
	$(ENV) node --test plugin/dist/local/agy.test.js plugin/dist/local/live-evidence.test.js plugin/dist/local/storage.test.js
	$(ENV) node plugin/dist/local/live.js all
	$(ENV) node plugin/dist/local/verify-scripted.js all --mode live

verify-live: local-build
	$(ENV) node plugin/dist/local/verify-scripted.js $(if $(RUN),$(RUN),all) --mode live

# Chinese prototype pages include injected-wallet creation and funding.
web:
	cd frontend && ../scripts/with-env.sh npm run dev -- --hostname 127.0.0.1 --port 3000

.PHONY: prototype-relay prototype-web prototype-mcp prototype-scripted prototype-live prototype-http prototype-recovery

# Build once with make local-build, then run application processes independently.
# Do not rebuild dist while a Provider/Evaluator is active.
prototype-relay:
	$(ENV) node plugin/dist/local/prototype/server.js

prototype-web:
	cd frontend && ../scripts/with-env.sh npm run start -- --hostname 127.0.0.1 --port 3000

prototype-mcp:
	@case "$(ROLE)" in client|provider|evaluator|treasury) ;; *) echo 'ROLE must be client, provider, evaluator or treasury'; exit 2;; esac
	$(ENV) node plugin/dist/local/prototype/mcp.js --role $(ROLE)

prototype-scripted:
	$(ENV) node plugin/dist/local/prototype/runtime.js run-new $(if $(TEMPLATE),$(TEMPLATE),dedupe-stable-v1) success scripted

# Explicit model entry; bringing up services never calls agy.
prototype-live:
	$(ENV) node plugin/dist/local/prototype/runtime.js run-new $(if $(TEMPLATE),$(TEMPLATE),dedupe-stable-v1) success live

prototype-http:
	$(ENV) node scripts/prototype-http-check.mjs

prototype-recovery:
	$(ENV) node scripts/prototype-recovery-check.mjs

.PHONY: prototype-evaluator prototype-oi-web
prototype-evaluator:
	$(ENV) node plugin/dist/local/prototype/runtime.js watch-evaluator

prototype-oi-web:
	AGENTBOUNTY_BUILD_DIR=.next-demo $(ENV) npm --prefix frontend run start -- --hostname 127.0.0.1 --port 3000

.PHONY: check
# No local deployment, wallet extension or model credentials required.
check:
	$(MAKE) typecheck
	$(MAKE) lint
	$(MAKE) test
	$(ENV) npm --prefix plugin run build
	$(ENV) node --test plugin/dist/local/*.test.js plugin/dist/local/prototype/*.test.js scripts/prototype-view-state-check.mjs
	AGENTBOUNTY_BUILD_DIR=.next-demo $(ENV) npm --prefix frontend run build
