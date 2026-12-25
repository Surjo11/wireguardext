package main

// install.go — The host's "install" and "uninstall" subcommands.
//
// The host binary is self-installing: `wireguardext-host install` copies the
// binary itself to the user's data directory, generates the Native Messaging
// manifest and registers it in the detected browsers (files on Linux/macOS,
// HKCU registry on Windows). It does not require administrator rights.
//
// The extension ID is fixed (DefaultExtensionID) thanks to the public "key" in
// the extension manifest, so the installation needs no parameters. It can be
// overridden with --extension-id for development.
//
// Per-platform registration lives in install_unix.go / install_windows.go.

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
)

// DefaultExtensionID is the fixed ID of the WireGuardExt extension, set by the
// public "key" in extension/manifest.json. It is the same in the CWS and in
// unpacked loads, so the host manifest is generated with this ID baked in and
// the installer needs no parameters.
const DefaultExtensionID = "ngfheojelhaaceelejicpkdfagmhkoam"

// hostDescription is the description in the Native Messaging manifest.
const hostDescription = "WireGuardExt host: runs wireproxy in user space to route browser traffic through WireGuard."

// extIDRe validates a Chrome extension ID: 32 characters between 'a' and 'p'.
var extIDRe = regexp.MustCompile(`^[a-p]{32}$`)

// nmManifest is the Native Messaging manifest that the browser reads.
type nmManifest struct {
	Name           string   `json:"name"`
	Description    string   `json:"description"`
	Path           string   `json:"path"`
	Type           string   `json:"type"`
	AllowedOrigins []string `json:"allowed_origins"`
}

// hostBinaryName returns the name of the installed binary on this platform.
func hostBinaryName() string {
	if runtime.GOOS == "windows" {
		return "wireguardext-host.exe"
	}
	return "wireguardext-host"
}

// installDir is the user directory where the installed binary and its manifest
// live. On Windows it uses %LOCALAPPDATA%; on Unix it uses ~/.local/share
// (for continuity with earlier versions of the installer).
func installDir() (string, error) {
	if runtime.GOOS == "windows" {
		if base := os.Getenv("LOCALAPPDATA"); base != "" {
			return filepath.Join(base, "wireguardext"), nil
		}
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("could not determine the home directory: %w", err)
	}
	return filepath.Join(home, ".local", "share", "wireguardext"), nil
}

// manifestPathIn returns the manifest path inside dir.
func manifestPathIn(dir string) string {
	return filepath.Join(dir, NativeMessagingHost+".json")
}

// runInstall implements the "install" subcommand. Returns the exit code.
func runInstall(args []string) int {
	fs := flag.NewFlagSet("install", flag.ExitOnError)
	extID := fs.String("extension-id", DefaultExtensionID,
		"extension ID (32 characters a-p); defaults to the fixed WireGuardExt ID")
	fs.Usage = func() {
		fmt.Fprintln(os.Stderr, "Usage: wireguardext-host install [--extension-id ID]")
		fmt.Fprintln(os.Stderr, "")
		fmt.Fprintln(os.Stderr, "Installs the native host for the detected Chromium browsers.")
		fs.PrintDefaults()
	}
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if !extIDRe.MatchString(*extID) {
		fmt.Fprintln(os.Stderr, "Error: the extension ID must be 32 characters between a and p.")
		return 1
	}

	// 1. Locate the running binary (resolving symlinks).
	src, err := os.Executable()
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: could not locate the binary: %v\n", err)
		return 1
	}
	src, err = filepath.EvalSymlinks(src)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: could not resolve the binary: %v\n", err)
		return 1
	}

	// 2. Copy the binary to the installation directory.
	dir, err := installDir()
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		return 1
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		fmt.Fprintf(os.Stderr, "Error: could not create %s: %v\n", dir, err)
		return 1
	}
	dst := filepath.Join(dir, hostBinaryName())
	if err := copySelf(src, dst); err != nil {
		fmt.Fprintf(os.Stderr, "Error: could not install the binary: %v\n", err)
		return 1
	}

	// 3. macOS: remove the quarantine attribute. Binaries downloaded from the
	// Internet carry it, and Gatekeeper blocks them from running via Native
	// Messaging ("the developer cannot be verified").
	if runtime.GOOS == "darwin" {
		clearQuarantine(dst)
	}

	// 4. Generate the Native Messaging manifest with the real path and the ID.
	m := nmManifest{
		Name:        NativeMessagingHost,
		Description: hostDescription,
		Path:        dst,
		Type:        "stdio",
		AllowedOrigins: []string{
			"chrome-extension://" + *extID + "/",
		},
	}
	payload, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: could not serialize the manifest: %v\n", err)
		return 1
	}
	manifest := manifestPathIn(dir)
	if err := os.WriteFile(manifest, append(payload, '\n'), 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "Error: could not write %s: %v\n", manifest, err)
		return 1
	}

	// 5. Register the manifest in each detected browser.
	registered, err := registerBrowsers(manifest)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Warning: error registering in some browsers: %v\n", err)
	}

	fmt.Println()
	fmt.Println("✓ Installation complete.")
	fmt.Printf("  Binary:     %s\n", dst)
	fmt.Printf("  Manifest:   %s\n", manifest)
	for _, r := range registered {
		fmt.Printf("  Registered: %s\n", r)
	}
	if len(registered) == 0 {
		fmt.Println("  (No known browser was detected.)")
	}
	fmt.Println()
	fmt.Println("Reload the extension in chrome://extensions and WireGuardExt is ready to use.")
	fmt.Println("To uninstall: wireguardext-host uninstall")
	return 0
}

// runUninstall implements the "uninstall" subcommand. Returns the exit code.
func runUninstall(args []string) int {
	fs := flag.NewFlagSet("uninstall", flag.ExitOnError)
	fs.Usage = func() {
		fmt.Fprintln(os.Stderr, "Usage: wireguardext-host uninstall")
		fmt.Fprintln(os.Stderr, "")
		fmt.Fprintln(os.Stderr, "Removes the host's browser registration and the installed binary.")
	}
	if err := fs.Parse(args); err != nil {
		return 2
	}

	// 1. Remove the registration from all (candidate) browsers.
	unregisterBrowsers()

	// 2. Delete the installed binary and manifest.
	dir, err := installDir()
	if err == nil {
		for _, p := range []string{filepath.Join(dir, hostBinaryName()), manifestPathIn(dir)} {
			if err := os.Remove(p); err == nil {
				fmt.Printf("Removed: %s\n", p)
			} else if !os.IsNotExist(err) {
				fmt.Fprintf(os.Stderr, "Warning: could not remove %s: %v\n", p, err)
			}
		}
		// Remove the directory only if it is now empty.
		if entries, err := os.ReadDir(dir); err == nil && len(entries) == 0 {
			os.Remove(dir)
		}
	}

	fmt.Println()
	fmt.Println("✓ Uninstall complete.")
	fmt.Println("Reload the extension in chrome://extensions so that it stops trying to connect.")
	return 0
}

// copySelf copies the running binary to dst. If they are already the same path
// (the user is running the installed copy), there is nothing to copy.
func copySelf(src, dst string) error {
	if ss, err := os.Stat(src); err == nil {
		if ds, err := os.Stat(dst); err == nil && os.SameFile(ss, ds) {
			fmt.Println("The binary is already installed in its final location; no need to copy it.")
			return nil
		}
	}

	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o755)
	if err != nil {
		return fmt.Errorf("%w (is a VPN connection active? Close it and try again)", err)
	}
	defer out.Close()

	if _, err := io.Copy(out, in); err != nil {
		return err
	}
	return out.Close()
}

// clearQuarantine removes the macOS extended attributes from the installed
// binary (best effort: if xattr fails or there are no attributes, ignore it).
func clearQuarantine(path string) {
	_ = exec.Command("xattr", "-d", "com.apple.quarantine", path).Run()
	_ = exec.Command("xattr", "-cr", path).Run()
}

// printUsage shows the command-line help.
func printUsage() {
	fmt.Fprint(os.Stderr, `wireguardext-host — WireGuardExt native messaging host

Usage:
  wireguardext-host                 run as a Native Messaging host (launched by the browser)
  wireguardext-host install         install the host for the detected Chromium browsers
  wireguardext-host uninstall       uninstall the host
  wireguardext-host version         show the version

install options:
  --extension-id ID   extension ID (defaults to the fixed WireGuardExt ID)
`)
}
