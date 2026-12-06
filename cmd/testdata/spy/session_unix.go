//go:build !windows

package main

import (
	"os"

	"golang.org/x/sys/unix"
)

func session() string {
	if leader, err := unix.Getsid(0); err == nil && leader == os.Getpid() {
		return "own"
	}
	return "shared"
}
