package cmd

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

// Timeouts bounds how long Shannon waits on the network and on installers.
// A zero field takes its default.
type Timeouts struct {
	Quick     time.Duration
	Download  time.Duration
	Installer time.Duration
}

var defaultTimeouts = Timeouts{Quick: 3 * time.Second, Download: 30 * time.Second, Installer: 10 * time.Minute}

func (t Timeouts) applyDefaults() Timeouts {
	return Timeouts{
		Quick:     cmp.Or(t.Quick, defaultTimeouts.Quick),
		Download:  cmp.Or(t.Download, defaultTimeouts.Download),
		Installer: cmp.Or(t.Installer, defaultTimeouts.Installer),
	}
}

const noTimeout time.Duration = 0

func fetch(url string, idleTimeout time.Duration) ([]byte, error) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	idleTimer := time.AfterFunc(idleTimeout, cancel)
	data, err := fetchWithProgress(ctx, url, func() { idleTimer.Reset(idleTimeout) })
	if ctx.Err() != nil {
		return nil, fmt.Errorf("%s stopped arriving for %s", url, idleTimeout)
	}
	return data, err
}

func fetchWithProgress(ctx context.Context, url string, onRead func()) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: %s", url, response.Status)
	}
	return io.ReadAll(progressReader{response.Body, onRead})
}

type progressReader struct {
	reader io.Reader
	onRead func()
}

func (r progressReader) Read(p []byte) (int, error) {
	n, err := r.reader.Read(p)
	r.onRead()
	return n, err
}

func callJSON(timeout time.Duration, base, path string, body, out any) error {
	client := http.Client{Timeout: timeout}
	var response *http.Response
	var err error
	if body == nil {
		response, err = client.Get(base + path)
	} else {
		payload, _ := json.Marshal(body)
		response, err = client.Post(base+path, "application/json", bytes.NewReader(payload))
	}
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return errors.New(response.Status)
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(response.Body).Decode(out)
}
