package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

func login(env Env) error {
	if _, err := exec.LookPath("cloudflared"); err != nil {
		return reportIncompleteInstall(env.Deployment)
	}
	access := exec.Command("cloudflared", "access", "login", env.Deployment.URL)
	access.Stdout, access.Stderr = env.Stderr, env.Stderr
	if err := access.Run(); err != nil {
		return err
	}
	signedIn, err := signIn(env)
	if err != nil {
		return err
	}
	fmt.Fprintln(env.Stdout, "Signed in to Shannon as", signedIn.Email)
	return nil
}

var errSignedOut = errors.New("not signed in to Shannon; run: shannon login")

func printToken(env Env) error {
	signedIn, current := loadSession(env)
	if !current {
		var err error
		if signedIn, err = signIn(env); err != nil {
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
	return saved, err == nil && saved.ExpiresAt > time.Now().Unix()
}

func locateSession(env Env) string {
	return filepath.Join(env.Home, ".shannon", "session.json")
}

type session struct {
	Token     string `json:"token"`
	ExpiresAt int64  `json:"expires_at"`
	Email     string `json:"email"`
}

func signIn(env Env) (session, error) {
	var signedIn session
	token, err := exec.Command("cloudflared", "access", "token", "-app="+env.Deployment.URL).Output()
	if err != nil {
		return signedIn, errSignedOut
	}
	request, err := http.NewRequest(http.MethodPost, env.Deployment.URL+"/api/v1/auths/signin", strings.NewReader(`{"email":"","password":""}`))
	if err != nil {
		return signedIn, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("cf-access-token", strings.TrimSpace(string(token)))
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return signedIn, err
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusOK {
		return signedIn, fmt.Errorf("sign-in refused by Shannon: %s %s", response.Status, body)
	}
	if json.Unmarshal(body, &signedIn) != nil {
		return signedIn, errSignedOut
	}
	saved, _ := json.Marshal(signedIn)
	if err := os.MkdirAll(filepath.Dir(locateSession(env)), 0o700); err != nil {
		return signedIn, err
	}
	return signedIn, os.WriteFile(locateSession(env), saved, 0o600)
}
