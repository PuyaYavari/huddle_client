// node:crypto on the phone: ids from the browser; the hub's pass signing isn't used here.
export const randomUUID = () => globalThis.crypto.randomUUID();
export const randomBytes = (n: number) => {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return { toString: (enc?: string) => (enc === "hex" ? [...b].map((x) => x.toString(16).padStart(2, "0")).join("") : btoa(String.fromCharCode(...b))) };
};
const none = () => {
  throw new Error("not on a phone");
};
export const createHmac = none;
export const createHash = none;
export const timingSafeEqual = none;
export default { randomUUID, randomBytes, createHmac, createHash, timingSafeEqual };
