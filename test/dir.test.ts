// The developer's chosen folder for the copy of the host's codebase (join --dir, huddle dir):
// only a missing or empty folder, or a clone from this very host, may be used.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyDirIn, gitUrlFor, GitWorkspace, GUARD_MESSAGE, LocalWorkspace, unusableDir } from "../src/core/workspace.js";

const address = "ws://100.82.74.117:7420/ws";
const tmp = () => mkdtempSync(join(tmpdir(), "huddle-dir-"));
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });

describe("unusableDir", () => {
  it("accepts a missing folder and an empty one", async () => {
    const base = tmp();
    expect(await unusableDir(join(base, "new"), address)).toBeUndefined();
    mkdirSync(join(base, "empty"));
    expect(await unusableDir(join(base, "empty"), address)).toBeUndefined();
  });

  it("refuses a folder with files in it, and a file", async () => {
    const base = tmp();
    writeFileSync(join(base, "notes.txt"), "mine");
    expect(await unusableDir(base, address)).toMatch(/already exists and isn't a copy from this host/);
    expect(await unusableDir(join(base, "notes.txt"), address)).toMatch(/is a file/);
  });

  it("refuses another clone, e.g. one from GitHub", async () => {
    const dir = tmp();
    git(dir, "init", "-q");
    git(dir, "remote", "add", "origin", "https://github.com/PuyaYavari/PuyaCraft_Root.git");
    expect(await unusableDir(dir, address)).toMatch(/another clone \(from https:\/\/github.com/);
  });

  it("accepts a clone from this host (a folder moved by hand)", async () => {
    const dir = tmp();
    git(dir, "init", "-q");
    git(dir, "remote", "add", "origin", gitUrlFor(address));
    expect(await unusableDir(dir, address)).toBeUndefined();
  });
});

describe("GitWorkspace.prepare", () => {
  it("never deletes a folder with files in it", async () => {
    const dir = tmp();
    writeFileSync(join(dir, "notes.txt"), "mine");
    const ws = new GitWorkspace(address, "token", dir);
    await expect(ws.prepare("abc123", "huddle test")).rejects.toThrow(/already exists/);
    expect(existsSync(join(dir, "notes.txt"))).toBe(true);
    expect(readFileSync(join(dir, "notes.txt"), "utf8")).toBe("mine");
  });
});

describe("the copy's folder in a picked place (client 0004 decision 16)", () => {
  it("is <place>\\<codebase>, with characters Windows refuses replaced", () => {
    expect(copyDirIn("D:\\Proj", "PuyaCraft")).toBe(join("D:\\Proj", "PuyaCraft"));
    expect(copyDirIn("D:\\Proj", 'a:b"c')).toBe(join("D:\\Proj", "a_b_c"));
    expect(copyDirIn("D:\\Proj", null)).toBe(join("D:\\Proj", "Project"));
  });
});

describe("guards on the copy (client 0004 decision 17)", () => {
  it("refuses commits and pushes in the copy and its submodules; stashing still works", async () => {
    const dir = tmp();
    git(dir, "init", "-q");
    git(dir, "remote", "add", "origin", gitUrlFor(address));
    writeFileSync(join(dir, "a.txt"), "1");
    // A submodule, as a nested repo the guard finds through .gitmodules.
    const sub = join(dir, "mod");
    mkdirSync(sub);
    git(sub, "init", "-q");
    git(sub, "remote", "add", "origin", `${gitUrlFor(address)}/mod`);
    writeFileSync(join(dir, ".gitmodules"), '[submodule "mod"]\n\tpath = mod\n\turl = ./mod\n');

    await new GitWorkspace(address, "token", dir).guard();

    const commit = (cwd: string) => () => git(cwd, "-c", "user.name=A", "-c", "user.email=a@b", "commit", "-q", "--allow-empty", "-m", "mine");
    expect(commit(dir)).toThrow(GUARD_MESSAGE);
    expect(commit(sub)).toThrow(GUARD_MESSAGE);
    expect(git(dir, "config", "remote.origin.pushurl").toString().trim()).toBe("huddle-copies-do-not-push");
    expect(() => git(dir, "push", "origin", "HEAD")).toThrow();
    // The client's own stash isn't a commit for the hooks.
    git(dir, "-c", "user.name=A", "-c", "user.email=a@b", "commit", "-q", "--allow-empty", "--no-verify", "-m", "base");
    writeFileSync(join(dir, "a.txt"), "2");
    git(dir, "-c", "user.name=A", "-c", "user.email=a@b", "stash", "push", "--include-untracked", "-m", "huddle");
    expect(git(dir, "stash", "list").toString()).toMatch(/huddle/);
  });
});

describe("LocalWorkspace (client 0004 decision 18)", () => {
  it("runs in the codebase itself, fetches nothing and has nothing to recommend", async () => {
    const dir = tmp();
    writeFileSync(join(dir, "x.txt"), "here");
    const ws = new LocalWorkspace(dir);
    expect(await ws.prepare()).toEqual({});
    expect(ws.collect(["x.txt"]).files.map((f) => f.path)).toEqual(["x.txt"]);
    let out = "";
    const r = ws.run({ run: "node -e \"console.log(require('fs').readFileSync('x.txt','utf8'))\"" }, (c) => (out += c));
    expect((await r.done).exitCode).toBe(0);
    expect(out.trim()).toBe("here");
    await expect(ws.diff()).rejects.toThrow(/already in the codebase/);
  });
});
