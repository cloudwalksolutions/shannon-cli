//go:build !windows

package main

import "syscall"

func execAgent(agent string, argv, env []string) error {
	return syscall.Exec(agent, argv, env)
}
