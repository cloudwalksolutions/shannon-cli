package main

import "golang.org/x/sys/unix"

func memory() uint64 {
	total, _ := unix.SysctlUint64("hw.memsize")
	return total
}
