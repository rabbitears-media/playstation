SHELL        := /bin/bash
# The real binary, which `timeout` can run; a shell builtin named `command` is no program on Linux.
NPM          := $(shell command -v npm || echo npm)
CORE_URL      = https://github.com/rabbitears-media/server/releases/download/v$(VERSION)/rabbit-ears-core-$(VERSION).tgz
SERVER_RAW    = https://raw.githubusercontent.com/rabbitears-media/server/v$(VERSION)
ZIP          := build/rabbit-ears-playstation.zip
# The demo server and the adult the smoke tests and screenshots sign in as.
DEMO_ENV     := SCREENSHOTS_SERVER SCREENSHOTS_EMAIL SCREENSHOTS_PASSWORD
# Sets `missing` to the DEMO_ENV variables unset.
MISSING_DEMO := missing=""; for v in $(DEMO_ENV); do [ -n "$${!v:-}" ] || missing="$$missing $$v"; done

.DEFAULT_GOAL := help
.PHONY: help deps core build test test-unit lint style format smoke screenshots deploy release clean

help: ## Print this target list
	@grep -hE '^[a-z0-9-]+:.*##' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  %-16s %s\n", $$1, $$2}'

deps: ## Install npm packages from the lockfile, the core package among them
	timeout 600 $(NPM) ci --no-audit --no-fund

core: ## Depend on server release VERSION: its core package, spec, watch-step and possessive cases (make core VERSION=0.60.0)
	@[ -n "$(VERSION)" ] || { echo "usage: make core VERSION=<server version>" >&2; exit 64; }
	timeout 300 $(NPM) install --no-audit --no-fund --save-exact "@rabbit-ears/core@$(CORE_URL)"
	timeout 120 curl --fail --silent --show-error --location --output openapi.yaml.new \
		"$(SERVER_RAW)/server/api/openapi.yaml"
	timeout 60 curl --fail --silent --show-error --location --output test/resources/watch-step.json.new \
		"$(SERVER_RAW)/fixtures/watch-step.json"
	timeout 60 curl --fail --silent --show-error --location --output test/resources/possessive.json.new \
		"$(SERVER_RAW)/fixtures/possessive.json"
	mv openapi.yaml.new openapi.yaml
	mv test/resources/watch-step.json.new test/resources/watch-step.json
	mv test/resources/possessive.json.new test/resources/possessive.json

build: ## The app in build/app, zipped as build/rabbit-ears-playstation.zip
	timeout 300 $(NPM) run -s build
	rm -f $(ZIP)
	cd build/app && timeout 60 zip -qr ../$(notdir $(ZIP)) .

test: style lint test-unit build ## Every gate CI enforces

test-unit: ## Vitest in jsdom: the platform adapter, focus and input, the models and screens
	timeout 600 $(NPM) run -s unit

lint: ## Type checking, then ESLint
	timeout 300 $(NPM) run -s typecheck
	timeout 300 $(NPM) run -s lint

style: ## Prettier in checking mode
	timeout 300 $(NPM) run -s style

format: ## Prettier in place
	timeout 300 $(NPM) run -s format

smoke: ## Playwright smoke tests in Chrome against the demo server; skipped while SCREENSHOTS_* is unset
	@$(MISSING_DEMO); \
	if [ -n "$$missing" ]; then \
		echo "smoke: skipped:$$missing not set; copy .envrc.local.sample to .envrc.local and fill it in"; \
		exit 0; \
	fi; \
	timeout 900 $(NPM) run -s smoke

screenshots: ## TV store screenshots from the demo server into screenshots/tv/
	@$(MISSING_DEMO); \
	if [ -n "$$missing" ]; then \
		echo "screenshots:$$missing not set; copy .envrc.local.sample to .envrc.local and fill it in" >&2; \
		exit 1; \
	fi; \
	timeout 1800 $(NPM) run -s screenshots

deploy: ## Tag origin/main v<version> once CI is green there, and push the tag
	scripts/cut-release.sh --yes

release: ## CI only, on a v* tag: build and attach the zip and notes to TAG's GitHub release
	scripts/release.sh $(TAG)

clean: ## Remove build products, test output and node_modules
	rm -rf build test-results playwright-report node_modules
