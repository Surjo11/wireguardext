// endpoint.js — Utilities for a profile's Endpoint.

/** Returns the host from "host:port" or "[ipv6]:port". */
export function endpointHost(endpoint) {
  return (endpoint ?? "").replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1");
}
