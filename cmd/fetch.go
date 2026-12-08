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

type Patience struct {
	Quick     time.Duration
	Download  time.Duration
	Installer time.Duration
}

var defaultPatience = Patience{Quick: 3 * time.Second, Download: 30 * time.Second, Installer: 10 * time.Minute}

func (p Patience) fillInDefaults() Patience {
	return Patience{
		Quick:     cmp.Or(p.Quick, defaultPatience.Quick),
		Download:  cmp.Or(p.Download, defaultPatience.Download),
		Installer: cmp.Or(p.Installer, defaultPatience.Installer),
	}
}

const asLongAsItTakes time.Duration = 0

func fetch(url string, patience time.Duration) ([]byte, error) {
	arriving, giveUp := context.WithCancel(context.Background())
	defer giveUp()
	stopped := time.AfterFunc(patience, giveUp)
	data, err := fetchWhile(arriving, url, func() { stopped.Reset(patience) })
	if arriving.Err() != nil {
		return nil, fmt.Errorf("%s stopped arriving for %s", url, patience)
	}
	return data, err
}

func fetchWhile(arriving context.Context, url string, moreArrived func()) ([]byte, error) {
	request, err := http.NewRequestWithContext(arriving, http.MethodGet, url, nil)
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
	return io.ReadAll(readerSayingWhenMoreArrives{response.Body, moreArrived})
}

type readerSayingWhenMoreArrives struct {
	from        io.Reader
	moreArrived func()
}

func (reading readerSayingWhenMoreArrives) Read(into []byte) (int, error) {
	read, err := reading.from.Read(into)
	reading.moreArrived()
	return read, err
}

func call(within time.Duration, base, path string, body, out any) error {
	client := http.Client{Timeout: within}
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
