package cmd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"time"
)

func login(env Env) error {
	cloudflared, err := ensureCloudflared(env)
	if err != nil {
		return err
	}
	access := exec.Command(cloudflared, "access", "login", env.Deployment.URL)
	access.Stdout, access.Stderr = env.Stderr, env.Stderr
	if err := access.Run(); err != nil {
		return fmt.Errorf("signing in to Cloudflare Access did not finish: %w", err)
	}
	signedIn, err := signInAndRemember(env)
	if err != nil {
		return err
	}
	fmt.Fprintln(env.Stdout, "Signed in to Shannon as", signedIn.Email)
	return nil
}

var errSignedOut = errors.New("not signed in to Shannon; run: shannon login")

func printFreshToken(env Env) error {
	signedIn, current := loadSession(env)
	if !current {
		var err error
		if signedIn, err = signInAndRemember(env); err != nil {
			return err
		}
	}
	fmt.Fprintln(env.Stdout, signedIn.Token)
	return nil
}

func loadSession(env Env) (session, bool) {
	var saved session
	data, err := os.ReadFile(locateSession(env))
	if err == nil {
		err = json.Unmarshal(data, &saved)
	}
	return saved, err == nil && saved.Token != "" && saved.ExpiresAt > time.Now().Unix()
}

func locateSession(env Env) string {
	return env.shannonHome().file("session.json")
}

type session struct {
	Token     string `json:"token"`
	ExpiresAt int64  `json:"expires_at"`
	Email     string `json:"email"`
}

func signInAndRemember(env Env) (session, error) {
	waiting, giveUp := context.WithTimeout(context.Background(), downloadMayStopArrivingFor)
	defer giveUp()
	asked := exec.CommandContext(waiting, locateCloudflared(env), "access", "token", "-app="+env.Deployment.URL)
	asked.WaitDelay = 200 * time.Millisecond
	accessToken, err := asked.Output()
	if waiting.Err() != nil {
		return session{}, fmt.Errorf("cloudflared did not answer within %s", downloadMayStopArrivingFor)
	}
	if err != nil {
		return session{}, errSignedOut
	}
	signedIn, err := signIn(env.Deployment, strings.TrimSpace(string(accessToken)))
	if err != nil {
		return signedIn, err
	}
	saved, _ := json.Marshal(signedIn)
	return signedIn, replaceWhole(locateSession(env), saved, 0o600)
}

func signIn(deployment Deployment, accessToken string) (session, error) {
	var signedIn session
	request, err := http.NewRequest(http.MethodPost, deployment.URL+"/api/v1/auths/signin", strings.NewReader(`{"email":"","password":""}`))
	if err != nil {
		return signedIn, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("cf-access-token", accessToken)
	response, err := (&http.Client{Timeout: downloadMayStopArrivingFor}).Do(request)
	if err != nil {
		return signedIn, err
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusOK {
		return signedIn, fmt.Errorf("sign-in refused by Shannon: %s %s", response.Status, body)
	}
	if json.Unmarshal(body, &signedIn) != nil || signedIn.Token == "" {
		return signedIn, errSignedOut
	}
	return signedIn, nil
}
