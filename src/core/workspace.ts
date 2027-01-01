// The client's own clone of a host's codebase (host 0004 decision 2) and the commands run in
// it (client 0003). The code only ever comes from the host, read-only (product decision 20):
// the clone refuses commits and pushes (client 0004 decision 17). Local changes are put aside
// before a fetch (decision 4) and can be sent to the host as a recommended code change
// (product decision 28). On the host's own computer the codebase itself is used (LocalWorkspace,
// client 0004 decision 18).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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
  /** True on the host's own computer: the codebase itself, nothing to fetch or recommend. */
  readonly local?: boolean;
}

/** The app's bundled MinGit when it sets HUDDLE_GIT (client 0004 decision 13), else git on the PATH. */
export function gitBinary(): string {
  return process.env.HUDDLE_GIT || "git";
}

function runGit(cwd: string, args: string[], env?: NodeJS.ProcessEnv, onStderr?: (chunk: string) => void): Promise<{ code: number; out: string }> {
  return new Promise((done) => {
    const p = spawn(gitBinary(), args, { cwd, windowsHide: true, env: { ...process.env, ...env } });
    let out = "";
    p.stdout.on("data", (d: Buffer) => (out += d.toString()));
    p.stderr.on("data", (d: Buffer) => {
      out += d.toString();
      onStderr?.(d.toString());
    });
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

/** ws://host:port/ws → http://host:port/git/root; a project behind the hub: ws://host:port/p/<id>/ws → http://host:port/p/<id>/git/root */
export function gitUrlFor(address: string): string {
  const u = new URL(address);
  return `http://${u.host}${u.pathname.replace(/\/ws\/?$/, "")}/git/root`;
}

/** The folder for a project's copy in a place the developer picked: <place>\<codebase> (client 0004 decision 16). */
export function copyDirIn(place: string, codebase: string | null): string {
  const safe = (codebase ?? "Project").replace(/[<>:"/\\|?*]+/g, "_") || "Project";
  return join(resolve(place), safe);
}

/** What the guards print when someone commits or pushes in a copy (client 0004 decision 17). */
export const GUARD_MESSAGE = "Huddle copies don't commit or push: send your changes from the Huddle app (Changes > Send as recommendation).";

const GUARD_HOOKS = ["pre-commit", "pre-merge-commit", "pre-push"];

/** How far a clone has got (git's own stages, e.g. "Receiving objects" 40%). */
export interface CloneProgress {
  stage: string;
  percent?: number;
}

/** The terminal client's default folder for a host's clone: under the config folder unless HUDDLE_CLONES says otherwise. */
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
    return readdirSync(dir).length === 0 ? undefined : `${dir} already exists and isn't a copy from this host. Pick another place.`;
  }
  const origin = await runGit(dir, ["remote", "get-url", "origin"]);
  if (origin.code === 0 && origin.out.trim() === gitUrlFor(address)) return undefined;
  return `${dir} is another clone${origin.code === 0 ? ` (from ${origin.out.trim()})` : ""}, not one from this host. Pick another place.`;
}

/**
 * A 0.3.x copy cloned from a host that is now a project behind the hub (client 0006 decision 4):
 * its origin moves from the host's URL to the project's, so it stays usable. True if it moved or
 * was already right.
 */
export async function moveOrigin(dir: string, fromAddress: string, toAddress: string): Promise<boolean> {
  if (!existsSync(join(dir, ".git"))) return false;
  const origin = await runGit(dir, ["remote", "get-url", "origin"]);
  if (origin.code !== 0) return false;
  const now = origin.out.trim();
  if (now === gitUrlFor(toAddress)) return true;
  if (now !== gitUrlFor(fromAddress)) return false;
  return (await runGit(dir, ["remote", "set-url", "origin", gitUrlFor(toAddress)])).code === 0;
}

/** Runs commands and collects files in a folder: what both kinds of workspace share. */
abstract class FolderWorkspace implements Workspace {
  constructor(readonly dir: string) {}
  abstract prepare(commit: string, label: string): Promise<{ stashed?: string }>;
  abstract diff(): Promise<{ base: string; diff: string; binary: string[] }>;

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
}

/**
 * The host's own computer (client 0004 decision 18, host 0004 decision 10): the codebase itself,
 * as it is. Nothing is fetched, stashed or checked out, and there's nothing to recommend: edits
 * here are already in the codebase. The host runs these commands in line with its builds.
 */
export class LocalWorkspace extends FolderWorkspace {
  readonly local = true;
  async prepare(): Promise<{ stashed?: string }> {
    return {};
  }
  async diff(): Promise<{ base: string; diff: string; binary: string[] }> {
    throw new Error("you're on the host's computer: your edits are already in the codebase, so there's nothing to send");
  }
}

export class GitWorkspace extends FolderWorkspace {
  private readonly url: string;
  private readonly token: () => string;
  private readonly address: string;
  private cloning: Promise<void> | null = null;

  constructor(address: string, token: string | (() => string), dir = cloneDirFor(address)) {
    super(dir);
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

  /**
   * Makes the copy now if it isn't there yet (client 0004 decision 16), and puts the guards on
   * (decision 17). Called right after the folder is picked and at each start; commands wait for it.
   */
  clone(onProgress?: (p: CloneProgress) => void): Promise<void> {
    if (!this.cloning) {
      this.cloning = this.makeCopy(onProgress).finally(() => {
        this.cloning = null;
      });
    }
    return this.cloning;
  }

  private async makeCopy(onProgress?: (p: CloneProgress) => void): Promise<void> {
    const unusable = await unusableDir(this.dir, this.address);
    if (unusable) throw new Error(unusable);
    if (!existsSync(join(this.dir, ".git"))) {
      mkdirSync(dirname(this.dir), { recursive: true });
      rmSync(this.dir, { recursive: true, force: true }); // only ever missing or empty here (unusableDir)
      let last = "";
      const r = await runGit(resolve(this.dir, ".."), [...this.auth, "clone", "--progress", this.url, this.dir], undefined, (chunk) => {
        for (const line of chunk.split(/[\r\n]+/)) {
          const m = /(Receiving objects|Resolving deltas|Updating files|Checking out files):\s+(\d+)%/.exec(line);
          if (!m) continue;
          const key = `${m[1]} ${m[2]}`;
          if (key === last) continue;
          last = key;
          onProgress?.({ stage: m[1]!, percent: Number(m[2]) });
        }
      });
      if (r.code !== 0) {
        rmSync(this.dir, { recursive: true, force: true }); // a half clone would look like a copy next time
        throw new Error(`couldn't get the code: ${r.out.trim().split("\n").slice(-2).join(" ")}`);
      }
      if ((await this.submodules()).length) onProgress?.({ stage: "Getting the submodules" });
      await this.syncSubmodules();
    }
    await this.guard();
  }

  /** Submodules come from the host too, never from their own remotes (decision 20). */
  private async syncSubmodules(): Promise<void> {
    const subs = await this.submodules();
    for (const s of subs) await must(this.dir, ["config", `submodule.${s.name}.url`, `${this.url}/${s.path}`]);
    if (subs.length) await must(this.dir, [...this.auth, "-c", "protocol.allow=always", "submodule", "update", "--init", "--checkout", "--force"]);
  }

  /**
   * Refuses commits and pushes in the copy and in each submodule (client 0004 decision 17): hooks
   * in a folder of the app's own (core.hooksPath), and no push address for origin. Someone could
   * still get round them on purpose (--no-verify, a remote of their own); they guard against
   * mistakes, and recommendations are made from uncommitted changes anyway.
   */
  async guard(): Promise<void> {
    const script = `#!/bin/sh\necho "${GUARD_MESSAGE}" >&2\nexit 1\n`;
    for (const repo of [".", ...(await this.submodules()).map((s) => s.path)]) {
      const cwd = resolve(this.dir, repo);
      if (!existsSync(join(cwd, ".git"))) continue;
      const gitDir = resolve(cwd, (await must(cwd, ["rev-parse", "--git-dir"])).trim());
      const hooks = join(gitDir, "huddle-hooks");
      mkdirSync(hooks, { recursive: true });
      for (const h of GUARD_HOOKS) writeFileSync(join(hooks, h), script, { mode: 0o755 });
      await must(cwd, ["config", "core.hooksPath", hooks.replace(/\\/g, "/")]);
      await must(cwd, ["config", "remote.origin.pushurl", "huddle-copies-do-not-push"]);
    }
  }

  async prepare(commit: string, label: string): Promise<{ stashed?: string }> {
    await this.clone();
    const stashed = await this.stash(label);
    const fetched = await runGit(this.dir, [...this.auth, "fetch", "--quiet", "origin", commit]);
    if (fetched.code !== 0) await must(this.dir, [...this.auth, "fetch", "--quiet", "origin"]);
    await must(this.dir, ["checkout", "--quiet", "--detach", commit]);
    await this.syncSubmodules();
    await this.guard(); // a submodule new in this commit gets its guards too
    return stashed ? { stashed } : {};
  }

  async diff(): Promise<{ base: string; diff: string; binary: string[] }> {
    if (!existsSync(join(this.dir, ".git"))) throw new Error("there's no copy of the code yet");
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
