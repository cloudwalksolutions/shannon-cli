package main

import (
	"fmt"
	"os"
	"syscall"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

func main() {
	home, err := os.UserHomeDir()
	if err == nil {
		err = cmd.Run(os.Args[1:], home, syscall.Exec)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "shannon:", err)
		os.Exit(1)
	}
}
