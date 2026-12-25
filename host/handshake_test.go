package main

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net"
	"net/netip"
	"testing"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

func newKey(t *testing.T) *ecdh.PrivateKey {
	t.Helper()
	key, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return key
}

func freeUDPPort(t *testing.T) int {
	t.Helper()
	c, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	return c.LocalAddr().(*net.UDPAddr).Port
}

func startClient(t *testing.T, client, server *ecdh.PrivateKey, port int) *wireproxyManager {
	t.Helper()
	m := &wireproxyManager{}
	// Own port, to avoid clashing with a host in use on the same machine.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	socksPort := ln.Addr().(*net.TCPAddr).Port
	ln.Close()
	_, err = m.Start(&Profile{
		Interface: InterfaceConfig{PrivateKey: base64.StdEncoding.EncodeToString(client.Bytes()), Address: "10.9.0.2/32"},
		Peer:      PeerConfig{PublicKey: base64.StdEncoding.EncodeToString(server.PublicKey().Bytes()), Endpoint: fmt.Sprintf("127.0.0.1:%d", port)},
	}, socksPort)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(m.Stop)
	return m
}

func TestHandshakeDoneWhenServerAnswers(t *testing.T) {
	client, server, port := newKey(t), newKey(t), freeUDPPort(t)
	tun, _, err := netstack.CreateNetTUN([]netip.Addr{netip.MustParseAddr("10.9.0.1")}, nil, 1400)
	if err != nil {
		t.Fatal(err)
	}
	dev := device.NewDevice(tun, conn.NewDefaultBind(), device.NewLogger(device.LogLevelSilent, ""))
	defer dev.Close()
	if err := dev.IpcSet(fmt.Sprintf("private_key=%s\nlisten_port=%d\npublic_key=%s\nallowed_ip=10.9.0.2/32\n",
		hex.EncodeToString(server.Bytes()), port, hex.EncodeToString(client.PublicKey().Bytes()))); err != nil {
		t.Fatal(err)
	}
	if err := dev.Up(); err != nil {
		t.Fatal(err)
	}

	m := startClient(t, client, server, port)
	for deadline := time.Now().Add(8 * time.Second); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		if m.Handshake() == "done" {
			m.Stop()
			if got := m.Handshake(); got != "" {
				t.Fatalf("Handshake after Stop = %q", got)
			}
			return
		}
	}
	t.Fatal("the handshake did not complete")
}

func TestHandshakePendingWhenServerIsSilent(t *testing.T) {
	m := startClient(t, newKey(t), newKey(t), freeUDPPort(t))
	time.Sleep(300 * time.Millisecond)
	if got := m.Handshake(); got != "pending" {
		t.Fatalf("Handshake = %q; expected pending", got)
	}
}
