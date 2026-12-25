package main

import (
	"fmt"
	"net"
	"net/http"
	"sync"
)

// pac.go — PAC de "conexión normal" que caduca al cerrar el navegador.
//
// Con "bloquear hasta conectar" activado, la extensión necesita que el navegador
// vaya directo ahora pero que arranque bloqueado la próxima vez. La configuración
// de proxy persiste y no hay ninguna que dure solo una sesión, así que apunta a
// este PAC en modo obligatorio: mientras el host vive responde DIRECT, y al
// reabrir el navegador el host no está y Chrome no deja salir nada.

const directPAC = `function FindProxyForURL(url, host) { return "DIRECT"; }`

type pacServer struct {
	mu  sync.Mutex
	url string
}

var pac = &pacServer{}

// URL devuelve la dirección del PAC, arrancando el servidor la primera vez.
func (s *pacServer) URL() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.url != "" {
		return s.url, nil
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", fmt.Errorf("no se pudo abrir el servidor PAC: %w", err)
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
