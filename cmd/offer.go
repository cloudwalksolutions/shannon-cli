package cmd

import (
	"bufio"
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"
)

type startOffer interface {
	name() string
	installs() string
	question(env Env) (ask string, err error)
	take(env Env) error
}

func offersAtStart(local *localModelsOffer) []startOffer {
	offers := []startOffer{claudeCodeOffer{}}
	for _, name := range slices.Sorted(maps.Keys(knownToolServers)) {
		offers = append(offers, toolServerOffer{name})
	}
	return append(offers, local)
}

func makeOffersAtStart(env Env, offers []startOffer) {
	if !env.Interactive {
		return
	}
	for _, offered := range offers {
		ask, unreadable := offered.question(env)
		if unreadable != nil {
			fmt.Fprintln(env.Stderr, unreadable)
			continue
		}
		if ask == "" || !askOnce(env, offered.name(), ask) {
			continue
		}
		if err := offered.take(env); err != nil {
			fmt.Fprintf(env.Stderr, "%s could not be installed: %v\n", offered.installs(), err)
		}
	}
}

func declinedFile(home shannonHome, offerName string) string {
	return home.file(offerName + "-declined")
}

func askOnce(env Env, offerName, question string) bool {
	declined := declinedFile(env.shannonHome(), offerName)
	if _, err := os.Stat(declined); err == nil {
		return false
	}
	fmt.Fprintf(env.Stderr, "%s [y/N] ", question)
	typed, err := bufio.NewReader(env.Stdin).ReadString('\n')
	answer := strings.ToLower(strings.TrimSpace(typed))
	saidNo := err == nil && (answer == "" || strings.HasPrefix(answer, "n"))
	if saidNo {
		_ = os.WriteFile(declined, nil, 0o600)
	}
	return strings.HasPrefix(answer, "y")
}
