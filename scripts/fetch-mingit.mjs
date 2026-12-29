// Downloads MinGit (Git for Windows' minimal build) into resources/mingit for the installer
// (client 0004 decision 13: the app brings its own git). Skips when it's already there.
// Run: node scripts/fetch-mingit.mjs [version], e.g. 2.47.1; default: the latest release.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dest = join(import.meta.dirname, "..", "resources", "mingit");
if (existsSync(join(dest, "cmd", "git.exe"))) {
  console.log("MinGit is already in resources/mingit");
  process.exit(0);
}
const wanted = process.argv[2];
const api = wanted
  ? `https://api.github.com/repos/git-for-windows/git/releases/tags/v${wanted}.windows.1`
  : "https://api.github.com/repos/git-for-windows/git/releases/latest";
const release = await (await fetch(api, { headers: { "User-Agent": "huddle-build", Accept: "application/vnd.github+json" } })).json();
const asset = (release.assets ?? []).find((a) => /^MinGit-[\d.]+-64-bit\.zip$/.test(a.name));
if (!asset) throw new Error(`no 64-bit MinGit zip in ${release.tag_name ?? api}`);
console.log(`Downloading ${asset.name} (${Math.round(asset.size / 1e6)} MB)…`);
const zip = join(tmpdir(), asset.name);
writeFileSync(zip, Buffer.from(await (await fetch(asset.browser_download_url)).arrayBuffer()));
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
execFileSync("tar", ["-xf", zip, "-C", dest]); // Windows' tar reads zip files
rmSync(zip, { force: true });
writeFileSync(join(dest, "VERSION"), `${asset.name}\n`);
if (!existsSync(join(dest, "cmd", "git.exe"))) throw new Error("MinGit unpacked, but cmd/git.exe is missing");
console.log(`MinGit ready in resources/mingit (${release.tag_name})`);
