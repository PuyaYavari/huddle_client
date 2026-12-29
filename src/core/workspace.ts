// The client's own clone of a host's codebase (host 0004 decision 2) and the commands run in
// it (client 0003). The code only ever comes from the host, read-only (product decision 20):
// there is no push here. Local changes are put aside before a fetch (decision 4) and can be
// sent to the host as a recommended code change (product decision 28).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { DIFF_MAX, FILE_MAX, TAIL_LINES } from "@huddle/protocol";
import { configDir } from "./config.js";

export interface RunHandle {
  cancel(): void;
  done: Promise<{ exitCode: number | null; error?: string }>;
}

/** What the session needs from a workspace; the tests use a fake. */
export interface Workspace {
  /** Fetches `commit` from the host and checks it out; local changes are stashed first. */
  prepare(commit: string, label: string): Promise<{ stashed?: string }>;
  run(command: { run: string; cwd?: string }, onOutput: (chunk: string) => void): RunHandle;
  /** The declared files (folders: the files inside), each within the size limit. */
  collect(paths: string[], cwd?: string): { files: { path: string; data: Buffer }[]; skipped: { path: string; why: string }[] };
  /** The local changes as a diff against the checked-out commit (text files only). */
  diff(): Promise<{ base: string; diff: string; binary: string[] }>;
}

/** The app's bundled MinGit when it sets HUDDLE_GIT (client 0004 decision 13), else git on the PATH. */
export function gitBinary(): string {
  return process.env.HUDDLE_GIT || "git";
}

function runGit(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<{ code: number; out: string }> {
  return new Promise((done) => {
    const p = spawn(gitBinary(), args, { cwd, windowsHide: true, env: { ...process.env, ...env } });
    let out = "";
    p.stdout.on("data", (d: Buffer) => (out += d.toString()));
    p.stderr.on("data", (d: Buffer) => (out += d.toString()));
    p.on("error", (e) => done({ code: 1, out: e.message }));
    p.on("close", (code) => done({ code: code ?? 1, out }));
  });
}

async function must(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const r = await runGit(cwd, args, env);
  if (r.code !== 0) throw new Error(`git ${args.filter((a) => !a.startsWith("http.extraHeader")).join(" ")} failed: ${r.out.trim().split("\n").slice(-3).join(" ")}`);
  return r.out;
}

function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  else child.kill("SIGTERM");
}

/** ws://host:port/ws → http://host:port/git/root */
export function gitUrlFor(address: string): string {
  const u = new URL(address);
  return `http://${u.host}/git/root`;
}

/** The clone's folder for a host: under the client's config folder unless HUDDLE_CLONES says otherwise. */
export function cloneDirFor(address: string): string {
  const base = process.env.HUDDLE_CLONES ?? join(configDir(), "clones");
  return join(base, new URL(address).host.replace(/[^A-Za-z0-9.-]/g, "_"));
}

/**
 * Why a folder can't hold the copy of this host's codebase, or undefined if it can: it must be
 * missing, empty, or already a clone from this host. Never a folder with other files or another
 * clone (e.g. one from GitHub): the client would put its changes aside and check out the host's commits there.
 */
export async function unusableDir(dir: string, address: string): Promise<string | undefined> {
  if (!existsSync(dir)) return undefined;
  if (!statSync(dir).isDirectory()) return `${dir} is a file, not a folder.`;
  if (!existsSync(join(dir, ".git"))) {
    return readdirSync(dir).length === 0 ? undefined : `${dir} is not empty. Pick a new or empty folder, or one already cloned from this host.`;
  }
  const origin = await runGit(dir, ["remote", "get-url", "origin"]);
  if (origin.code === 0 && origin.out.trim() === gitUrlFor(address)) return undefined;
  return `${dir} is another clone${origin.code === 0 ? ` (from ${origin.out.trim()})` : ""}, not one from this host. Pick a new or empty folder.`;
}

export class GitWorkspace implements Workspace {
  readonly dir: string;
  private readonly url: string;
  private readonly token: () => string;

  private readonly address: string;

  constructor(address: string, token: string | (() => string), dir = cloneDirFor(address)) {
    this.dir = dir;
    this.address = address;
    this.url = gitUrlFor(address);
    this.token = typeof token === "string" ? () => token : token;
  }

  /** Passed on each git command (and inherited by submodule clones), never written into a remote URL. */
  private get auth(): string[] {
    return ["-c", `http.extraHeader=Authorization: Bearer ${this.token()}`];
  }

  private submodules(): Promise<{ name: string; path: string }[]> {
    return runGit(this.dir, ["config", "-f", ".gitmodules", "--get-regexp", "^submodule\\..*\\.path$"]).then((r) =>
      r.code !== 0
        ? []
        : r.out
            .split(/\r?\n/)
            .filter(Boolean)
            .map((l) => {
              const [key, path] = l.split(" ");
              return { name: key!.replace(/^submodule\./, "").replace(/\.path$/, ""), path: path! };
            }),
    );
  }

  /** Puts local changes aside (product decision 4): in the codebase and in each submodule. */
  private async stash(label: string): Promise<string | undefined> {
    const stashed: string[] = [];
    for (const repo of [".", ...(await this.submodules()).map((s) => s.path)]) {
      const cwd = resolve(this.dir, repo);
      if (!existsSync(join(cwd, ".git"))) continue;
      const status = await runGit(cwd, ["status", "--porcelain", "--ignore-submodules=all"]);
      if (status.code !== 0 || !status.out.trim()) continue;
      await must(cwd, ["-c", "user.name=Huddle client", "-c", "user.email=client@huddle.local", "stash", "push", "--include-untracked", "-m", label]);
      stashed.push(repo === "." ? "the codebase" : repo);
    }
    return stashed.length ? `${stashed.join(" and ")} (git stash list: "${label}")` : undefined;
  }

  async prepare(commit: string, label: string): Promise<{ stashed?: string }> {
    let fresh = false;
    const unusable = await unusableDir(this.dir, this.address);
    if (unusable) throw new Error(unusable);
    if (!existsSync(join(this.dir, ".git"))) {
      fresh = true;
      mkdirSync(dirname(this.dir), { recursive: true });
      rmSync(this.dir, { recursive: true, force: true }); // only ever missing or empty here (unusableDir)
      await must(resolve(this.dir, ".."), [...this.auth, "clone", "--no-checkout", this.url, this.dir]);
    }
    // A fresh clone has nothing of the developer's to put aside (its empty work tree only looks changed).
    const stashed = fresh ? undefined : await this.stash(label);
    const fetched = await runGit(this.dir, [...this.auth, "fetch", "--quiet", "origin", commit]);
    if (fetched.code !== 0) await must(this.dir, [...this.auth, "fetch", "--quiet", "origin"]);
    await must(this.dir, ["checkout", "--quiet", "--detach", commit]);
    // Submodules come from the host too, never from their own remotes (decision 20).
    for (const s of await this.submodules()) {
      await must(this.dir, ["config", `submodule.${s.name}.url`, `${this.url}/${s.path}`]);
    }
    if ((await this.submodules()).length) {
      await must(this.dir, [...this.auth, "-c", "protocol.allow=always", "submodule", "update", "--init", "--checkout", "--force"]);
    }
    return stashed ? { stashed } : {};
  }

  run(command: { run: string; cwd?: string }, onOutput: (chunk: string) => void): RunHandle {
    const cwd = resolve(this.dir, command.cwd ?? ".");
    const child = spawn(command.run, { cwd, shell: true, windowsHide: true, env: process.env });
    child.stdout?.on("data", (d: Buffer) => onOutput(d.toString()));
    child.stderr?.on("data", (d: Buffer) => onOutput(d.toString()));
    let cancelled = false;
    const done = new Promise<{ exitCode: number | null; error?: string }>((resolveDone) => {
      child.on("error", (e) => resolveDone({ exitCode: null, error: `couldn't start: ${e.message}` }));
      child.on("close", (code) => resolveDone(cancelled ? { exitCode: code, error: "cancelled" } : { exitCode: code }));
    });
    return {
      cancel: () => {
        cancelled = true;
        killTree(child);
      },
      done,
    };
  }

  collect(paths: string[], cwd?: string) {
    const root = resolve(this.dir, cwd ?? ".");
    const files: { path: string; data: Buffer }[] = [];
    const skipped: { path: string; why: string }[] = [];
    const add = (abs: string) => {
      const rel = relative(root, abs).replace(/\\/g, "/");
      if (rel.startsWith("..")) return skipped.push({ path: rel, why: "outside the codebase" });
      const size = statSync(abs).size;
      if (size > FILE_MAX) return skipped.push({ path: rel, why: `${Math.round(size / 1024 / 1024)} MB, over the 10 MB limit` });
      files.push({ path: rel, data: readFileSync(abs) });
    };
    for (const p of paths) {
      const abs = resolve(root, p);
      if (!existsSync(abs)) {
        skipped.push({ path: p, why: "not there" });
        continue;
      }
      if (statSync(abs).isDirectory()) {
        const entries = readdirSync(abs, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
        // Newest 20 at most (e.g. a screenshots folder).
        const list = entries.map((e) => join(e.parentPath, e.name)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
        for (const f of list.slice(0, 20)) add(f);
        if (list.length > 20) skipped.push({ path: p, why: `${list.length - 20} older file(s) left out` });
      } else add(abs);
    }
    return { files, skipped };
  }

  async diff(): Promise<{ base: string; diff: string; binary: string[] }> {
    if (!existsSync(join(this.dir, ".git"))) throw new Error("there's no local copy yet: it's made with the first command from the host");
    const base = (await must(this.dir, ["rev-parse", "HEAD"])).trim();
    let diff = "";
    const binary: string[] = [];
    for (const repo of [".", ...(await this.submodules()).map((s) => s.path)]) {
      const cwd = resolve(this.dir, repo);
      if (!existsSync(join(cwd, ".git"))) continue;
      // A temporary index, so new files are included without touching the real one.
      const index = join(cwd, ".git-huddle-index");
      const env = { GIT_INDEX_FILE: index };
      try {
        await must(cwd, ["read-tree", "HEAD"], env);
        await must(cwd, ["add", "-A", "--", ".", ":(exclude).git-huddle-index"], env);
        const prefix = repo === "." ? "" : `${repo.replace(/\\/g, "/")}/`;
        const numstat = await must(cwd, ["diff", "--cached", "--numstat", "--ignore-submodules=all", "HEAD"], env);
        for (const l of numstat.split(/\r?\n/)) if (l.startsWith("-\t-\t")) binary.push(prefix + l.slice(4));
        diff += await must(cwd, ["diff", "--cached", "--ignore-submodules=all", `--src-prefix=a/${prefix}`, `--dst-prefix=b/${prefix}`, "HEAD"], env);
      } finally {
        rmSync(index, { force: true });
      }
    }
    if (diff.length > DIFF_MAX) throw new Error(`the change is ${Math.round(diff.length / 1024)} KB, over the ${DIFF_MAX / 1024} KB limit`);
    return { base, diff, binary };
  }
}

export { TAIL_LINES };
