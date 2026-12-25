#!/usr/bin/env python3
# smoke-test.py — Smoke test for the native messaging host.
#
# Builds the host, starts the binary, sends it messages over stdin (Native
# Messaging protocol: 4 little-endian length bytes + JSON payload) and checks
# that the responses are the expected ones. It does not need a real WireGuard
# server: it only validates the protocol and the error paths.
#
# Usage:
#   python3 build/smoke-test.py [path/to/binary]
#
# If no binary is given, it is built with `go build` in host/ and left in tmp.
#
# Output: prints "OK" and exits 0 if everything passes; prints the failure and exits !=0.

import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def build_binary():
    """Builds the host in a temporary directory and returns its path."""
    out = os.path.join(tempfile.mkdtemp(), "wireguardext-host")
    subprocess.run(
        ["go", "build", "-o", out, "."],
        cwd=os.path.join(ROOT, "host"),
        check=True,
    )
    return out


def encode(msg):
    payload = json.dumps(msg).encode("utf-8")
    return struct.pack("<I", len(payload)) + payload


def read_one(proc):
    size_bytes = proc.stdout.read(4)
    if not size_bytes:
        return None
    size = struct.unpack("<I", size_bytes)[0]
    if size == 0:
        return None
    return json.loads(proc.stdout.read(size).decode("utf-8"))


def assert_eq(actual, expected, label):
    if actual != expected:
        print(f"FAIL {label}")
        print(f"  expected: {expected}")
        print(f"  actual:   {actual}")
        sys.exit(1)
    print(f"  ok  {label}: {actual}")


def main():
    binary = sys.argv[1] if len(sys.argv) > 1 else build_binary()
    if not os.path.exists(binary):
        print(f"FAIL: binary {binary} does not exist")
        sys.exit(1)

    print(f"Testing host: {binary}")
    proc = subprocess.Popen(
        [binary, "chrome-extension://ngfheojelhaaceelejicpkdfagmhkoam/", "--parent-window=0"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    try:
        # 1. ping -> pong
        proc.stdin.write(encode({"command": "ping"}))
        proc.stdin.flush()
        resp = read_one(proc)
        assert resp.get("type") == "pong", f"expected pong, got {resp}"
        assert "version" in resp, f"expected version field, got {resp}"
        print(f"  ok  ping -> pong v{resp['version']}")

        # 2. status (no tunnel) -> running false
        proc.stdin.write(encode({"command": "status"}))
        proc.stdin.flush()
        resp = read_one(proc)
        assert resp.get("type") == "status", f"expected status, got {resp}"
        assert resp.get("running") in (False, None), f"expected running False, got {resp}"
        print(f"  ok  status without tunnel: running={resp.get('running')}")

        # 3. start without profile -> error missing_profile
        proc.stdin.write(encode({"command": "start"}))
        proc.stdin.flush()
        resp = read_one(proc)
        assert resp.get("type") == "error", f"expected error, got {resp}"
        assert resp.get("code") == "missing_profile", f"expected code missing_profile, got {resp}"
        print(f"  ok  start without profile -> {resp['code']}")

        # 4. start with invalid profile -> error start_failed
        proc.stdin.write(
            encode({"command": "start", "profile": {"id": "x", "name": "bad", "interface": {}, "peer": {}}})
        )
        proc.stdin.flush()
        resp = read_one(proc)
        assert resp.get("type") == "error", f"expected error, got {resp}"
        assert resp.get("code") == "start_failed", f"expected code start_failed, got {resp}"
        print(f"  ok  start with invalid profile -> {resp['code']} ({resp.get('message')})")

        # 5. unknown command -> error unknown_command
        proc.stdin.write(encode({"command": "foobar"}))
        proc.stdin.flush()
        resp = read_one(proc)
        assert resp.get("type") == "error", f"expected error, got {resp}"
        assert resp.get("code") == "unknown_command", f"expected code unknown_command, got {resp}"
        print(f"  ok  unknown command -> {resp['code']}")

        # 6. stop without tunnel -> stopped (idempotent)
        proc.stdin.write(encode({"command": "stop"}))
        proc.stdin.flush()
        resp = read_one(proc)
        assert resp.get("type") == "stopped", f"expected stopped, got {resp}"
        print(f"  ok  stop without tunnel -> stopped (idempotent)")

    finally:
        proc.stdin.close()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            print("FAIL: the host did not exit after closing stdin")
            sys.exit(1)

    print("OK: smoke test passed")


if __name__ == "__main__":
    main()
