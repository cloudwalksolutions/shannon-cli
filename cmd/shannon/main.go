package main

import (
	"fmt"
	"os"

	"golang.org/x/term"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

const ollama = "http://localhost:11434"

var version = "dev"

func main() {
	home, err := os.UserHomeDir()
	if err == nil {
		err = cmd.Run(os.Args[1:], cmd.Env{
			Version:     version,
			Home:        home,
			Deployment:  cloudwalk,
			Ollama:      ollama,
			Memory:      measureMemory(),
			Interactive: term.IsTerminal(int(os.Stdin.Fd())) && term.IsTerminal(int(os.Stderr.Fd())),
			Stdin:       os.Stdin,
			Stdout:      os.Stdout,
			Stderr:      os.Stderr,
			Exec:        handOver,
		})
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "shannon:", err)
		os.Exit(1)
	}
}
