// node:fs on the phone: the few calls the shared core makes, over the phone's file store (vfs.ts).
import * as vfs from "../vfs";

export function readFileSync(path: string): string {
  const t = vfs.read(path);
  if (t === null) throw Object.assign(new Error(`ENOENT: ${path}`), { code: "ENOENT" });
  return t;
}
export function writeFileSync(path: string, text: string): void {
  vfs.write(path, String(text));
}
export const existsSync = (path: string) => vfs.exists(path);
export const mkdirSync = () => undefined;
export const renameSync = (from: string, to: string) => {
  vfs.write(to, readFileSync(from));
  vfs.write(from, null);
};
export const rmSync = (path: string) => vfs.write(path, null);
export const chmodSync = () => undefined;
export const statSync = (path: string) => ({ isFile: () => vfs.exists(path), isDirectory: () => false });
export const readdirSync = () => [];
export default { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmSync, chmodSync, statSync, readdirSync };
