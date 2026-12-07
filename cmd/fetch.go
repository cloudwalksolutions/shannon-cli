package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

var quickAnswer = 3 * time.Second

const asLongAsItTakes time.Duration = 0

func fetch(url string) ([]byte, error) {
	response, err := http.Get(url)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: %s", url, response.Status)
	}
	return io.ReadAll(response.Body)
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
