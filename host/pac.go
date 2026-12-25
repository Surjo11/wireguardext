package main

import (
	"fmt"
	"net"
	"net/http"
	"sync"
)

// pac.go — "Normal connection" PAC that expires when the browser closes.
//
// With "block until connected" on, the extension needs the browser to connect
// directly now but to start blocked next time. The proxy configuration persists
// and there is none that lasts for a single session, so it points to this PAC in
// mandatory mode: while the host lives it answers DIRECT, and when the browser is
// reopened the host is not there and Chrome lets nothing out.

const directPAC = `function FindProxyForURL(url, host) { return "DIRECT"; }`

type pacServer struct {
	mu  sync.Mutex
	url string
}

var pac = &pacServer{}

// URL returns the address of the PAC, starting the server the first time.
func (s *pacServer) URL() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.url != "" {
		return s.url, nil
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", fmt.Errorf("could not open the PAC server: %w", err)
	}
	go func() {
		_ = http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/x-ns-proxy-autoconfig")
			w.Header().Set("Cache-Control", "no-store")
			fmt.Fprint(w, directPAC)
		}))
	}()
	s.url = fmt.Sprintf("http://%s/direct.pac", ln.Addr())
	return s.url, nil
}
