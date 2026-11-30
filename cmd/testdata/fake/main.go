package main

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
)

type script struct {
	Log     string
	Replies []struct {
		Prefix string
		Out    string
		Exit   int
	}
}

func main() {
	args := strings.Join(os.Args[1:], " ")
	var s script
	if data, err := os.ReadFile(os.Getenv("FAKE_SCRIPT")); err == nil {
		_ = json.Unmarshal(data, &s)
	}
	if s.Log != "" {
		log, _ := os.OpenFile(s.Log, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		fmt.Fprintln(log, args)
		log.Close()
	}
	for _, reply := range s.Replies {
		if strings.HasPrefix(args, reply.Prefix) {
			if reply.Out != "" {
				fmt.Println(reply.Out)
			}
			os.Exit(reply.Exit)
		}
	}
}
