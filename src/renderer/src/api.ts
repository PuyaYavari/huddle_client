// The window's side of the bridge: window.huddle (from the preload) and a hook for the snapshot.
import { useEffect, useState } from "react";
import type { HuddleApi, Snapshot } from "../../shared/api";

declare global {
  interface Window {
    huddle: HuddleApi;
  }
}

export const api = (): HuddleApi => window.huddle;

export function useSnapshot(): Snapshot | null {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  useEffect(() => {
    let alive = true;
    void api()
      .snapshot()
      .then((s) => alive && setSnap(s));
    const off = api().onSnapshot((s) => setSnap(s));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return snap;
}
