package main

import (
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net"
	"net/netip"
	"strings"
	"sync"

	socks5 "github.com/things-go/go-socks5"
	wp "github.com/windtf/wireproxy"
	"golang.zx2c4.com/wireguard/device"
)

// wireproxyManager controls the life cycle of a single wireproxy tunnel.
// Only one can be active at a time (design decision: one active VPN).
// It is safe for concurrent use.
type wireproxyManager struct {
	mu        sync.Mutex
	vt        *wp.VirtualTun // active tunnel, or nil if there is none
	active    *Profile       // profile in use, or nil
	socksLn   net.Listener   // SOCKS5 listener (we create it ourselves so we can close it)
	socksPort int            // SOCKS5 listening port
}

var manager = &wireproxyManager{}

// Start starts wireproxy with the given profile and a SOCKS5 listener on 127.0.0.1.
// socksPort=0 means "assign a port automatically". Returns the actual port.
// If a tunnel is already active, it is stopped first (two never coexist).
func (m *wireproxyManager) Start(p *Profile, socksPort int) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.vt != nil {
		m.stopLocked()
	}

	conf, err := buildConfiguration(p, socksPort)
	if err != nil {
		return 0, fmt.Errorf("invalid configuration: %w", err)
	}

	// Create the TCP listener ourselves so that Stop can close it (wireproxy would
	// use ListenAndServe, which does not expose the listener and calls log.Fatal on failure).
	if socksPort == 0 {
		socksPort = defaultSocksPort
	}
	addr := fmt.Sprintf("127.0.0.1:%d", socksPort)
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return 0, fmt.Errorf("could not open SOCKS5 on %s: %w", addr, err)
	}
	realPort := ln.Addr().(*net.TCPAddr).Port

	// Start the WireGuard tunnel (userspace, via wireproxy as a library).
	// LogLevel -1 = no verbose logs.
	vt, err := wp.StartWireguard(conf, -1)
	if err != nil {
		ln.Close()
		return 0, fmt.Errorf("could not start wireguard: %w", err)
	}

	// Build the SOCKS5 server the same way wireproxy does internally, but serving
	// on OUR listener.
	server := buildSocks5Server(p, vt)
	go func() {
		_ = server.Serve(ln) // returns an error when the listener closes; ignored
	}()

	// WireGuard does not negotiate until there is traffic. Force the first handshake
	// so that Handshake() can confirm that the server responds.
	requestHandshake(vt.Dev, conf.Device.Peers[0].PublicKey)

	m.vt = vt
	m.active = p
	m.socksLn = ln
	m.socksPort = realPort
	return realPort, nil
}

// buildSocks5Server replicates the configuration that wireproxy applies in
// Socks5Config.SpawnRoutine, but on our own server, which uses the VirtualTun's
// netstack for dialing and DNS resolution through the tunnel.
func buildSocks5Server(p *Profile, vt *wp.VirtualTun) *socks5.Server {
	var authMethods []socks5.Authenticator
	// Optional credentials support (not exposed in the UI yet, but we leave the
	// hook for the future).
	authMethods = append(authMethods, socks5.NoAuthAuthenticator{})
	return socks5.NewServer(
		socks5.WithDial(vt.Tnet.DialContext),
		socks5.WithResolver(vt),
		socks5.WithAuthMethods(authMethods),
	)
}

// Stop stops the active tunnel, if any. Idempotent.
func (m *wireproxyManager) Stop() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.stopLocked()
}

func (m *wireproxyManager) stopLocked() {
	if m.vt == nil {
		return
	}
	// 1. Close the SOCKS5 listener (stops accepting browser connections).
	if m.socksLn != nil {
		m.socksLn.Close()
	}
	// 2. Close the WireGuard device (closes UDP binds, stops goroutines).
	if m.vt.Dev != nil {
		m.vt.Dev.Close()
	}
	m.vt = nil
	m.active = nil
	m.socksLn = nil
	m.socksPort = 0
}

// Status returns the current state of the tunnel.
func (m *wireproxyManager) Status() (running bool, socksPort int, profileName string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.vt != nil, m.socksPort, profileNameOf(m.active)
}

// Handshake reports whether the WireGuard server has responded yet: "done" if a
// negotiation has completed, "pending" if not yet, "" if there is no tunnel.
func (m *wireproxyManager) Handshake() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.vt == nil {
		return ""
	}
	state, err := m.vt.Dev.IpcGet()
	if err != nil {
		return "pending"
	}
	for _, line := range strings.Split(state, "\n") {
		if secs, ok := strings.CutPrefix(line, "last_handshake_time_sec="); ok && secs != "0" {
			return "done"
		}
	}
	return "pending"
}

// requestHandshake starts the negotiation with the peer without waiting for
// traffic. It is best effort: wireguard-go retries on its own every 5 s.
func requestHandshake(dev *device.Device, publicKeyHex string) {
	var key device.NoisePublicKey
	if err := key.FromHex(publicKeyHex); err != nil {
		return
	}
	if peer := dev.LookupPeer(key); peer != nil {
		_ = peer.SendHandshakeInitiation(false)
	}
}

func profileNameOf(p *Profile) string {
	if p == nil {
		return ""
	}
	return p.Name
}

// defaultSocksPort is the default SOCKS5 port if the caller asks for auto (0).
const defaultSocksPort = 8869

// buildConfiguration builds wireproxy's Configuration struct from a Profile, in
// memory, without writing files.
func buildConfiguration(p *Profile, socksPort int) (*wp.Configuration, error) {
	if p == nil {
		return nil, fmt.Errorf("empty profile")
	}

	// --- Interface (DeviceConfig) ---
	if p.Interface.PrivateKey == "" {
		return nil, fmt.Errorf("missing PrivateKey")
	}
	if p.Interface.Address == "" {
		return nil, fmt.Errorf("missing Address")
	}

	// The keys in the .conf (and in our UI) come in base64, but WireGuard's UAPI
	// IPC interface expects hex (private_key=… in wireproxy.CreateIPCRequest).
	// They must be converted, just as wireproxy does when reading a .conf
	// (config.go::encodeBase64ToHex).
	secretHex, err := base64KeyToHex(p.Interface.PrivateKey, "PrivateKey")
	if err != nil {
		return nil, err
	}

	addrs, err := p.toWireguardDeviceAddresses()
	if err != nil {
		return nil, fmt.Errorf("invalid Address %q: %w", p.Interface.Address, err)
	}

	mtu := p.Interface.MTU
	if mtu == 0 {
		mtu = 1400 // wireproxy's default
	}

	var dnsAddrs []netip.Addr
	if p.Interface.DNS != "" {
		dns, err := netip.ParseAddr(p.Interface.DNS)
		if err != nil {
			return nil, fmt.Errorf("invalid DNS %q: %w", p.Interface.DNS, err)
		}
		dnsAddrs = []netip.Addr{dns}
	}

	// --- Peer ---
	if p.Peer.PublicKey == "" {
		return nil, fmt.Errorf("missing peer PublicKey")
	}
	if p.Peer.Endpoint == "" {
		return nil, fmt.Errorf("missing peer Endpoint")
	}

	publicHex, err := base64KeyToHex(p.Peer.PublicKey, "PublicKey")
	if err != nil {
		return nil, err
	}
	// PreSharedKey is optional; if absent, wireproxy requires the "all zeros"
	// value in hex (it normalizes it in config.go::ParsePeer).
	presharedHex := "0000000000000000000000000000000000000000000000000000000000000000"
	if p.Peer.PresharedKey != "" {
		presharedHex, err = base64KeyToHex(p.Peer.PresharedKey, "PreSharedKey")
		if err != nil {
			return nil, err
		}
	}

	allowedStr := p.Peer.AllowedIPs
	if strings.TrimSpace(allowedStr) == "" {
		allowedStr = "0.0.0.0/0"
	}
	var allowedPrefixes []netip.Prefix
	for _, entry := range strings.Split(allowedStr, ",") {
		entry = strings.TrimSpace(entry)
		prefix, err := netip.ParsePrefix(entry)
		if err != nil {
			return nil, fmt.Errorf("invalid AllowedIPs %q: %w", entry, err)
		}
		allowedPrefixes = append(allowedPrefixes, prefix)
	}

	// The endpoint can be "host:port" with host as an IP or a DNS name.
	// wireguard-go (via IpcSet) only accepts "IP:port", so we resolve the hostname
	// here. This is what wireproxy does when reading a .conf
	// (config.go::resolveIPPAndPort). It is resolved once, when connecting; it is
	// neither cached nor renewed (WireGuard already refreshes the endpoint address
	// as it talks to the peer).
	endpoint, err := resolveHostPort(p.Peer.Endpoint)
	if err != nil {
		return nil, fmt.Errorf("could not resolve Endpoint %q: %w", p.Peer.Endpoint, err)
	}

	peer := wp.PeerConfig{
		PublicKey:    publicHex,
		PreSharedKey: presharedHex,
		Endpoint:     strPtr(endpoint),
		KeepAlive:    p.Peer.PersistentKeepalive,
		AllowedIPs:   allowedPrefixes,
	}

	deviceConf := &wp.DeviceConfig{
		SecretKey: secretHex,
		Endpoint:  addrs,
		Peers:     []wp.PeerConfig{peer},
		DNS:       dnsAddrs,
		MTU:       mtu,
	}

	// We do not use wireproxy's Routines (we manage them ourselves so we can close them).
	// We need a valid ResolveConfig for StartWireguard.
	resolveStrategy := "ipv6"
	for _, addr := range addrs {
		if addr.Is4() {
			resolveStrategy = "ipv4"
			break
		}
	}
	resolve := &wp.ResolveConfig{ResolveStrategy: resolveStrategy}

	return &wp.Configuration{
		Device:   deviceConf,
		Routines: nil,
		Resolve:  resolve,
	}, nil
}

func strPtr(s string) *string { return &s }

// base64KeyToHex decodes a base64 WireGuard key (44 characters, 32 bytes) and
// returns it in hexadecimal, the format required by WireGuard's UAPI IPC.
// fieldName is only used for the error message.
func base64KeyToHex(b64, fieldName string) (string, error) {
	decoded, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return "", fmt.Errorf("%s is not valid base64: %w", fieldName, err)
	}
	if len(decoded) != 32 {
		return "", fmt.Errorf("%s must be 32 bytes after decoding base64 (got %d)", fieldName, len(decoded))
	}
	return hex.EncodeToString(decoded), nil
}

// resolveHostPort normalizes a "host:port" endpoint to "IP:port", resolving the
// hostname via DNS if necessary.
//
// wireguard-go only accepts IPs in the peer endpoint (not names), so every
// endpoint with a hostname must be resolved before passing it on.
//
// Behavior:
//   - If host is already an IP (v4 or v6), it is returned unchanged.
//   - If it is a DNS name, it is resolved to an IP with net.ResolveIPAddr.
//   - The [ipv6]:port syntax is supported.
//
// Equivalent to wireproxy's config.go::resolveIPPAndPort.
func resolveHostPort(addr string) (string, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return "", err
	}
	// Fast path: if it is already a literal IP, JoinHostPort leaves it as is.
	if net.ParseIP(host) != nil {
		return net.JoinHostPort(host, port), nil
	}
	// Resolve the DNS name.
	ipAddr, err := net.ResolveIPAddr("ip", host)
	if err != nil {
		return "", err
	}
	return net.JoinHostPort(ipAddr.String(), port), nil
}
