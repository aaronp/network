.PHONY: install dev build test

node_modules: package.json
	bun install
	@touch node_modules

install: node_modules

dev: node_modules
	bun run dev

build: node_modules
	bun run build

test: node_modules
	bun test
