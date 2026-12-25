//go:build windows

package main

// install_windows.go — Registration of the Native Messaging manifest on Windows.
//
// Chrome and Edge look for the host in the user registry (HKCU, no administrator
// rights required):
//   HKCU\SOFTWARE\<Browser>\NativeMessagingHosts\com.wireguardext.host
// whose default value is the path to the JSON manifest.

import (
	"fmt"

	"golang.org/x/sys/windows/registry"
)

// nmRegistryBrowsers are the NativeMessagingHosts HKCU keys per browser.
var nmRegistryBrowsers = []string{
	`SOFTWARE\Google\Chrome\NativeMessagingHosts`,
	`SOFTWARE\Microsoft\Edge\NativeMessagingHosts`,
}

// registerBrowsers sets the default value of each browser's registry key to the
// manifest path. Returns the registered keys.
func registerBrowsers(manifest string) ([]string, error) {
	var registered []string
	var firstErr error
	for _, browser := range nmRegistryBrowsers {
		keyPath := browser + `\` + NativeMessagingHost
		k, _, err := registry.CreateKey(registry.CURRENT_USER, keyPath, registry.SET_VALUE)
		if err != nil {
			if firstErr == nil {
				firstErr = fmt.Errorf("could not open %s: %w", keyPath, err)
			}
			continue
		}
		if err := k.SetStringValue("", manifest); err != nil {
			k.Close()
			if firstErr == nil {
				firstErr = fmt.Errorf("could not write %s: %w", keyPath, err)
			}
			continue
		}
		k.Close()
		registered = append(registered, `HKCU\`+keyPath)
	}
	return registered, firstErr
}

// unregisterBrowsers deletes the default value of the registry keys (ignores the
// ones that do not exist).
func unregisterBrowsers() {
	for _, browser := range nmRegistryBrowsers {
		keyPath := browser + `\` + NativeMessagingHost
		k, err := registry.OpenKey(registry.CURRENT_USER, keyPath, registry.SET_VALUE)
		if err != nil {
			continue
		}
		_ = k.DeleteValue("")
		k.Close()
		fmt.Printf("Removed: HKCU\\%s\n", keyPath)
	}
}
