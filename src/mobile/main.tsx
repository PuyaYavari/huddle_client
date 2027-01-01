// The phone app's start (client 0007): the files from IndexedDB first, then the service behind
// window.huddle, then the same App as the desktop window. The service worker shows notifications
// and brings taps back here.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../renderer/src/App";
import "../renderer/src/styles.css";
import "./mobile.css";
import { MobileService } from "./service";
import * as vfs from "./vfs";

declare const __APP_VERSION__: string;

async function main(): Promise<void> {
  await vfs.load();
  const service = new MobileService({ appVersion: __APP_VERSION__, deviceName: phoneName() });
  window.huddle = service;
  if ("serviceWorker" in navigator) {
    void navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => undefined);
    navigator.serviceWorker.addEventListener("message", (e: MessageEvent<{ open?: string }>) => {
      if (e.data?.open) service.openTarget(e.data.open);
    });
  }
  service.start();
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

/** A name for Hub > Users, e.g. "Android phone". */
function phoneName(): string {
  const ua = navigator.userAgent;
  const model = /Android [\d.]+; ([^;)]+?)(?: Build|\))/.exec(ua)?.[1]?.trim();
  if (model && model !== "K") return model.slice(0, 60);
  return /Android/.test(ua) ? "Android phone" : /iPhone|iPad/.test(ua) ? "iPhone" : "Phone";
}

void main();
