package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type script struct {
	Log        string
	LogName    bool
	LogSession bool
	LogEnv     string
	Replies    []struct {
		Prefix  string
		Out     string
		Exit    int
		Install string
		SleepMs int
	}
}

func main() {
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
			time.Sleep(time.Duration(reply.SleepMs) * time.Millisecond)
			if reply.Install != "" {
				installSelf(reply.Install)
			}
			if reply.Out != "" {
				fmt.Println(reply.Out)
			}
			os.Exit(reply.Exit)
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
