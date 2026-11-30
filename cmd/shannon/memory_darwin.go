package main

import "golang.org/x/sys/unix"

func measureMemory() uint64 {
	total, _ := unix.SysctlUint64("hw.memsize")
	return total
}
