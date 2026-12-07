package cmd

import (
	"bufio"
	"fmt"
	"os"
	"strings"
)

type offer struct {
	name     string
	question string
}

func (o offer) acceptedBy(env Env) bool {
	declined := env.shannonHome().file(o.name + "-declined")
	if _, err := os.Stat(declined); !env.Interactive || err == nil {
		return false
	}
	fmt.Fprintf(env.Stderr, "%s [y/N] ", o.question)
	answer, _ := bufio.NewReader(env.Stdin).ReadString('\n')
	if strings.ToLower(strings.TrimSpace(answer)) == "y" {
		return true
	}
	_ = os.WriteFile(declined, nil, 0o600)
	return false
}
