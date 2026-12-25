package main

import (
	"io"
	"net/http"
	"testing"
)

func TestPACServesDirectOnStableURL(t *testing.T) {
	s := &pacServer{}
	url, err := s.URL()
	if err != nil {
		t.Fatal(err)
	}
	if again, _ := s.URL(); again != url {
		t.Fatalf("the URL changed: %s != %s", again, url)
	}
	resp, err := (&http.Client{Transport: &http.Transport{}}).Get(url)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if string(body) != directPAC {
		t.Fatalf("PAC = %q", body)
	}
}
