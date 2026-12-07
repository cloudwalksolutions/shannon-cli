package cmd

import (
	"bufio"
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"
)

type offer struct {
	name     string
	question string
}

const (
	localModelsOffer = "local"
	claudeCodeOffer  = "claude"
)

func offersMadeAtStart() []string {
	return append([]string{localModelsOffer, claudeCodeOffer}, slices.Sorted(maps.Keys(knownToolServers))...)
}

func (o offer) declinedIn(home shannonHome) string {
	return home.file(o.name + "-declined")
}

func (o offer) askOnce(env Env) bool {
	declined := o.declinedIn(env.shannonHome())
	if _, err := os.Stat(declined); !env.Interactive || err == nil {
		return false
	}
	fmt.Fprintf(env.Stderr, "%s [y/N] ", o.question)
	typed, err := bufio.NewReader(env.Stdin).ReadString('\n')
	answer := strings.ToLower(strings.TrimSpace(typed))
	saidNo := err == nil && (answer == "" || strings.HasPrefix(answer, "n"))
	if saidNo {
		_ = os.WriteFile(declined, nil, 0o600)
	}
	return strings.HasPrefix(answer, "y")
}
