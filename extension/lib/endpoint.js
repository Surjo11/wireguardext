// endpoint.js — Utilidades para el Endpoint de un perfil.

/** Devuelve el host de "host:puerto" o "[ipv6]:puerto". */
export function endpointHost(endpoint) {
  return (endpoint ?? "").replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1");
}
