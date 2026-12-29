// The only door between the window and the app (client 0004 "Design"): exposes the actions in
// shared/api.ts as window.huddle, nothing else. The window has no Node.
import { contextBridge, ipcRenderer } from "electron";
import { CALLS, CHANNEL, type HuddleApi, type Snapshot } from "../shared/api.js";

const api: Record<string, unknown> = {};
for (const name of CALLS) api[name] = (...args: unknown[]) => ipcRenderer.invoke(CHANNEL.call, name, args);
api.onSnapshot = (listener: (s: Snapshot) => void) => {
  const wrapped = (_e: unknown, s: Snapshot) => listener(s);
  ipcRenderer.on(CHANNEL.pushed, wrapped);
  return () => ipcRenderer.removeListener(CHANNEL.pushed, wrapped);
};

contextBridge.exposeInMainWorld("huddle", api as unknown as HuddleApi);
