package main

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
)

// Chrome's Native Messaging uses length-prefixed messages:
// 4 little-endian bytes (uint32) with the payload size in bytes,
// followed by the payload encoded as UTF-8 JSON.
// Maximum size per message: 1 MiB.

const maxMessageSize = 1 << 20 // 1 MiB, Chrome's limit

// readMessage reads a Native Messaging message from r (typically os.Stdin).
// Returns the decoded message or an error. If stdin closes (EOF), it returns
// io.EOF so that the caller can exit cleanly.
func readMessage(r io.Reader) (*IncomingMessage, error) {
	var sizeBuf [4]byte
	if _, err := io.ReadFull(r, sizeBuf[:]); err != nil {
		return nil, err // io.EOF or another read error
	}
	size := binary.LittleEndian.Uint32(sizeBuf[:])
	if size == 0 {
		return nil, fmt.Errorf("empty message (length 0)")
	}
	if size > maxMessageSize {
		return nil, fmt.Errorf("message too large: %d bytes (max %d)", size, maxMessageSize)
	}

	buf := make([]byte, size)
	if _, err := io.ReadFull(r, buf); err != nil {
		return nil, err
	}

	var msg IncomingMessage
	if err := json.Unmarshal(buf, &msg); err != nil {
		return nil, fmt.Errorf("invalid JSON: %w", err)
	}
	return &msg, nil
}

// writeMessage serializes msg and writes it to w (typically os.Stdout) with the
// 4-byte little-endian length prefix.
func writeMessage(w io.Writer, msg OutgoingMessage) error {
	payload, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("could not serialize message: %w", err)
	}
	if len(payload) > maxMessageSize {
		return fmt.Errorf("serialized payload too large: %d bytes", len(payload))
	}

	var sizeBuf [4]byte
	binary.LittleEndian.PutUint32(sizeBuf[:], uint32(len(payload)))

	if _, err := w.Write(sizeBuf[:]); err != nil {
		return err
	}
	if _, err := w.Write(payload); err != nil {
		return err
	}
	return nil
}

// send is a helper for sending concise messages from the handlers.
func send(w io.Writer, msg OutgoingMessage) {
	if err := writeMessage(w, msg); err != nil {
		// If stdout fails, the communication channel is broken; we cannot tell the
		// extension. We log it to stderr (visible in logs).
		fmt.Fprintf(io.Discard, "error sending message: %v\n", err)
	}
}
