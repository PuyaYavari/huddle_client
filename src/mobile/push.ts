// Notifications on the phone (client 0007 decisions 3, 7; hub 0002 decision 4): Web Push through the
// service worker with the hub's public key. The hub decides what to send.
export type Permission = "default" | "granted" | "denied" | "unsupported";

export function permission(): Permission {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) return "unsupported";
  return Notification.permission;
}

const key = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4)), (c) => c.charCodeAt(0));

/** The subscription to give the hub, asking for permission first if `ask`; null when there's none. */
export async function subscribe(publicKey: string, ask: boolean): Promise<PushSubscriptionJSON | null> {
  if (permission() === "unsupported") return null;
  if (ask && Notification.permission === "default") await Notification.requestPermission();
  if (Notification.permission !== "granted") return null;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // A new hub key means a new subscription.
  const current = sub?.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
  const wanted = key(publicKey);
  if (sub && current && (current.length !== wanted.length || current.some((b, i) => b !== wanted[i]))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  return sub.toJSON();
}
