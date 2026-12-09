package cmd

import (
	"os"
	"slices"
)

const PlaywrightOffer = "playwright"

func DeclineOffersExcept(home string, kept ...string) error {
	shannonHome := Env{Home: home}.shannonHome()
	if err := os.MkdirAll(shannonHome.path(), 0o700); err != nil {
		return err
	}
	for _, offer := range listStartOffers(&localModels{}) {
		if slices.Contains(kept, offer.name()) {
			continue
		}
		if err := os.WriteFile(locateDeclinedFile(shannonHome, offer.name()), nil, 0o600); err != nil {
			return err
		}
	}
	return nil
}
