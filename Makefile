BIN ?= $(HOME)/.local/bin

.PHONY: preshannon
preshannon:
	mkdir -p $(BIN)
	go build -ldflags "-X main.version=dev-$(shell git rev-parse --short HEAD)" -o $(BIN)/preshannon ./cmd/shannon
