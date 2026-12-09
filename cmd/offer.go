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
	displayName() string
	buildQuestion(env Env) (question string, err error)
	install(env Env) error
}

func listStartOffers(local *localModels) []startOffer {
	offers := []startOffer{claudeCodeOffer{}}
	for _, name := range slices.Sorted(maps.Keys(knownToolServers)) {
		offers = append(offers, toolServerOffer{name})
	}
	return append(offers, local)
}

func runStartOffers(env Env, offers []startOffer) {
	if !env.Interactive {
		return
	}
	for _, offer := range offers {
		question, err := offer.buildQuestion(env)
		if err != nil {
			fmt.Fprintln(env.Stderr, err)
			continue
		}
		if question == "" || !askOnce(env, offer.name(), question) {
			continue
		}
		if err := offer.install(env); err != nil {
			fmt.Fprintf(env.Stderr, "%s could not be installed: %v\n", offer.displayName(), err)
		}
	}
}

func locateDeclinedFile(home shannonHome, offerName string) string {
	return home.path(offerName + "-declined")
}

func askOnce(env Env, offerName, question string) bool {
	declinedFile := locateDeclinedFile(env.shannonHome(), offerName)
	if _, err := os.Stat(declinedFile); err == nil {
		return false
	}
	fmt.Fprintf(env.Stderr, "%s [y/N] ", question)
	input, err := bufio.NewReader(env.Stdin).ReadString('\n')
	answer := strings.ToLower(strings.TrimSpace(input))
	isNo := err == nil && (answer == "" || strings.HasPrefix(answer, "n"))
	if isNo {
		_ = os.WriteFile(declinedFile, nil, 0o600)
	}
	return strings.HasPrefix(answer, "y")
}
