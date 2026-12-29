// The developer's chosen folder for the copy of the host's codebase (join --dir, huddle dir):
// only a missing or empty folder, or a clone from this very host, may be used.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitUrlFor, GitWorkspace, unusableDir } from "../src/core/workspace.js";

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
    expect(await unusableDir(base, address)).toMatch(/not empty/);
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
    await expect(ws.prepare("abc123", "huddle test")).rejects.toThrow(/not empty/);
    expect(existsSync(join(dir, "notes.txt"))).toBe(true);
    expect(readFileSync(join(dir, "notes.txt"), "utf8")).toBe("mine");
  });
});
