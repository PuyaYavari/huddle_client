// node:child_process on the phone: nothing runs here (commands wait for the PC, product 0005 decision 8).
const none = () => {
  throw new Error("not on a phone");
};
export const execFile = (_f: string, _a: unknown, ...rest: unknown[]) => {
  const cb = rest.find((r) => typeof r === "function") as ((e: Error) => void) | undefined;
  cb?.(new Error("not on a phone"));
  return { on: () => undefined, kill: () => undefined };
};
export const spawn = none;
export const execFileSync = none;
export const execSync = none;
export default { execFile, spawn, execFileSync, execSync };
