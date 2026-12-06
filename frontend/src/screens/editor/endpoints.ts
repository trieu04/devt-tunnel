/** Splits "host:port" as the forward fields show it; "[v6]:port" keeps its brackets. */
export function splitEndpoint(value: string): [string, string] {
  const bracketed = value.match(/^(\[[^\]]+\]):(.*)$/);
  if (bracketed) return [bracketed[1], bracketed[2]];
  const separator = value.lastIndexOf(":");
  if (separator < 0) return ["", value];
  return [value.slice(0, separator), value.slice(separator + 1)];
}

export function joinEndpoint(host: string, port: string): string {
  return host ? `${host}:${port}` : port;
}

/**
 * Reads what was typed or pasted into a host field when it also names a port:
 * "db:5432", "[::1]:8080", "http://localhost:3000/app". A bare IPv6 address has
 * colons but no port, so it is left alone. Returns null when there is no port to move.
 */
export function parseHostPort(value: string): { host: string; port: string } | null {
  const text = value.trim();
  const url = text.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i);
  if (url) {
    const scheme = text.slice(0, text.indexOf(":")).toLowerCase();
    const parsed = parseHostPort(url[1].replace(/^[^@]*@/, ""));
    if (parsed) return parsed;
    const fallback = scheme === "https" ? "443" : scheme === "http" ? "80" : "";
    return fallback ? { host: url[1].replace(/^[^@]*@/, ""), port: fallback } : null;
  }
  const bracketed = text.match(/^(\[[^\]]+\]):(\d*)$/);
  if (bracketed) return { host: bracketed[1], port: bracketed[2] };
  const parts = text.split(":");
  if (parts.length !== 2 || !/^\d*$/.test(parts[1])) return null;
  return { host: parts[0], port: parts[1] };
}

/** ProxyJump holds the hops in order, comma separated: "bastion,deploy@inner:2222". */
export function splitJumps(value: string | undefined): string[] {
  if (!value || value.trim().toLowerCase() === "none") return [];
  return value.split(",").map((hop) => hop.trim());
}

export function joinJumps(hops: string[]): string {
  return hops
    .map((hop) => hop.trim())
    .filter(Boolean)
    .join(",");
}
