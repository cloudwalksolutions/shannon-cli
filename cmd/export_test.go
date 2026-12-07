package cmd

import (
	"os"
	"time"
)

const PlaywrightOffer = "playwright"

func WaitForQuickAnswersOnly(patience time.Duration) (restore func()) {
	before := quickAnswer
	quickAnswer = patience
	return func() { quickAnswer = before }
}

func DeclineEveryOfferBut(home string, kept ...string) error {
	shannons := Env{Home: home}.shannonHome()
	if err := os.MkdirAll(shannons.file(), 0o700); err != nil {
		return err
	}
	for _, name := range offersMadeAtStart() {
		isKept := false
		for _, keep := range kept {
			isKept = isKept || keep == name
		}
		if isKept {
			continue
		}
		if err := os.WriteFile((offer{name: name}).declinedIn(shannons), nil, 0o600); err != nil {
			return err
		}
	}
	return nil
}
