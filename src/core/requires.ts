// What a codebase's commands need on this machine (client 0004 decision 12): huddle.json names
// known tools with a minimum version, e.g. {"java": ">=17"}. The app finds each tool, reads its
// version and gives an install hint when it's missing or too old. More tools can be added here.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export interface ToolCheck {
  tool: string;
  /** What huddle.json asks for, e.g. ">=17". */
  need: string;
  /** The version found (major.minor...), or null when the tool isn't there. */
  found: string | null;
  ok: boolean;
  /** Where it was found (for the screen), or why it couldn't be checked. */
  detail: string;
  /** How to install or fix it, when not ok. */
  hint?: string;
}

interface Tool {
  label: string;
  /** Executables to try, in order (e.g. JAVA_HOME's java first, as Gradle does). */
  candidates(env: NodeJS.ProcessEnv): string[];
  args: string[];
  /** Reads the version from stdout + stderr. */
  parse(output: string): string | null;
  hint: (need: string) => string;
}

const exe = (name: string) => (process.platform === "win32" ? `${name}.exe` : name);

export const TOOLS: Record<string, Tool> = {
  java: {
    label: "Java (JDK)",
    candidates: (env) => [...(env.JAVA_HOME ? [join(env.JAVA_HOME, "bin", exe("java"))] : []), "java"],
    args: ["-version"],
    // `openjdk version "21.0.2"`, `java version "1.8.0_401"` (Java 8 reports as 1.8)
    parse: (out) => {
      const m = /version "(\d+)(?:\.(\d+))?[^"]*"/.exec(out);
      if (!m) return null;
      return m[1] === "1" && m[2] ? m[2] : m[1]!;
    },
    hint: (need) =>
      `Install a JDK ${minOf(need) ?? ""}+ (e.g. \`winget install EclipseAdoptium.Temurin.21.JDK\`), then restart Huddle. If an older Java is still found, point JAVA_HOME at the new one.`,
  },
  node: {
    label: "Node.js",
    candidates: () => ["node"],
    args: ["--version"],
    parse: (out) => /v?(\d+\.\d+(?:\.\d+)?)/.exec(out)?.[1] ?? null,
    hint: (need) => `Install Node.js ${minOf(need) ?? ""}+ (e.g. \`winget install OpenJS.NodeJS.LTS\`), then restart Huddle.`,
  },
  python: {
    label: "Python",
    candidates: () => ["python", "python3"],
    args: ["--version"],
    parse: (out) => /Python (\d+\.\d+(?:\.\d+)?)/.exec(out)?.[1] ?? null,
    hint: (need) => `Install Python ${minOf(need) ?? ""}+ (e.g. \`winget install Python.Python.3.13\`), then restart Huddle.`,
  },
  dotnet: {
    label: ".NET SDK",
    candidates: () => ["dotnet"],
    args: ["--version"],
    parse: (out) => /(\d+\.\d+(?:\.\d+)?)/.exec(out)?.[1] ?? null,
    hint: (need) => `Install the .NET SDK ${minOf(need) ?? ""}+ (e.g. \`winget install Microsoft.DotNet.SDK.9\`), then restart Huddle.`,
  },
};

/** ">=17", ">= 17.0" or "17" → [17] / [17, 0]; null when it can't be read. */
function minOf(need: string): string | null {
  const m = /^\s*(?:>=\s*)?(\d+(?:\.\d+)*)\s*$/.exec(need);
  return m ? m[1]! : null;
}

/** Whether `found` (e.g. "21.0.2") meets `need` (e.g. ">=17"). */
export function meets(found: string, need: string): boolean {
  const min = minOf(need);
  if (!min) return false;
  const a = found.split(".").map(Number);
  const b = min.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

export type Runner = (file: string, args: string[], env: NodeJS.ProcessEnv) => Promise<string | null>;

/** Runs a tool and returns stdout + stderr, or null when it can't be started. */
const defaultRunner: Runner = (file, args, env) =>
  new Promise((resolve) => {
    execFile(file, args, { env, timeout: 15_000, windowsHide: true }, (err, stdout, stderr) => {
      const out = `${stdout}${stderr}`;
      // `java -version` writes to stderr and exits 0; a missing program is ENOENT.
      if (err && (err as NodeJS.ErrnoException).code === "ENOENT") return resolve(null);
      resolve(out || null);
    });
  });

export async function checkRequires(requires: Record<string, string>, env: NodeJS.ProcessEnv = process.env, run: Runner = defaultRunner): Promise<ToolCheck[]> {
  const results: ToolCheck[] = [];
  for (const [tool, need] of Object.entries(requires)) {
    const t = TOOLS[tool];
    if (!t) {
      results.push({ tool, need, found: null, ok: true, detail: `Huddle can't check "${tool}" yet; skipped.` });
      continue;
    }
    if (!minOf(need)) {
      results.push({ tool, need, found: null, ok: true, detail: `"${need}" isn't a version Huddle understands (use e.g. ">=17"); skipped.` });
      continue;
    }
    let found: string | null = null;
    let where = "";
    for (const c of t.candidates(env)) {
      if ((c.includes("/") || c.includes("\\")) && !existsSync(c)) continue;
      const out = await run(c, t.args, env);
      const v = out ? t.parse(out) : null;
      if (v) {
        found = v;
        where = c;
        break;
      }
    }
    const ok = found !== null && meets(found, need);
    results.push({
      tool,
      need,
      found,
      ok,
      detail: found ? `${t.label} ${found} (${where})` : `${t.label} not found`,
      ...(ok ? {} : { hint: t.hint(need) }),
    });
  }
  return results;
}

/** One line per problem, for a command's warning. */
export function describeMissing(checks: ToolCheck[]): string[] {
  return checks.filter((c) => !c.ok).map((c) => `${TOOLS[c.tool]?.label ?? c.tool} ${c.need} needed; ${c.found ? `found ${c.found}` : "not found"}.`);
}
