package cmd

import (
	"os"
	"slices"
	"time"
)

const PlaywrightOffer = "playwright"

func WaitForQuickAnswersOnly(patience time.Duration) (restore func()) {
	before := quickAnswer
	quickAnswer = patience
	return func() { quickAnswer = before }
}

func GiveUpOnADownloadThatStopsArrivingFor(patience time.Duration) (restore func()) {
	before := downloadMayStopArrivingFor
	downloadMayStopArrivingFor = patience
	return func() { downloadMayStopArrivingFor = before }
}

func WaitForTheAgentsInstallerOnly(patience time.Duration) (restore func()) {
	before := agentInstallerPatience
	agentInstallerPatience = patience
	return func() { agentInstallerPatience = before }
}

func DeclineEveryOfferBut(home string, kept ...string) error {
	shannons := Env{Home: home}.shannonHome()
	if err := os.MkdirAll(shannons.file(), 0o700); err != nil {
		return err
	}
	for _, offered := range offersAtStart(&localModelsOffer{}) {
		if slices.Contains(kept, offered.name()) {
			continue
		}
		if err := os.WriteFile(declinedFile(shannons, offered.name()), nil, 0o600); err != nil {
			return err
		}
	}
	return nil
}
