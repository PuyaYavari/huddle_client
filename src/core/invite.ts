// The invite message the owner sends (client 0004 "Design"): one text that holds the download
// link, the host and the code, so a new developer installs from it and pastes it into setup.
// Plain code, no Node imports: the window uses it too.

/** The host part of a ws:// address or a bare "name:port" → "name:port" (port kept only if not the default). */
export function hostPart(address: string): string {
  const s = address.replace(/^wss?:\/\//i, "").replace(/\/ws\/?$/i, "");
  return s.replace(/:7420$/, "");
}

export function inviteMessage(address: string, code: string, expiresAt: string): string {
  const host = hostPart(address);
  const until = new Date(expiresAt).toLocaleString();
  return `Join Huddle: install it from http://${host.includes(":") ? host : `${host}:7420`}/download, then start Huddle and paste this whole message.\nHost: ${host} · Code: ${code} (single use, until ${until})`;
}

/** Host and code from a pasted invite message (or "host code"), or null. */
export function parseInvite(text: string): { host: string; code: string } | null {
  const host = /Host:\s*([^\s·]+)/i.exec(text)?.[1];
  const code = /Code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i.exec(text)?.[1];
  if (host && code) return { host, code: code.toUpperCase() };
  const bare = /^\s*(\S+)\s+([A-Z0-9]{4}-[A-Z0-9]{4})\s*$/i.exec(text);
  return bare ? { host: bare[1]!, code: bare[2]!.toUpperCase() } : null;
}
