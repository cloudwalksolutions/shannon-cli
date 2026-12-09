package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

func login(env Env) error {
	cloudflared, err := ensureCloudflared(env)
	if err != nil {
		return err
	}
	if err := cloudflared.signIn(env.Deployment.URL, env.Stderr); err != nil {
		return err
	}
	current, err := signInAndSaveSession(env)
	if err != nil {
		return err
	}
	fmt.Fprintln(env.Stdout, "Signed in to Shannon as", current.Email)
	return nil
}

var errSignedOut = errors.New("not signed in to Shannon; run: shannon login")

func printFreshToken(env Env) error {
	current, found := env.sessionFile().load()
	if !found || !current.isCurrent(time.Now()) {
		var err error
		if current, err = signInAndSaveSession(env); err != nil {
			return err
		}
	}
	fmt.Fprintln(env.Stdout, current.Token)
	return nil
}

type session struct {
	Token     string `json:"token"`
	ExpiresAt int64  `json:"expires_at"`
	Email     string `json:"email"`
}

func (s session) isCurrent(now time.Time) bool {
	return s.Token != "" && s.ExpiresAt > now.Unix()
}

type sessionFile string

func (env Env) sessionFile() sessionFile {
	return sessionFile(env.shannonHome().path("session.json"))
}

func (f sessionFile) load() (session, bool) {
	var saved session
	data, err := os.ReadFile(string(f))
	if err == nil {
		err = json.Unmarshal(data, &saved)
	}
	return saved, err == nil
}

func (f sessionFile) save(current session) error {
	data, _ := json.Marshal(current)
	return writeFileAtomic(string(f), data, 0o600)
}

func signInAndSaveSession(env Env) (session, error) {
	accessToken, err := locateCloudflared(env).fetchToken(env.Deployment.URL, env.Timeouts.Download)
	if err != nil {
		return session{}, err
	}
	current, err := signIn(env.Deployment, accessToken, env.Timeouts.Download)
	if err != nil {
		return current, err
	}
	return current, env.sessionFile().save(current)
}

func signIn(deployment Deployment, accessToken string, timeout time.Duration) (session, error) {
	var current session
	request, err := http.NewRequest(http.MethodPost, deployment.URL+"/api/v1/auths/signin", strings.NewReader(`{"email":"","password":""}`))
	if err != nil {
		return current, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("cf-access-token", accessToken)
	response, err := (&http.Client{Timeout: timeout}).Do(request)
	if err != nil {
		return current, err
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusOK {
		return current, fmt.Errorf("sign-in refused by Shannon: %s %s", response.Status, body)
	}
	if json.Unmarshal(body, &current) != nil || current.Token == "" {
		return current, errSignedOut
	}
	return current, nil
}
