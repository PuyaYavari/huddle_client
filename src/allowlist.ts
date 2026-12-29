// Named commands the developer always allows, per host (product decision 6): the name with the
// exact command text allowed, so a changed command asks again (host 0004 decision 8).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "./config.js";

type Allowed = Record<string, Record<string, string>>;

const file = () => join(configDir(), "allowed.json");

function load(): Allowed {
  return existsSync(file()) ? (JSON.parse(readFileSync(file(), "utf8")) as Allowed) : {};
}

export function isAllowed(host: string, name: string | undefined, run: string): boolean {
  return name !== undefined && load()[host]?.[name] === run;
}

export function allow(host: string, name: string, run: string): void {
  const all = load();
  (all[host] ??= {})[name] = run;
  mkdirSync(configDir(), { recursive: true });
  writeFileSync(file(), JSON.stringify(all, null, 2));
}

/** Allowed before with a different text: the developer is told why it asks again. */
export function changedSinceAllowed(host: string, name: string | undefined, run: string): string | null {
  if (name === undefined) return null;
  const before = load()[host]?.[name];
  return before !== undefined && before !== run ? before : null;
}
