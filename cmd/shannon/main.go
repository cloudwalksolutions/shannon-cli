package main

import (
	"fmt"
	"os"
	"syscall"

	"golang.org/x/term"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

func main() {
	home, err := os.UserHomeDir()
	if err == nil {
		err = cmd.Run(os.Args[1:], cmd.Env{
			Home:        home,
			Shannon:     "https://shannon.cloudwalksolutions.ai",
			Ollama:      "http://localhost:11434",
			Memory:      measureMemory(),
			Interactive: term.IsTerminal(int(os.Stdin.Fd())) && term.IsTerminal(int(os.Stderr.Fd())),
			Stdin:       os.Stdin,
			Stdout:      os.Stdout,
			Stderr:      os.Stderr,
			Exec:        syscall.Exec,
		})
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "shannon:", err)
		os.Exit(1)
	}
}
