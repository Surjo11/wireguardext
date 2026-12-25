//go:build !windows

package main

// install_unix.go — Registration of the Native Messaging manifest on Linux/macOS.
//
// Each Chromium browser looks for the manifest in
//   Linux:  ~/.config/<browser>/NativeMessagingHosts/com.wireguardext.host.json
//   macOS:  ~/Library/Application Support/<browser>/NativeMessagingHosts/com.wireguardext.host.json
// It is registered only in browsers whose base directories exist.

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
)

// nmCandidateDirs returns the full NativeMessagingHosts paths of the known
// browsers (order does not matter; the first one is Chrome).
func nmCandidateDirs() []string {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}

	var base string
	var rel []string
	if runtime.GOOS == "darwin" {
		base = filepath.Join(home, "Library", "Application Support")
		rel = []string{
			"Google/Chrome/NativeMessagingHosts",
			"Chromium/NativeMessagingHosts",
			"Google/Chrome Beta/NativeMessagingHosts",
			"Microsoft Edge/NativeMessagingHosts",
			"BraveSoftware/Brave-Browser/NativeMessagingHosts",
			"Vivaldi/NativeMessagingHosts",
		}
	} else {
		base = filepath.Join(home, ".config")
		rel = []string{
			"google-chrome/NativeMessagingHosts",
			"chromium/NativeMessagingHosts",
			"google-chrome-beta/NativeMessagingHosts",
			"microsoft-edge/NativeMessagingHosts",
			"BraveSoftware/Brave-Browser/NativeMessagingHosts",
			"vivaldi/NativeMessagingHosts",
		}
	}

	dirs := make([]string, 0, len(rel))
	for _, r := range rel {
		dirs = append(dirs, filepath.Join(base, r))
	}
	return dirs
}

// registerBrowsers copies the manifest to the NativeMessagingHosts folder of each
// installed browser (whose base directory exists). If it detects none, it uses
// Chrome's default path. Returns the paths written.
func registerBrowsers(manifest string) ([]string, error) {
	data, err := os.ReadFile(manifest)
	if err != nil {
		return nil, err
	}

	candidates := nmCandidateDirs()
	var registered []string
	for _, dir := range candidates {
		// Register only if the browser appears to be installed (its base dir exists).
		if _, err := os.Stat(filepath.Dir(dir)); err != nil {
			continue
		}
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return registered, fmt.Errorf("could not create %s: %w", dir, err)
		}
		dst := filepath.Join(dir, NativeMessagingHost+".json")
		if err := os.WriteFile(dst, data, 0o644); err != nil {
			return registered, fmt.Errorf("could not write %s: %w", dst, err)
		}
		registered = append(registered, dst)
	}

	// No known browser: leave the manifest in Chrome's default path so that the
	// user can move it if they use another one.
	if len(registered) == 0 && len(candidates) > 0 {
		dir := candidates[0]
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("could not create %s: %w", dir, err)
		}
		dst := filepath.Join(dir, NativeMessagingHost+".json")
		if err := os.WriteFile(dst, data, 0o644); err != nil {
			return nil, fmt.Errorf("could not write %s: %w", dst, err)
		}
		registered = append(registered, dst)
	}
	return registered, nil
}

// unregisterBrowsers removes the manifest from all candidate paths (ignores the
// ones that do not exist).
func unregisterBrowsers() {
	for _, dir := range nmCandidateDirs() {
		p := filepath.Join(dir, NativeMessagingHost+".json")
		if err := os.Remove(p); err == nil {
			fmt.Printf("Removed: %s\n", p)
		}
	}
}
