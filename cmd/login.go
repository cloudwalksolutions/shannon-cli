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
	signedIn, err := signInAndRemember(env)
	if err != nil {
		return err
	}
	fmt.Fprintln(env.Stdout, "Signed in to Shannon as", signedIn.Email)
	return nil
}

var errSignedOut = errors.New("not signed in to Shannon; run: shannon login")

func printFreshToken(env Env) error {
	signedIn, found := env.sessionFile().load()
	if !found || !signedIn.isCurrent(time.Now()) {
		var err error
		if signedIn, err = signInAndRemember(env); err != nil {
			return err
		}
	}
	fmt.Fprintln(env.Stdout, signedIn.Token)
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
	return sessionFile(env.shannonHome().file("session.json"))
}

func (file sessionFile) load() (session, bool) {
	var saved session
	data, err := os.ReadFile(string(file))
	if err == nil {
		err = json.Unmarshal(data, &saved)
	}
	return saved, err == nil
}

func (file sessionFile) save(signedIn session) error {
	saved, _ := json.Marshal(signedIn)
	return replaceWhole(string(file), saved, 0o600)
}

func signInAndRemember(env Env) (session, error) {
	accessToken, err := locateCloudflared(env).fetchToken(env.Deployment.URL, env.Patience.Download)
	if err != nil {
		return session{}, err
	}
	signedIn, err := signIn(env.Deployment, accessToken, env.Patience.Download)
	if err != nil {
		return signedIn, err
	}
	return signedIn, env.sessionFile().save(signedIn)
}

func signIn(deployment Deployment, accessToken string, within time.Duration) (session, error) {
	var signedIn session
	request, err := http.NewRequest(http.MethodPost, deployment.URL+"/api/v1/auths/signin", strings.NewReader(`{"email":"","password":""}`))
	if err != nil {
		return signedIn, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("cf-access-token", accessToken)
	response, err := (&http.Client{Timeout: within}).Do(request)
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
