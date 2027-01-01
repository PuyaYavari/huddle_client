// The phone's lock (client 0007 decisions 3, 6; hub 0002 decision 3): a passkey made at pairing with
// the phone's own fingerprint or screen lock, asked each time the app opens. Checked only on the
// phone: it keeps someone holding the unlocked phone out of Huddle; the hub never sees it.
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** Whether this phone has a fingerprint or screen lock Huddle can use. */
export async function lockAvailable(): Promise<boolean> {
  try {
    return typeof PublicKeyCredential !== "undefined" && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** Makes the passkey (asks for the fingerprint); returns its id to keep. */
export async function createLock(name: string): Promise<string> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: "Huddle", id: location.hostname },
      user: { id: random(16), name, displayName: name },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("the phone didn't make a lock");
  return b64(cred.rawId);
}

/** The request being asked, if any: the browser refuses a second one while it's open. */
let asking: AbortController | null = null;

/** Asks for the fingerprint or screen lock; throws if it fails or is cancelled. A request still
 *  open (e.g. the one started on return from the background, whose prompt never showed) is
 *  cancelled first, so tapping Unlock always asks again. */
export async function unlock(id: string): Promise<void> {
  asking?.abort();
  const mine = new AbortController();
  asking = mine;
  try {
    const cred = await navigator.credentials.get({
      signal: mine.signal,
      publicKey: {
        challenge: random(32),
        rpId: location.hostname,
        allowCredentials: [{ type: "public-key", id: unb64(id) }],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    if (!cred) throw new Error("not unlocked");
  } finally {
    if (asking === mine) asking = null;
  }
}
