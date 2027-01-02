// The desktop app's main process (client 0004): one window (isolated from Node; it gets
// snapshots and calls the actions in shared/api.ts), the tray (decision 11: closing the window
// keeps the app connected), getting noticed (decision 2: tray badge and a flashing taskbar
// button), dialogs, start with Windows, and updates from the host (decisions 6, 9).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, shell, Tray } from "electron";
import updaterPkg from "electron-updater";
import { CALLS, CHANNEL, type CallName, type HuddleApi } from "../shared/api.js";
import { ClientService, defaultPlace } from "./service.js";

const { autoUpdater } = updaterPkg;

// The app's own MinGit (decision 13), when packaged; in development git on the PATH is used.
const mingit = join(process.resourcesPath ?? "", "mingit", "cmd", "git.exe");
if (app.isPackaged && existsSync(mingit)) process.env.HUDDLE_GIT = mingit;

// Tests (and a second Huddle for another host) can run with their own data folder.
if (process.env.HUDDLE_USER_DATA) app.setPath("userData", process.env.HUDDLE_USER_DATA);

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const service = new ClientService(app.getVersion());
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

const icons = {
  normal: () => nativeImage.createFromPath(join(__dirname, "../../resources/tray.png")),
  attention: () => nativeImage.createFromPath(join(__dirname, "../../resources/tray-attention.png")),
  offline: () => nativeImage.createFromPath(join(__dirname, "../../resources/tray-offline.png")),
  app: () => nativeImage.createFromPath(join(__dirname, "../../resources/icon.png")),
};

function createWindow(show = true): void {
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: "Huddle",
    icon: icons.app(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1b1d21" : "#f7f7f8",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once("ready-to-show", () => {
    if (show) win?.show();
  });
  // Closing hides to the tray (decision 11); quitting is in the tray menu.
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win?.hide();
    }
  });
  win.on("focus", () => win?.flashFrame(false));
  // Links from host text never open inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(__dirname, "../renderer/index.html"));
}

function showWindow(): void {
  if (!win) createWindow();
  win!.show();
  if (win!.isMinimized()) win!.restore();
  win!.focus();
}

/** Something needs the developer: a command or an approval, questions waiting (decision 2), or the lead's planning replies (client 0005 decision 5). */
function attention(): { count: number; urgent: boolean; unread: number } {
  const s = service.snapshot().session;
  if (!s) return { count: 0, urgent: false, unread: 0 };
  const asking = s.commands.filter((c) => c.phase === "asking").length;
  const unread = Object.values(s.planning.unread).reduce((a, b) => a + b, 0);
  const urgent = asking > 0 || s.approvals.length > 0 || s.collisions.length > 0;
  return { count: s.waiting.count + asking + s.approvals.length + s.collisions.length + (s.batch ? 1 : 0) + unread, urgent, unread };
}

let lastUrgent = false;
let lastUnread = 0;
function refreshTray(): void {
  if (!tray) return;
  const snap = service.snapshot();
  const s = snap.session;
  const { count, urgent, unread } = attention();
  const offline = !s || s.connection !== "connected";
  tray.setImage(offline ? icons.offline() : count > 0 ? icons.attention() : icons.normal());
  const state = !s ? "not joined" : s.connection === "connected" ? `connected to ${snap.host?.replace(/^ws:\/\/|\/ws$/g, "")}` : s.connection;
  tray.setToolTip(`Huddle: ${state}${count ? ` · ${count} waiting for you` : ""}`);
  win?.setOverlayIcon(count > 0 ? icons.attention() : null, count > 0 ? `${count} waiting` : "");
  // Flash the taskbar button when something urgent arrives and the window isn't in front.
  // A new planning reply flashes it too, without a banner (client 0005 decision 5).
  if (((urgent && !lastUrgent) || unread > lastUnread) && win && !win.isFocused()) win.flashFrame(true);
  lastUrgent = urgent;
  lastUnread = unread;
}

function createTray(): void {
  tray = new Tray(icons.offline());
  tray.on("click", showWindow);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Huddle", click: showWindow },
      { type: "separator" },
      {
        label: "Quit Huddle",
        click: () => {
          quitting = true;
          service.stop();
          app.quit();
        },
      },
    ]),
  );
  refreshTray();
}

// ---- updates from the host (decisions 6, 9) ------------------------------------------

function pointUpdater(source: { host: string; token: string }): void {
  if (!app.isPackaged) return; // nothing to update in development
  const base = source.host.replace(/^ws:/, "http:").replace(/\/ws$/, "");
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.setFeedURL({ provider: "generic", url: `${base}/app/` });
  autoUpdater.requestHeaders = { Authorization: `Bearer ${source.token}` };
  void autoUpdater.checkForUpdates().catch((e: Error) => service.setUpdate({ state: "error", error: e.message }));
}

autoUpdater.on("download-progress", (p) => service.setUpdate({ state: "downloading", percent: Math.round(p.percent) }));
autoUpdater.on("update-downloaded", () => service.setUpdate({ state: "ready" }));
autoUpdater.on("error", (e) => service.setUpdate({ state: "error", error: e.message }));

service.on("updateSource", pointUpdater);
// A build ready to try, or the agents stopped (client 0008, product 0007 decision 4).
service.on("notice", (n) => {
  if (!Notification.isSupported()) return;
  const note = new Notification({ title: n.title, body: n.text });
  note.on("click", () => {
    showWindow();
    void service.openProject(n.projectId);
  });
  note.show();
});

// ---- the bridge (client 0004 "Design") --------------------------------------------------

const handlers: Record<CallName, (...args: never[]) => unknown> = {
  snapshot: () => service.snapshot(),
  parseInvite: (text: string) => service.parseInvite(text),
  defaultPlace: () => defaultPlace(),
  pickFolder: async (current: string, title?: string) => {
    const r = await dialog.showOpenDialog(win!, { title: title ?? "Where should Huddle put your copies of the projects?", defaultPath: current, properties: ["openDirectory", "createDirectory", "promptToCreate"] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  },
  checkPlace: (place: string) => service.checkPlace(place),
  join: (req: Parameters<HuddleApi["join"]>[0]) => service.join(req),
  chooseFolder: (place: string) => service.chooseFolder(place),
  retryCopy: () => service.retryCopy(),
  runChecks: () => service.runChecks(),
  setSettings: (patch: Parameters<HuddleApi["setSettings"]>[0]) => {
    const s = service.setSettings(patch);
    nativeTheme.themeSource = s.theme;
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.startWithWindows, args: ["--hidden"] });
  },
  moveFolder: (place: string) => service.moveFolder(place),
  leaveHost: () => service.leaveHost(),
  openFolder: async () => {
    const f = service.snapshot().folder;
    if (f && existsSync(f)) await shell.openPath(f);
  },
  openProject: (id: string) => service.openProject(id),
  showPicker: () => service.showPicker(),
  hubRequest: (m: Parameters<HuddleApi["hubRequest"]>[0]) => service.hubRequest(m),
  useHere: () => service.useHere(),
  pairPhone: () => service.pairPhone(),
  removeDevice: (kind: "pc" | "phone") => service.removeDevice(kind),
  requestBatch: () => service.getSession()?.requestBatch(),
  setDraft: (id: number, d: Parameters<HuddleApi["setDraft"]>[1]) => service.getSession()?.setDraft(id, d),
  submit: (next: boolean) => service.getSession()?.submit(next) ?? false,
  stopBatch: () => service.getSession()?.stopBatch() ?? false,
  clarify: (id: number, text: string) => service.getSession()?.clarify(id, text),
  collisionChoice: (id: number, c: "mine" | "theirs" | "owner") => service.getSession()?.collisionChoice(id, c),
  collisionDecide: (id: number, d: Parameters<HuddleApi["collisionDecide"]>[1]) => service.getSession()?.collisionDecide(id, d),
  messageLead: (text: string) => service.getSession()?.messageLead(text),
  decideCommand: (id: number, d: "once" | "always" | "declined", reason?: string) => service.getSession()?.decideCommand(id, d, reason),
  reportCommand: (id: number, text: string) => service.getSession()?.reportCommand(id, text),
  stopCommand: (id: number) => service.getSession()?.stopCommand(id),
  recommend: (note: string) => service.getSession()?.recommend(note),
  approvalDecision: (id: number, ok: boolean, note?: string) => service.getSession()?.approvalDecision(id, ok, note),
  ownerRequest: (m: Parameters<HuddleApi["ownerRequest"]>[0]) => service.getSession()?.ownerRequest(m) ?? { error: "not connected" },
  refreshOverview: () => service.getSession()?.requestOverviewRefresh(),
  planningVisible: (v: boolean) => service.getSession()?.setPlanningVisible(v),
  openTopic: (id: number) => service.getSession()?.openTopic(id),
  startTopic: (spec: Parameters<HuddleApi["startTopic"]>[0]) => service.getSession()?.startTopic(spec),
  sendTopic: (text: string) => service.getSession()?.sendTopic(text),
  applyProposal: (id: number) => service.getSession()?.applyProposal(id),
  rejectProposal: (id: number, reason?: string) => service.getSession()?.rejectProposal(id, reason),
  reorderPlan: (keys: string[]) => service.getSession()?.reorder(keys),
  loadSetup: () => service.getSession()?.loadSetup(),
  showSetup: () => service.getSession()?.showSetup(),
  confirmSetup: (...a: Parameters<HuddleApi["confirmSetup"]>) => service.getSession()?.confirmSetup(...a) ?? "not connected",
  downloadUpdate: () => {
    const src = service.updateSourceNow();
    if (!app.isPackaged) return service.setUpdate({ state: "error", error: "updates work in the installed app only" });
    if (src) pointUpdater(src);
    service.setUpdate({ state: "downloading", percent: 0 });
    void autoUpdater.downloadUpdate().catch((e: Error) => service.setUpdate({ state: "error", error: e.message }));
  },
  installUpdate: () => {
    quitting = true;
    autoUpdater.quitAndInstall(false, true);
  },
  copyText: (text: string) => clipboard.writeText(text),
};

ipcMain.handle(CHANNEL.call, async (event, name: string, args: unknown[]) => {
  // Only the app's own window may call, and only the listed actions.
  if (!win || event.sender !== win.webContents) throw new Error("not allowed");
  if (!(CALLS as readonly string[]).includes(name)) throw new Error(`unknown action ${name}`);
  return (handlers[name as CallName] as (...a: unknown[]) => unknown)(...(Array.isArray(args) ? args : []));
});

// Snapshots go to the window at most every 50 ms (command output can change many times a second).
let pushTimer: NodeJS.Timeout | null = null;
service.on("changed", () => {
  refreshTray();
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    win?.webContents.send(CHANNEL.pushed, service.snapshot());
  }, 50);
});

app.on("second-instance", showWindow);
app.on("window-all-closed", () => {
  // Stay in the tray (decision 11).
});
app.on("before-quit", () => {
  quitting = true;
});

void app.whenReady().then(() => {
  app.setAppUserModelId("com.puyayavari.huddle");
  // The window's prefers-color-scheme follows this (client 0004 decision 15).
  nativeTheme.themeSource = service.snapshot().settings.theme;
  createWindow(!process.argv.includes("--hidden"));
  createTray();
  service.start();
});
