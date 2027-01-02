// Starting a project end to end (client 0009) in the built desktop app, against a real hub with a
// fake gh: the form, the conversation with a scripted lead, a taken repository name and its retry,
// the docs, the ready notice; then a second setup that is cancelled, and publishing a local one.
import { existsSync, readFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { inviteMessage } from "../src/core/invite.js";
import { CARD, startRig } from "./setup-rig.js";

const client = resolve(import.meta.dirname, "..");
const shots = join(client, "test-results", "screens");
let rig: Awaited<ReturnType<typeof startRig>>;
let app: ElectronApplication;
let page: Page;
const shot = (name: string) => page.screenshot({ path: join(shots, `start-${name}.png`) });

test.describe.configure({ mode: "serial", timeout: 90_000 });

test.beforeAll(async () => {
  if (!existsSync(join(client, "out", "main", "index.cjs"))) throw new Error("build the app first: npm run build:app");
  mkdirSync(shots, { recursive: true });
  rig = await startRig({ isLocal: () => true });
  const env = { ...process.env, HUDDLE_CLIENT_HOME: join(rig.base, "config"), HUDDLE_USER_DATA: join(rig.base, "userdata"), ELECTRON_RENDERER_URL: "" };
  app = await electron.launch({ args: [client], cwd: client, env });
  page = await app.firstWindow();
  page.on("pageerror", (e) => console.log("[window error]", e.message));
  page.on("console", (m) => m.type() === "error" && console.log("[console]", m.text()));
  await page.setViewportSize({ width: 1100, height: 760 });
  const { code, expiresAt } = rig.store.createInvite({ name: "Alice", hubOwner: true }, new Date());
  await page.getByPlaceholder(/Join Huddle/).fill(inviteMessage(`ws://127.0.0.1:${rig.port}/ws`, code, expiresAt));
  await page.getByRole("button", { name: "Join" }).click();
  await expect(page.getByRole("heading", { name: "Your projects" })).toBeVisible();
});

test.afterAll(async () => {
  const closed = app && (await Promise.race([app.close().then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 15_000))]));
  if (app && !closed) app.process().kill();
  await rig?.hub.stop();
});

async function startProject(name: string) {
  await page.getByRole("button", { name: "Hub", exact: true }).click();
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Project name").fill(name);
  await expect(page.getByLabel("Folder")).toHaveValue(join(rig.place, name));
}

test("discusses, confirms, recovers from a taken name, and opens when the docs are written", async () => {
  await startProject("Game");
  await expect(page.getByRole("button", { name: "Browse…" })).toBeVisible();
  await shot("01-form");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Set up Game" })).toBeVisible();
  await expect(page.getByText(/Tell me about Game/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Questions" })).toHaveCount(0);
  await page.getByPlaceholder("Write a message…").fill("A daily puzzle game for people on the bus.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("The lead is thinking…")).toBeVisible();
  const lead = rig.leads.get("game")!;
  await expect.poll(() => lead.told.length).toBe(1);
  lead.planning.leadReply(lead.setup.topicId, "Which platform first?", ["Android", "Both at once"]);
  await shot("02-talk");
  await page.getByRole("button", { name: /^Android/ }).click();
  await expect(page.getByRole("button", { name: /Both at once/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Show the setup" }).click();
  await expect.poll(() => lead.told.some((t) => t.includes("Show the setup"))).toBe(true);
  lead.setup.show({ ...CARD, goal: "A first try" });
  lead.setup.show(CARD);
  await expect(page.getByText("An earlier setup")).toBeVisible();
  await expect(page.getByText(/Game_Root, game_backend, game_app/)).toBeVisible();
  await shot("03-card");
  await page.getByRole("button", { name: "Edit names" }).click();
  await page.getByLabel("Folder for Backend").fill("server");
  await expect(page.getByLabel("Repository for server")).toHaveValue("game_server");
  await shot("04-edit");
  rig.makeRepo("alice/game_app"); // someone took the name meanwhile
  await page.getByRole("button", { name: "Create the project" }).click();

  await expect(page.getByText(/alice\/game_app is on GitHub already/)).toBeVisible({ timeout: 30_000 });
  await shot("05-failed");
  await page.getByLabel("Repository for app").fill("game_phone");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("The lead fills in the docs")).toBeVisible({ timeout: 60_000 });
  await shot("06-docs");
  const root = join(rig.place, "Game");
  expect(readFileSync(join(root, ".gitmodules"), "utf8")).toContain("game_phone");
  expect(existsSync(join(root, "server", "CLAUDE.md"))).toBe(true);
  await expect.poll(() => rig.leads.get("game")!.setup.state).toBe("writing");
  // The host runs again and the app is back in it by itself.
  await expect(page.locator(".statusbar")).toContainText("Game on", { timeout: 15_000 });
  rig.leads.get("game")!.setup.done();
  await expect(page.getByText("Game is ready.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Questions" })).toBeVisible();
  await shot("07-ready");
  // The conversation stays in Planning (product decision 5).
  await page.getByRole("button", { name: "Planning", exact: true }).click();
  await page.getByRole("list", { name: "Topics" }).getByRole("button", { name: "Set up Game" }).click();
  await expect(page.getByText("A daily puzzle game for people on the bus.")).toBeVisible();
  await page.getByRole("button", { name: "Invite people" }).click();
  await expect(page.getByRole("table", { name: "Access" })).toBeVisible();
});

test("cancels a setup, leaving nothing behind", async () => {
  await startProject("Notes");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText(/Tell me about Notes/)).toBeVisible({ timeout: 15_000 });
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("The setup of Notes was cancelled.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Projects" })).not.toContainText("Notes");
  await expect.poll(() => existsSync(join(rig.place, "Notes")), { timeout: 15_000 }).toBe(false);
});

test("makes a local project and publishes it later", async () => {
  await startProject("Tool");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText(/Tell me about Tool/)).toBeVisible({ timeout: 15_000 });
  rig.leads.get("tool")!.setup.show({ ...CARD, layout: "single", projects: [CARD.projects[0]!] });
  await page.getByLabel("Create on GitHub").uncheck();
  await page.getByRole("button", { name: "Create the project" }).click();
  await expect(page.getByText("The lead fills in the docs")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => rig.leads.get("tool")!.setup.state).toBe("writing");
  rig.leads.get("tool")!.setup.done();
  await expect(page.getByText("Tool is ready.")).toBeVisible();
  await page.getByRole("button", { name: "Hub", exact: true }).click();
  const card = page.getByLabel("Project Tool");
  await card.getByRole("button", { name: "Publish to GitHub" }).click();
  await expect(card.getByLabel("Root repository")).toHaveValue("Tool");
  await shot("08-publish");
  await card.getByRole("button", { name: "Create on GitHub" }).click();
  await expect.poll(() => existsSync(join(rig.github, "alice", "Tool.git", "refs")), { timeout: 30_000 }).toBe(true);
  await expect(card.getByRole("button", { name: "Publish to GitHub" })).toHaveCount(0);
  await expect(card.getByText(/Publishing to GitHub/)).toHaveCount(0, { timeout: 30_000 });
});
