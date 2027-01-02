// Starting a project on the phone (client 0009 decision 7), end to end: the built phone app served
// by a real hub with a fake gh: the folder typed (no Browse), the conversation with a scripted
// lead, the card, the steps and the ready project, with nothing wider than the screen.
import { cpSync, existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { CARD, startRig } from "./setup-rig.js";

const client = resolve(import.meta.dirname, "..");
const shots = join(client, "test-results", "screens");
let rig: Awaited<ReturnType<typeof startRig>>;
let browser: Browser;
let page: Page;
const shot = (name: string) => page.screenshot({ path: join(shots, `start-phone-${name}.png`) });
const fits = async () => expect(await page.evaluate(() => document.querySelector("main")!.scrollWidth - document.querySelector("main")!.clientWidth)).toBeLessThanOrEqual(0);

test.beforeAll(async () => {
  if (!existsSync(join(client, "out", "mobile", "index.html"))) throw new Error("build the phone app first: npm run build:mobile");
  mkdirSync(shots, { recursive: true });
  const dataDir = mkdtempSync(join(tmpdir(), "huddle-setup-phone-"));
  cpSync(join(client, "out", "mobile"), join(dataDir, "mobile"), { recursive: true });
  rig = await startRig({ dataDir, isLocal: () => false });
  // Edge: the Chromium every Windows machine has.
  browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page = await context.newPage();
  page.on("pageerror", (e) => console.log("[phone error]", e.message));
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
});

test.afterAll(async () => {
  await browser?.close();
  await rig?.hub.stop();
});

test("starts a project from the phone", async () => {
  const r = rig.store.redeemInvite(rig.store.createInvite({ name: "Alice", hubOwner: true }, new Date()).code, "desktop", new Date());
  if (!r.ok) throw new Error(r.message);
  const { code } = rig.store.createPairing(r.person.id, new Date());
  await page.goto(`http://localhost:${rig.port}/m/#pair=${encodeURIComponent(code)}`);
  await page.getByRole("button", { name: "Menu" }).click({ timeout: 30_000 });
  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Hub" }).click();
  await page.getByRole("button", { name: "Start a project" }).click();
  await expect(page.getByRole("button", { name: "Browse…" })).toHaveCount(0);
  await page.getByLabel("Project name").fill("Game");
  await expect(page.getByLabel("Folder")).toHaveValue(join(rig.place, "Game"));
  await shot("1-form");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText(/Tell me about Game/)).toBeVisible({ timeout: 15_000 });
  const lead = rig.leads.get("game")!;
  lead.planning.leadReply(lead.setup.topicId, "Which platform first?", ["Android", "Both at once"]);
  await page.getByRole("button", { name: /^Android/ }).click();
  await expect.poll(() => lead.told.length).toBe(1);
  await shot("2-talk");
  lead.setup.show(CARD);
  await expect(page.getByRole("button", { name: "Create the project" })).toBeVisible();
  await page.getByRole("button", { name: "Edit names" }).click();
  await fits();
  await shot("3-card");
  await page.getByRole("button", { name: "Create the project" }).click();
  await expect(page.getByText("The lead fills in the docs")).toBeVisible({ timeout: 60_000 });
  await fits();
  await shot("4-docs");
  await expect.poll(() => rig.leads.get("game")!.setup.state).toBe("writing");
  rig.leads.get("game")!.setup.done();
  await expect(page.getByText("Game is ready.")).toBeVisible({ timeout: 15_000 });
  await shot("5-ready");
});
