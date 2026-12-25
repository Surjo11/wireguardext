package main

import (
	"fmt"
	"os"
	"strings"
)

// main is the entry point of the native messaging host.
//
// With arguments, it runs administration subcommands of the binary itself
// (install / uninstall / version / help — see install.go). Chrome passes the
// extension's origin and, on Windows, also the window identifier. With that
// origin or without arguments, it talks to the extension over stdin/stdout using
// Chrome's Native Messaging protocol (JSON messages with a 4-byte length
// prefix). All diagnostic logging goes to stderr, which Chrome captures in its
// internal log.
//
// Host loop:
//  1. Read a message from stdin (blocking).
//  2. Dispatch according to Command.
//  3. Send response(s) to stdout.
//  4. Repeat until EOF on stdin (the extension closed the port or the browser closed).
func main() {
	if len(os.Args) > 1 && !strings.HasPrefix(os.Args[1], "chrome-extension://") {
		switch os.Args[1] {
		case "install":
			os.Exit(runInstall(os.Args[2:]))
		case "uninstall":
			os.Exit(runUninstall(os.Args[2:]))
		case "version", "--version", "-version":
			fmt.Println("wireguardext-host " + HostVersion)
			return
		case "help", "--help", "-h":
			printUsage()
			return
		}
		fmt.Fprintf(os.Stderr, "Unknown argument: %q\n\n", os.Args[1])
		printUsage()
		os.Exit(2)
	}

	for {
		msg, err := readMessage(os.Stdin)
		if err != nil {
			// EOF or read error: the host exits. wireproxy, if active, shuts down
			// with the process.
			return
		}
		handle(msg)
	}
}

// handle dispatches an incoming message to its handler.
func handle(msg *IncomingMessage) {
	switch msg.Command {
	case "ping":
		send(os.Stdout, OutgoingMessage{Type: "pong", Version: HostVersion})

	case "start":
		handleStart(msg)

	case "stop":
		manager.Stop()
		send(os.Stdout, OutgoingMessage{Type: "stopped"})

	case "status":
		running, port, name := manager.Status()
		send(os.Stdout, OutgoingMessage{
			Type:        "status",
			Running:     running,
			SocksPort:   port,
			ProfileName: name,
			Handshake:   manager.Handshake(),
		})

	case "directPac":
		url, err := pac.URL()
		if err != nil {
			send(os.Stdout, OutgoingMessage{Type: "error", Code: "pac_failed", Message: err.Error()})
			return
		}
		send(os.Stdout, OutgoingMessage{Type: "pac", URL: url})

	default:
		send(os.Stdout, OutgoingMessage{
			Type:    "error",
			Code:    "unknown_command",
			Message: "unknown command: " + msg.Command,
		})
	}
}

// handleStart starts wireproxy with the profile in the message and responds.
func handleStart(msg *IncomingMessage) {
	if msg.Profile == nil {
		send(os.Stdout, OutgoingMessage{
			Type:    "error",
			Code:    "missing_profile",
			Message: "the start command requires a profile",
		})
		return
	}

	port, err := manager.Start(msg.Profile, msg.SocksPort)
	if err != nil {
		send(os.Stdout, OutgoingMessage{
			Type:    "error",
			Code:    "start_failed",
			Message: err.Error(),
		})
		return
	}

	send(os.Stdout, OutgoingMessage{
		Type:      "started",
		SocksPort: port,
	})
}
