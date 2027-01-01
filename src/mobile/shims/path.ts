// node:path on the phone: forward slashes only.
import { norm } from "../vfs";

export const sep = "/";
export const join = (...parts: string[]) => norm(parts.filter(Boolean).join("/")).replace(/\/\.(\/|$)/g, "/").replace(/[^/]+\/\.\.(\/|$)/g, "");
export const dirname = (p: string) => norm(p).replace(/\/[^/]*$/, "") || "/";
export const basename = (p: string, ext?: string) => {
  const b = norm(p).split("/").pop() ?? "";
  return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
};
export const extname = (p: string) => /\.[^./]*$/.exec(basename(p))?.[0] ?? "";
export const resolve = (...parts: string[]) => join("/", ...parts);
export const isAbsolute = (p: string) => p.startsWith("/");
export const relative = (from: string, to: string) => (to.startsWith(from) ? to.slice(from.length).replace(/^\//, "") : to);
export const normalize = norm;
export default { sep, join, dirname, basename, extname, resolve, isAbsolute, relative, normalize };
