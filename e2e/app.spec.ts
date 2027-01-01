// The desktop app end to end (client 0004 decision 20, client 0006): the built app against a real
// hub on localhost with two projects; SampleGame's host runs in this process so the test can play
// the lead. Setup with a pasted invite message, the project picker and switcher, the hub owner's
// Hub section, a question batch step by step to the review
// page and submit, a command with approval, live output and a report, the conversation with
// the lead, the owner's invite and developer screens, the update banner, Progress and
// Planning with the test playing the lead (client 0005). Screenshots of each
// step go to test-results/screens.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { CommandCenter, type CommandOutcome } from "../../host/server/dist/commands.js";
import { Desk } from "../../host/server/dist/desk.js";
import { Host } from "../../host/server/dist/host.js";
import { Planning } from "../../host/server/dist/planning.js";
import { Store } from "../../host/server/dist/store.js";
import { Hub } from "../../hub/dist/hub.js";
import { InProcessProject } from "../../hub/dist/inprocess.js";
import { HubStore } from "../../hub/dist/store.js";
import { inviteMessage } from "../src/core/invite.js";

const client = resolve(import.meta.dirname, "..");
const shots = join(client, "test-results", "screens");
mkdirSync(shots, { recursive: true });
const g = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let base: string;
let store: Store;
let host: Host;
let hub: Hub;
let hubStore: HubStore;
/** Who runs the app on the hub's own computer (the codebase itself, no copy). */
const localPeople = new Set<string>();
let desk: Desk;
let commands: CommandCenter;
let planning: Planning;
let address: string;

/** A milestone checklist with `done` of `total` ticked. */
const ms = (done: number, total: number) => Array.from({ length: total }, (_, i) => ({ text: ["discussed", "documents agreed", "built", "tested", "confirmed"][i] ?? `step ${i}`, done: i < done }));

test.beforeAll(async () => {
  if (!existsSync(join(client, "out", "main", "index.cjs"))) throw new Error("build the app first: npm run build:app");
  base = mkdtempSync(join(tmpdir(), "huddle-e2e-"));
  const codebase = join(base, "SampleGame");
  mkdirSync(codebase);
  g(codebase, "init", "-q", "-b", "master");
  g(codebase, "config", "user.email", "t@example.com");
  g(codebase, "config", "user.name", "t");
  writeFileSync(join(codebase, "README.md"), "# Sample game\n");
  mkdirSync(join(codebase, "features", "0008"), { recursive: true });
  writeFileSync(join(codebase, "features", "0008", "README.md"), "# 0008 Villagers\n");
  writeFileSync(
    join(codebase, "huddle.json"),
    JSON.stringify({
      commands: { "run-game": { run: `node -e "for (let i = 1; i <= 20; i++) setTimeout(() => console.log('tick ' + i), i * 150)"`, files: ["README.md"] } },
      requires: { node: ">=18", java: ">=99" },
    }),
  );
  g(codebase, "add", "-A");
  g(codebase, "commit", "-qm", "sample");
  store = new Store(":memory:");
  desk = new Desk({ store, codebase });
  // SampleGame's host, made when the hub wakes the project, with the hub's pass key (host 0007).
  const build = (hubKey: Buffer) => {
    host = new Host({ store, listen: [{ host: "127.0.0.1", port: 0 }], codebase, desk, hubKey });
    commands = new CommandCenter({ store, codebase, dataDir: join(base, "data"), send: (id, m) => host.sendTo(id, m as never) });
    host.use(commands);
    planning = new Planning({ store, codebase, broadcast: (m) => host.broadcast(m), sendToOwner: (m) => host.sendToOwner(m), queue: () => desk.queue(), pushDelayMs: 50 });
    host.use(planning);
    // The overview as a lead would have written it (host 0006 decision 1).
    planning.setFeature({ key: "product/0003", level: "product", group: "Villager AI", name: "Villager AI: mind", status: "In progress (Puya)", description: "Villagers that **plan their day**: work, eat, sleep.\n\n- brain first\n- then offline life", milestones: ms(3, 5), docs: [] });
    planning.setFeature({ key: "mod/0007", level: "project", parent: "product/0003", name: "Villager brain", status: "Done", description: "The brain.", milestones: ms(5, 5), docs: [] });
    planning.setFeature({ key: "mod/0008", level: "project", parent: "product/0003", name: "Offline life", status: "Discussing", description: "Life goes on while nobody's near.", milestones: ms(1, 5), docs: ["features/0008/README.md"] });
    planning.setFeature({ key: "product/0002", level: "product", name: "Safe districts", status: "Done", description: "Walls and guards.", milestones: ms(5, 5), docs: [] });
    planning.setFeature({ key: "plan/languages", level: "plan", name: "Languages", status: "Not scheduled", description: "Translations.", milestones: [], docs: [] });
    planning.setPlanOrder(["product/0003", "plan/languages"]);
    return host;
  };
  // A second project, with a plain host, for the picker and the switcher (client 0006).
  const other = join(base, "Other");
  mkdirSync(other);
  g(other, "init", "-q", "-b", "master");
  writeFileSync(join(other, "README.md"), "# Other\n");
  g(other, "add", "-A");
  g(other, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "other");
  hubStore = new HubStore(join(base, "hub", "hub.db"));
  hubStore.addProject({ id: "samplegame", name: "SampleGame", root: codebase, dataDir: join(base, "sg-data") }, new Date());
  hubStore.addProject({ id: "other", name: "Other", root: other, dataDir: join(base, "other-data") }, new Date());
  hub = new Hub({
    store: hubStore,
    dataDir: join(base, "hub"),
    listen: [{ host: "127.0.0.1", port: 0 }],
    hostCli: "unused",
    lead: false,
    pushDelayMs: 50,
    appWatchMs: 200,
    // Everything connects from this computer; the owner's test acts as the hub's own, the developer's as another one (decision 18).
    isLocal: (_remote, person) => localPeople.has(person.name),
    processFactory: (project, opts) =>
      new InProcessProject(project, opts, (hubKey) =>
        project.id === "samplegame" ? build(hubKey) : new Host({ store: new Store(":memory:"), listen: [{ host: "127.0.0.1", port: 0 }], codebase: project.root, desk: undefined, hubKey }),
      ),
  });
  const [bound] = await hub.start();
  address = `ws://127.0.0.1:${bound!.port}/ws`;
});

test.afterAll(async () => {
  await hub?.stop();
  store?.close();
});

async function launch(name: string): Promise<{ app: ElectronApplication; page: Page }> {
  const home = join(base, `${name}-config`);
  const env = { ...process.env, HUDDLE_CLIENT_HOME: home, HUDDLE_USER_DATA: join(base, `${name}-userdata`), ELECTRON_RENDERER_URL: "" };
  // HUDDLE_E2E_EXE=release/win-unpacked/Huddle.exe tries the packaged app instead, with git taken
  // off its PATH, so it has to use the MinGit it brings (decision 13).
  const exe = process.env.HUDDLE_E2E_EXE;
  if (exe)
    for (const k of Object.keys(env).filter((k) => k.toLowerCase() === "path"))
      env[k] = env[k]!.split(";").filter((d) => !existsSync(join(d, "git.exe"))).join(";");
  const app = await electron.launch(
    exe
      ? { executablePath: resolve(client, exe), args: [], env }
      : { args: [client], cwd: client, env }, // the folder: Electron reads package.json (main, version) as the installed app does
  );
  const page = await app.firstWindow();
  page.on("pageerror", (e) => console.log(`[${name} window error]`, e.message, e.stack?.split("\n").slice(0, 6).join(" | ")));
  page.on("console", (m) => m.type() === "error" && console.log(`[${name} console]`, m.text()));
  await page.setViewportSize({ width: 1100, height: 760 });
  return { app, page };
}

/** Closes the app; a close that hangs (seen twice, not reproduced since) is logged and the app killed, so the run ends. */
async function closeApp(app: ElectronApplication, name: string): Promise<void> {
  const closed = await Promise.race([app.close().then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 15_000))]);
  if (!closed) {
    console.log(`[${name}] the app didn't close within 15 s; killing it`);
    app.process().kill();
  }
}

const shot = (page: Page, name: string) => page.screenshot({ path: join(shots, `${name}.png`) });

/** Joins the hub with an invite and opens SampleGame; `place` is where copies go (decision 16), none on the hub's computer (decision 18). */
async function join_(page: Page, name: string, role: "owner" | "developer", place?: string) {
  const { code, expiresAt } = hubStore.createInvite(
    { name, hubOwner: role === "owner", grants: role === "owner" ? [] : [{ projectId: "samplegame", role }] },
    new Date(),
  );
  await expect(page.getByRole("heading", { name: "Welcome to Huddle" })).toBeVisible();
  await page.getByPlaceholder(/Join Huddle/).fill(inviteMessage(address, code, expiresAt));
  await expect(page.getByPlaceholder("Code", { exact: true })).toHaveValue(code);
  await shot(page, `${name}-01-setup-invite`);
  await page.getByRole("button", { name: "Join" }).click();
  // The picker (client 0006): the projects this person may open.
  await expect(page.getByRole("heading", { name: "Your projects" })).toBeVisible();
  await shot(page, `${name}-01b-projects`);
  await page.getByRole("list", { name: "Projects" }).getByRole("listitem").filter({ hasText: "SampleGame" }).click();
  if (place) {
    await expect(page.getByRole("heading", { name: "Where should your copy of SampleGame go?" })).toBeVisible({ timeout: 15_000 });
    await page.getByLabel("Place").fill(place);
    await expect(page.getByText("The code goes into")).toContainText(join(place, "SampleGame"));
    await shot(page, `${name}-02-setup-folder`);
    await page.getByRole("button", { name: "Get the code" }).click();
  }
  await expect(page.getByRole("button", { name: "Project: SampleGame" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Questions" })).toBeVisible();
}

test("a developer: setup, questions, a command, messages, an update", async () => {
  const { app, page } = await launch("adrian");
  try {
    await join_(page, "Adrian", "developer", join(base, "adrian-place"));
    await expect(page.getByText("No questions waiting")).toBeVisible();
    // The code comes at once, and the copy refuses commits and pushes (decisions 16, 17).
    const copy = join(base, "adrian-place", "SampleGame");
    await expect.poll(() => existsSync(join(copy, "README.md")), { timeout: 20_000 }).toBe(true);
    await expect(page.getByText("Getting the code")).toHaveCount(0, { timeout: 20_000 });
    writeFileSync(join(copy, "README.md"), "# Sample game, changed\n");
    g(copy, "add", "-A");
    expect(() => g(copy, "-c", "user.name=A", "-c", "user.email=a@b", "commit", "-qm", "mine")).toThrow(/don't commit or push/);
    expect(() => g(copy, "push", "origin", "HEAD:refs/heads/x")).toThrow();
    g(copy, "reset", "-q");
    g(copy, "checkout", "--", "README.md");
    await shot(page, "adrian-03-idle");

    // Questions, step by step (decisions 1, 13)
    desk.ask({ topic: "features/0008/README.md", text: "Which villager AI should guards use?", options: ["Patrol routes (Recommended)", "Stand at posts"], group: "g1" });
    desk.ask({ topic: "features/0008/README.md", text: "Which jobs should villagers have?", options: ["Farmer (Recommended)", "Smith", "Guard"], multiSelect: true, group: "g1" });
    await expect(page.getByText("2 questions waiting for you")).toBeVisible();
    await page.getByRole("button", { name: "Get next question batch" }).click();
    await expect(page.getByText("Which villager AI should guards use?")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Review" })).toBeDisabled();
    await shot(page, "adrian-04-question-1");
    // Choosing an option answers it and moves on (decision 13).
    await page.getByText("Stand at posts").click();
    await expect(page.getByText("Which jobs should villagers have?")).toBeVisible();
    await page.getByText("Farmer").click();
    await page.getByText("Smith").click();
    await page.getByPlaceholder("Your own answer").fill("Also a beekeeper");
    await shot(page, "adrian-05-question-2");
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("heading", { name: "Review your answers" })).toBeVisible();
    await shot(page, "adrian-06-review");
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByText("No questions waiting")).toBeVisible();
    const answers = store.db.prepare("SELECT summary FROM answers ORDER BY id").all() as { summary: string }[];
    expect(answers.map((a) => a.summary)).toEqual([expect.stringContaining("Stand at posts"), expect.stringMatching(/Farmer.*Smith.*beekeeper/)]);

    // A command with approval, live output and a report (decision 3), with the requires warning (decision 12)
    const outcome = new Promise<CommandOutcome>((done) => commands.once("outcome", done));
    const reported = new Promise<string>((done) => commands.once("report", (r: { text: string }) => done(r.text)));
    await commands.send({ developer: "Adrian", command: "run-game", why: "Try the new guards", askedBy: "lead" });
    await expect(page.getByRole("heading", { name: 'The host wants to run "run-game"' })).toBeVisible();
    await expect(page.getByText("This machine is missing what the command needs")).toBeVisible();
    await shot(page, "adrian-07-command-asks");
    await page.getByRole("button", { name: "Run once" }).click();
    await expect(page.locator(".output")).toContainText("tick 3", { timeout: 30_000 });
    await page.getByPlaceholder(/the new block shows/).fill("The guards patrol, looks good");
    await page.getByRole("button", { name: "Send report" }).click();
    await shot(page, "adrian-08-command-running");
    expect(await reported).toBe("The guards patrol, looks good");
    const result = await outcome;
    expect(result.exitCode).toBe(0);
    expect(result.files.some((f) => f.endsWith("README.md"))).toBe(true);
    await expect(page.getByText("History")).toBeVisible();
    await shot(page, "adrian-09-command-history");

    // The conversation with the lead (decisions 5, 10)
    await page.getByRole("button", { name: "Messages" }).click();
    await page.getByPlaceholder(/Write to the lead/).fill("Should guards sleep at night?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator(".bubble.me").last()).toContainText("Should guards sleep at night?");
    const msg = store.messageHistory(store.developerByName("Adrian")!.id).find((e) => e.kind === "message")!;
    desk.replyMessage(msg.ref, "Yes, in their guard house.");
    await expect(page.locator(".bubble.lead").last()).toContainText("in their guard house");
    await shot(page, "adrian-10-messages");

    // An update offered by the host (decision 9)
    const rel = join(base, "release");
    mkdirSync(rel, { recursive: true });
    writeFileSync(join(rel, "Huddle-Setup-9.9.9.exe"), "x");
    writeFileSync(join(rel, "latest.yml"), "version: 9.9.9\npath: Huddle-Setup-9.9.9.exe\n");
    hub.apps.publish(rel);
    await expect(page.getByText("Huddle 9.9.9 is available")).toBeVisible({ timeout: 10_000 });
    await shot(page, "adrian-11-update");

    // Settings: the checks (decision 12)
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByText(/java >=99/)).toBeVisible();
    await shot(page, "adrian-12-settings");
  } finally {
    await closeApp(app, "adrian");
  }
});

test("the owner: invites and developers", async () => {
  const { app, page } = await launch("puya");
  try {
    // The owner's app runs on the hub's computer: no folder step, the codebase itself (decision 18).
    localPeople.add("Puya");
    // Adrian joined in the developer's test; run alone, this test adds him.
    if (!hubStore.people().some((p) => p.name === "Adrian"))
      hubStore.redeemInvite(hubStore.createInvite({ name: "Adrian", grants: [{ projectId: "samplegame", role: "developer" }] }, new Date()).code, "laptop", new Date());
    await join_(page, "Puya", "owner");
    await page.getByRole("button", { name: "Changes" }).click();
    await expect(page.getByRole("heading", { name: "You're on the host's computer" })).toBeVisible();
    await page.locator(".statusbar").getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { name: "The codebase" })).toBeVisible();
    await expect(page.getByText(join(base, "SampleGame"))).toBeVisible();
    await expect(page.getByRole("button", { name: "Move…" })).toHaveCount(0);
    await shot(page, "puya-00-local-settings");
    // The hub owner's Hub section (client 0006 decision 1): projects, an invite with a project, access.
    await page.getByRole("button", { name: "Hub" }).click();
    await expect(page.getByLabel("Project SampleGame")).toContainText("running");
    await expect(page.getByLabel("Project Other")).toContainText("asleep");
    await shot(page, "puya-01-hub-projects");
    await page.getByRole("button", { name: "Users" }).click();
    await page.getByLabel("Their name").fill("Sam");
    await page.getByLabel("Role on Other").selectOption("developer");
    await page.getByRole("button", { name: "Create invite" }).click();
    await expect(page.locator("pre.context")).toContainText("Code:");
    await expect(page.getByRole("row", { name: /Puya.*hub owner.*online/ })).toBeVisible();
    await shot(page, "puya-02-hub-users");
    await page.getByRole("button", { name: "Access" }).click();
    await expect(page.getByLabel("Adrian on SampleGame")).toHaveValue("developer");
    await page.getByLabel("Adrian on Other").selectOption("developer");
    await expect.poll(() => hubStore.roleOn(hubStore.people().find((p) => p.name === "Adrian")!.id, "other")).toBe("developer");
    await shot(page, "puya-02b-hub-access");

    // Switching projects (client 0006 decisions 1-3): Other wakes up, then back to SampleGame.
    await page.getByRole("button", { name: "Project: SampleGame" }).click();
    await expect(page.getByRole("menu")).toContainText("Other");
    await shot(page, "puya-02c-switcher");
    await page.getByRole("menuitem", { name: /Other/ }).click();
    await expect(page.getByRole("button", { name: "Project: Other" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Questions" })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Project: Other" }).click();
    await page.getByRole("menuitem", { name: /SampleGame/ }).click();
    await expect(page.getByRole("button", { name: "Project: SampleGame" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Progress" })).toBeVisible({ timeout: 15_000 });

    // Progress (client 0005 decision 2): tabs, bars, a row expanded.
    await page.getByRole("button", { name: "Progress" }).click();
    await page.getByRole("button", { name: /Villager AI: mind/ }).click();
    await expect(page.getByText("plan their day")).toBeVisible();
    await expect(page.getByRole("button", { name: /mod\/0008 Offline life/ })).toBeVisible();
    await shot(page, "puya-03-progress");
    // A change from the lead is highlighted (product 0003 decision 9).
    planning.setFeature({ key: "mod/0008", level: "project", parent: "product/0003", name: "Offline life", status: "Agreed", description: "Life goes on.", milestones: ms(2, 5), docs: ["features/0008/README.md"] });
    await expect(page.locator(".feature.highlight")).toHaveCount(1, { timeout: 5000 });

    // Planning (client 0005 decision 1): the order, a topic with the lead, a proposal applied.
    const toLead: string[] = [];
    planning.on("lead", (text) => toLead.push(text));
    await page.getByRole("button", { name: "Planning", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Feature order" })).toBeVisible();
    await page.getByPlaceholder("Write to the lead…").fill("Should Languages come before Villager AI?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Waiting for the lead…")).toBeVisible();
    await expect.poll(() => toLead.some((t) => t.includes("Should Languages come before Villager AI?"))).toBe(true);
    const topicId = planning.topicList().find((t) => t.subject === "Feature order")!.id;
    planning.leadReply(topicId, "Not yet:\n- translators aren't lined up\n- **Villager AI** is half done");
    planning.propose(topicId, "Languages after Villager AI", "Keeps the team on one thing", [{ what: "Plan order", before: "(Languages unscheduled)", after: "Villager AI, then Languages" }]);
    await expect(page.getByRole("heading", { name: "Proposal: Languages after Villager AI" })).toBeVisible();
    await shot(page, "puya-04-planning");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("The lead is making the change in the docs…")).toBeVisible();
    await expect.poll(() => toLead.some((t) => t.includes("APPLIED proposal"))).toBe(true);
    // Reorder with the arrows; the lead is asked to write it down (decision 7).
    // One feature at a time on the right (decision 8): its details, then its topic.
    const order = page.getByRole("list", { name: "Plan order" });
    await expect(order.locator("li").filter({ hasText: "Villager AI: mind" }).locator(".item-group")).toHaveText("Villager AI");
    await order.getByRole("button", { name: /Languages/ }).click();
    await expect(page.getByRole("heading", { name: "Languages" })).toBeVisible();
    await expect(page.getByText("Translations.")).toBeVisible();
    await shot(page, "puya-04b-planning-feature");
    await page.getByRole("button", { name: "Move Languages up" }).click();
    await expect.poll(() => planning.overview().order).toEqual(["plan/languages", "product/0003"]);
    // A long discussion scrolls by itself; the list and the message box stay on screen, the page never moves.
    await page.getByRole("list", { name: "Topics" }).getByRole("button", { name: "Feature order" }).click();
    for (let i = 1; i <= 25; i++) planning.leadReply(topicId, `Point ${i}: more about the order.\n- one\n- two`);
    await expect(page.getByText("Point 25: more about the order.")).toBeInViewport();
    await expect(page.getByPlaceholder("Write to the lead…")).toBeInViewport();
    await expect(page.getByRole("list", { name: "Plan order" })).toBeInViewport();
    expect(await page.locator("main.content").evaluate((m) => m.scrollTop)).toBe(0);
    expect(await page.locator(".conversation .messages").evaluate((m) => m.scrollHeight > m.clientHeight && m.scrollTop > 0)).toBe(true);
    await shot(page, "puya-04c-planning-long");
    // Dragging shows where the feature lands (decision 9).
    const rows = page.getByRole("list", { name: "Plan order" }).locator("li[draggable]");
    const from = await rows.filter({ hasText: "Villager AI: mind" }).boundingBox();
    const to = await rows.filter({ hasText: "Languages" }).boundingBox();
    await page.mouse.move(from!.x + 20, from!.y + from!.height / 2);
    await page.mouse.down();
    await page.mouse.move(to!.x + 20, to!.y + 4, { steps: 8 });
    await expect(page.locator(".order li.drop-before")).toHaveCount(1);
    await shot(page, "puya-04d-planning-drag");
    await page.mouse.up();
    await expect.poll(() => planning.overview().order).toEqual(["product/0003", "plan/languages"]);
    await expect.poll(() => toLead.some((t) => t.includes("dragged the plan into a new order"))).toBe(true);

    // Open questions by feature (product 0003 decision 10).
    desk.ask({ topic: "features/0008/README.md", text: "Do villagers sleep at night?", options: ["Yes (Recommended)", "No"] });
    await page.getByRole("button", { name: "Owner" }).click();
    await page.getByRole("button", { name: "Open questions" }).click();
    await expect(page.getByText("mod/0008 Offline life")).toBeVisible();
    await expect(page.getByText("Do villagers sleep at night?")).toBeVisible();
    await shot(page, "puya-05-questions-by-feature");
  } finally {
    await closeApp(app, "puya");
  }
});
