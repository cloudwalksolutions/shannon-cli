package main

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type script struct {
	Log        string
	LogName    bool
	LogSession bool
	LogEnv     string
	Replies    []struct {
		Prefix      string
		Out         string
		Err         string
		OutToFileIn string
		Exit        int
		Install     string
		SleepMs     int
		Leaves      struct {
			RunningForMs int
			PidIn        string
		}
	}
}

const leftRunning = "--left-running-for-ms"

func leaveRunning(forMs int, pidIn string) {
	self, _ := os.Executable()
	left := exec.Command(self, leftRunning, strconv.Itoa(forMs))
	left.Stdout, left.Stderr = os.Stdout, os.Stderr
	_ = left.Start()
	_ = os.WriteFile(pidIn, []byte(strconv.Itoa(left.Process.Pid)), 0o600)
}

func main() {
	if len(os.Args) == 3 && os.Args[1] == leftRunning {
		ms, _ := strconv.Atoi(os.Args[2])
		time.Sleep(time.Duration(ms) * time.Millisecond)
		return
	}
	args := strings.Join(os.Args[1:], " ")
	var s script
	if data, err := os.ReadFile(scriptPath()); err == nil {
		_ = json.Unmarshal(data, &s)
	}
	if s.Log != "" {
		line := args
		if s.LogName {
			line = strings.TrimSpace(strings.TrimSuffix(filepath.Base(os.Args[0]), ".exe") + " " + args)
		}
		if s.LogSession {
			line += " session=" + session()
		}
		if s.LogEnv != "" {
			line += " " + s.LogEnv + "=" + os.Getenv(s.LogEnv)
		}
		log, _ := os.OpenFile(s.Log, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		fmt.Fprintln(log, line)
		log.Close()
	}
	for _, reply := range s.Replies {
		if strings.HasPrefix(args, reply.Prefix) {
			if reply.Leaves.RunningForMs > 0 {
				leaveRunning(reply.Leaves.RunningForMs, reply.Leaves.PidIn)
			}
			time.Sleep(time.Duration(reply.SleepMs) * time.Millisecond)
			if reply.Install != "" {
				installSelf(reply.Install)
			}
			if reply.OutToFileIn != "" {
				writeToFileNamedIn(reply.OutToFileIn, reply.Out)
			} else if reply.Out != "" {
				fmt.Println(reply.Out)
			}
			fmt.Fprint(os.Stderr, reply.Err)
			os.Exit(reply.Exit)
		}
	}
}

func writeToFileNamedIn(flag, contents string) {
	for _, arg := range os.Args[1:] {
		if file, isNamed := strings.CutPrefix(arg, flag); isNamed {
			_ = os.WriteFile(file, []byte(contents), 0o600)
		}
	}
}

func scriptPath() string {
	if fromEnv := os.Getenv("SPY_SCRIPT"); fromEnv != "" {
		return fromEnv
	}
	self, _ := os.Executable()
	return self + ".json"
}

func installSelf(path string) {
	self, _ := os.Executable()
	data, _ := os.ReadFile(self)
	_ = os.MkdirAll(filepath.Dir(path), 0o700)
	_ = os.WriteFile(path, data, 0o755)
}
