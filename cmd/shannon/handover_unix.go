//go:build !windows

package main

import "syscall"

func handOver(agent string, argv, env []string) error {
	return syscall.Exec(agent, argv, env)
}
