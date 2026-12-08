package cmd

import (
	"os"
	"slices"
)

const PlaywrightOffer = "playwright"

func DeclineEveryOfferBut(home string, kept ...string) error {
	shannons := Env{Home: home}.shannonHome()
	if err := os.MkdirAll(shannons.file(), 0o700); err != nil {
		return err
	}
	for _, offered := range offersAtStart(&localModels{}) {
		if slices.Contains(kept, offered.name()) {
			continue
		}
		if err := os.WriteFile(declinedFile(shannons, offered.name()), nil, 0o600); err != nil {
			return err
		}
	}
	return nil
}
