// The phone app end to end (client 0007): the built phone app (npm run build:mobile) served by a
// real hub on localhost, in a phone-sized Chromium with a virtual fingerprint authenticator.
// Pairing from a QR link, the Waiting-for-your-PC list next to a question batch answered on the
// phone, the lock when it opens again (no QR), the PC taking over and "Use here", the drawer
// without Commands and Changes, and signing the phone out. Screenshots go to test-results/screens.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { WebSocket } from "ws";
import { AgentActivity } from "../../host/server/dist/activity.js";
import { Desk } from "../../host/server/dist/desk.js";
import { Host } from "../../host/server/dist/host.js";
import { Store } from "../../host/server/dist/store.js";
import { Hub } from "../../hub/dist/hub.js";
import { InProcessProject } from "../../hub/dist/inprocess.js";
import { HubStore } from "../../hub/dist/store.js";

const client = resolve(import.meta.dirname, "..");
const shots = join(client, "test-results", "screens");
mkdirSync(shots, { recursive: true });
const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// One phone through the steps in order: a failure stops the rest.
test.describe.configure({ mode: "serial", timeout: 90_000 });

let hub: Hub;
let hubStore: HubStore;
let desk: Desk;
let activity: AgentActivity;
let base: string;
let pcToken: string;
let personId: number;
let browser: Browser;
let context: BrowserContext;
let page: Page;
const pushes: { kind: string; body: string }[] = [];

test.beforeAll(async () => {
  if (!existsSync(join(client, "out", "mobile", "index.html"))) throw new Error("build the phone app first: npm run build:mobile");
  const dir = mkdtempSync(join(tmpdir(), "huddle-phone-"));
  const codebase = join(dir, "SampleGame");
  mkdirSync(codebase);
  g(codebase, "init", "-q", "-b", "master");
  writeFileSync(join(codebase, "README.md"), "# Sample game\n");
  g(codebase, "add", ".");
  g(codebase, "commit", "-qm", "one");
  g(codebase, "remote", "add", "origin", "https://example.invalid/x.git");
  const dataDir = join(dir, "hub");
  mkdirSync(dataDir);
  cpSync(join(client, "out", "mobile"), join(dataDir, "mobile"), { recursive: true });
  hubStore = new HubStore(join(dataDir, "hub.db"));
  hubStore.addProject({ id: "samplegame", name: "SampleGame", root: codebase, dataDir: join(dir, "sg") }, new Date());
  hub = new Hub({
    store: hubStore,
    dataDir,
    listen: [{ host: "127.0.0.1", port: 0 }],
    hostCli: "unused",
    lead: false,
    pushDelayMs: 20,
    isLocal: () => false,
    phones: { url: null, ready: false, hint: null },
    pushSender: async (_t, p) => {
      pushes.push({ kind: p.kind, body: p.body });
      return "sent";
    },
    processFactory: (project, opts) =>
      new InProcessProject(project, opts, (hubKey) => {
        const store = new Store(":memory:");
        desk = new Desk({ store, codebase: project.root });
        const host = new Host({ store, listen: [{ host: "127.0.0.1", port: 0 }], codebase: project.root, desk, hubKey });
        // As the host's CLI does (host 0008 decision 6).
        host.setWaitingForPc((id) => desk.waitingForPc(id).map((q) => ({ kind: "question" as const, title: q.title, reason: q.reason, since: q.since, yours: q.yours })));
        // And the agents' activity (host 0009).
        activity = new AgentActivity({ store });
        host.use(activity);
        host.setAgents(() => activity.agents());
        activity.on("changed", () => host.agentsChanged());
        return host;
      }),
  });
  const port = (await hub.start())[0]!.port;
  base = `http://localhost:${port}`;
  const inv = hubStore.createInvite({ name: "Alice", hubOwner: true }, new Date());
  const r = hubStore.redeemInvite(inv.code, "desktop", new Date());
  if (!r.ok) throw new Error(r.message);
  pcToken = r.token;
  personId = r.person.id;

  // Edge: the Chromium every Windows machine has (no browser download on a full C: drive).
  browser = await chromium.launch({ channel: "msedge" });
  context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page = await context.newPage();
  // The phone's fingerprint: a virtual platform authenticator that always verifies the user.
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
});

test.afterAll(async () => {
  await browser?.close();
  await hub?.stop();
});

const shot = (name: string) => page.screenshot({ path: join(shots, `phone-${name}.png`) });

test("pairs from the QR link, answers on the phone and lists what waits for the PC", async () => {
  // A question anyone can answer, and one that needs the PC.
  const { code } = hubStore.createPairing(personId, new Date());
  await page.goto(`${base}/m/#pair=${encodeURIComponent(code)}`);
  // The only project opens by itself; its host wakes up.
  await expect(page.getByRole("button", { name: "Menu" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".topbar-title")).toHaveText("Questions", { timeout: 30_000 });
  expect(page.url()).not.toContain("pair=");
  await expect.poll(() => hubStore.devices(personId).map((d) => d.kind)).toEqual(["pc", "phone"]);

  desk.ask({ topic: "README.md", text: "Which villager AI should guards use?", options: ["Patrol routes (Recommended)", "Stand at posts"] });
  desk.ask({ topic: "README.md", text: "Does the pottery wheel spin smoothly in game?", options: ["Yes (Recommended)", "No"], needsPc: "run the game and try the pottery wheel" });
  await expect(page.getByLabel("Waiting for your PC")).toContainText("Does the pottery wheel spin smoothly", { timeout: 15_000 });
  await expect(page.getByLabel("Waiting for your PC")).toContainText("run the game and try the pottery wheel");
  await shot("1-questions");

  await page.getByRole("button", { name: "Get next question batch" }).click();
  await expect(page.getByText("Which villager AI should guards use?")).toBeVisible();
  await expect(page.getByText("Does the pottery wheel spin smoothly")).toHaveCount(1); // only in the waiting list, not the batch
  await shot("2-batch");
  await page.getByText("Patrol routes", { exact: false }).first().click();
  await page.getByRole("button", { name: /Submit/ }).first().click();
  // Answered: only the PC's question is left open.
  await expect.poll(() => desk.queue().map((q) => q.text), { timeout: 15_000 }).toEqual(["Does the pottery wheel spin smoothly in game?"]);
  await expect(page.getByText("Which villager AI should guards use?")).toHaveCount(0);
  await shot("2b-submitted");
});

test("the drawer has the phone's sections, without Commands and Changes", async () => {
  await page.getByRole("button", { name: "Menu" }).click();
  const nav = page.getByRole("navigation", { name: "Sections" });
  await expect(nav.getByRole("button", { name: /^Messages/ })).toBeVisible();
  await expect(nav.getByRole("button", { name: /^Commands/ })).toHaveCount(0);
  await expect(nav.getByRole("button", { name: /^Changes/ })).toHaveCount(0);
  await expect(nav.getByRole("button", { name: /^Hub/ })).toBeVisible();
  await page.waitForTimeout(400); // the drawer slides in
  await shot("3-drawer");
  // The drawer scrolls only up and down: nothing in it is wider than the drawer.
  const sideways = await page.evaluate(() => {
    const bar = document.querySelector(".sidebar") as HTMLElement;
    const wide = [...bar.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > bar.getBoundingClientRect().right + 0.5).map((e) => `${e.tagName}.${e.className}`);
    return { scroll: bar.scrollWidth - bar.clientWidth, wide };
  });
  expect(sideways).toEqual({ scroll: 0, wide: [] });
  await page.locator(".sidebar .switcher-button").click();
  const opened = await page.evaluate(() => {
    const bar = document.querySelector(".sidebar") as HTMLElement;
    const wide = [...bar.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > bar.getBoundingClientRect().right + 0.5).map((e) => `${e.tagName}.${e.className}`);
    return { scroll: bar.scrollWidth - bar.clientWidth, wide };
  });
  await page.locator(".sidebar .switcher-button").click();
  expect(opened).toEqual({ scroll: 0, wide: [] });
  await nav.getByRole("button", { name: /^Settings/ }).click();
  await expect(page.getByLabel("This phone")).toBeVisible();
  await shot("4-settings");
  // The look is the phone's own: Dark applies at once and is kept.
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(27, 29, 33)");
});

test("shows what the builder is doing under the title, and its panel fills the screen (client 0008)", async () => {
  const doc = "mod/features/0008-offline-villager-life/README.md";
  activity.runStarted("builder", doc);
  activity.step("builder", "Edit", { file_path: "src/main/java/com/example/villager/NeedsAndMoodsAndEverythingElse.java", old_string: "a", new_string: "b\nc" });
  activity.note(doc, "Mind engine hooks done; starting the offline catch-up, which replays the hours a village wasn't loaded.");
  const line = page.locator(".agents-bar .agents-line");
  await expect(line).toContainText("Builder: edited NeedsAndMoodsAndEverythingElse.java", { timeout: 15_000 });
  await shot("5-agents-line");
  const bar = await page.evaluate(() => document.querySelector(".agents-bar")!.scrollWidth - document.querySelector(".agents-bar")!.clientWidth);
  expect(bar).toBe(0);
  await line.click();
  const panel = page.getByRole("dialog", { name: "Agents" });
  await expect(panel).toContainText("Mind engine hooks done");
  await expect(panel.getByRole("heading", { name: "Usage" })).toBeVisible(); // Alice owns the project
  await shot("6-agents-panel");
  const fit = await page.evaluate(() => {
    const p = document.querySelector(".agents-panel") as HTMLElement;
    return { sideways: p.scrollWidth - p.clientWidth, width: Math.round(p.getBoundingClientRect().width) };
  });
  expect(fit).toEqual({ sideways: 0, width: 390 });
  await panel.getByRole("button", { name: "Close" }).click();
  activity.runEnded("builder", { tokensIn: 10, tokensOut: 5, cost: 0.01 });
  await expect(page.locator(".agents-bar")).toHaveCount(0, { timeout: 15_000 });
});

test("asks for the fingerprint when it opens again, with no QR", async () => {
  await page.goto(`${base}/m/`);
  // The virtual authenticator answers at once; the lock screen may flash by.
  await expect(page.locator(".topbar-title")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
  // Back where it was, in the look it had.
  await expect(page.locator(".topbar-title")).toHaveText("Settings");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("the PC takes over; the phone shows 'in use on your PC' and takes it back with Use here", async () => {
  const pc = new WebSocket(base.replace("http", "ws") + "/ws");
  await new Promise((r) => pc.once("open", r));
  const closed = new Promise((r) => pc.once("close", r));
  pc.send(JSON.stringify({ id: "h1", type: "hello", version: "2.1", token: pcToken, client: { name: "test", version: "0.5.0" } }));
  await expect(page.getByRole("heading", { name: "In use on your PC" })).toBeVisible({ timeout: 15_000 });
  await shot("5-in-use");
  await page.getByRole("button", { name: "Use here" }).click();
  await closed; // the PC got "in use on your phone"
  await expect(page.locator(".topbar-title")).toBeVisible({ timeout: 30_000 });
});

test("signs the phone out, leaving the PC signed in", async () => {
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: /^Settings/ }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Sign out this phone" }).click();
  await expect(page.getByText("pair this phone from Huddle on your PC")).toBeVisible({ timeout: 15_000 });
  expect(hubStore.devices(personId).map((d) => d.kind)).toEqual(["pc"]);
  await shot("6-signed-out");
});
