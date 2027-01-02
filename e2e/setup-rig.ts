// What the end-to-end tests of starting a project share (client 0009): a real hub with a fake gh
// (bare repositories in a folder, nothing reaches GitHub) whose projects' hosts run in this
// process with the real setup and planning, so the test can play the lead.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostSetup, HostToHub, SetupCard } from "@huddle/protocol";
import { Desk } from "../../host/server/dist/desk.js";
import { Host } from "../../host/server/dist/host.js";
import { Planning } from "../../host/server/dist/planning.js";
import { ProjectSetup } from "../../host/server/dist/setup.js";
import { Store } from "../../host/server/dist/store.js";
import { Hub, type HubOptions } from "../../hub/dist/hub.js";
import { InProcessProject } from "../../hub/dist/inprocess.js";
import { HubStore } from "../../hub/dist/store.js";

export const CARD: SetupCard = {
  goal: "A daily puzzle game for commuters: one puzzle a day, two minutes, and a score to compare.",
  users: "People on a bus with one hand free",
  layout: "multi",
  projects: [
    { name: "Backend", folder: "backend", role: "The API: puzzles and scores", stack: "Kotlin, Ktor" },
    { name: "App", folder: "app", role: "The phone app", stack: "Flutter" },
  ],
  decisions: ["Android first, because the team has Android phones"],
  undecided: ["Whether scores need an account"],
};

export interface Lead {
  setup: ProjectSetup;
  planning: Planning;
  /** What the lead was told. */
  told: string[];
}

export async function startRig(extra: Partial<HubOptions> & { dataDir?: string } = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "huddle-setup-e2e-")));
  // The projects' host data: never in this machine's real %LOCALAPPDATA%\\Huddle.
  process.env.HUDDLE_HOME = join(base, "hosts");
  const github = join(base, "github").replace(/\\/g, "/");
  const place = join(base, "projects");
  const dataDir = extra.dataDir ?? join(base, "hub");
  for (const d of [github, place, dataDir]) mkdirSync(d, { recursive: true });
  const store = new HubStore(join(dataDir, "hub.db"));
  store.setSetting("place", place);
  /** The lead of each project, while its host runs. */
  const leads = new Map<string, Lead>();
  const gh = async (args: string[]) => {
    const line = args.join(" ");
    if (line.startsWith("api user ")) return { code: 0, out: "alice", err: "" };
    if (line.startsWith("api user/orgs")) return { code: 0, out: "acme", err: "" };
    if (args[0] === "api") return existsSync(join(github, `${args[1]!.slice("repos/".length)}.git`)) ? { code: 0, out: "x", err: "" } : { code: 1, out: "", err: "gh: Not Found (HTTP 404)" };
    if (args[0] === "repo" && args[1] === "create") {
      makeRepo(args[2]!);
      return { code: 0, out: "", err: "" };
    }
    throw new Error(`unexpected gh ${line}`);
  };
  const makeRepo = (full: string) => {
    const dir = join(github, `${full}.git`);
    mkdirSync(dir, { recursive: true });
    execFileSync("git", ["init", "-q", "--bare", "-b", "master"], { cwd: dir });
  };
  const hub = new Hub({
    store,
    dataDir,
    listen: [{ host: "127.0.0.1", port: 0 }],
    hostCli: "unused",
    lead: false,
    pushDelayMs: 20,
    phones: { url: null, ready: false, hint: null },
    pushSender: async () => "sent" as const,
    gh,
    githubBase: github,
    processFactory: (project, opts) =>
      new InProcessProject(project, opts, (hubKey: Buffer, setup: HostSetup | undefined, toHub: (m: HostToHub) => void) => {
        mkdirSync(project.dataDir, { recursive: true });
        const hstore = new Store(join(project.dataDir, "host.db"));
        const desk = new Desk({ store: hstore, codebase: project.root });
        const host: Host = new Host({ store: hstore, listen: [{ host: "127.0.0.1", port: 0 }], codebase: project.root, desk, hubKey });
        const planning = new Planning({ store: hstore, codebase: project.root, broadcast: (m) => host.broadcast(m), sendToOwner: (m) => host.sendToOwner(m), queue: () => desk.queue(), pushDelayMs: 20 });
        host.use(planning);
        // As the host's CLI wires it.
        if (setup || ProjectSetup.unfinished(hstore)) {
          const s = new ProjectSetup({ store: hstore, planning, ...(setup ? { setup } : {}), sendToOwner: (m) => host.sendToOwner(m), toHub });
          host.use(s);
          s.begin();
          const told: string[] = [];
          planning.on("lead", (t) => told.push(t));
          s.on("lead", (t) => told.push(t));
          leads.set(project.id, { setup: s, planning, told });
        }
        const stop = host.stop.bind(host);
        host.stop = async () => {
          await stop();
          hstore.close();
        };
        return host;
      }),
    ...extra,
  });
  const port = (await hub.start())[0]!.port;
  return { base, github, place, store, hub, port, leads, makeRepo };
}
