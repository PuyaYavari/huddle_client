// Client 0008 decision 7: one line saying why a build job failed, read from the end of its output.
// Best effort: recognises Gradle, JUnit, javac, game test and Windows shell messages; otherwise
// the first line after Gradle's "What went wrong", else nothing (the output is still there to read).

export function failureReason(tail: string): string | null {
  const lines = tail.split(/\r?\n/).map((l) => l.trim());
  const failedTests = lines.map((l) => /^(\S+) > (\S+?)(?:\(\))? FAILED$/.exec(l)).filter((m): m is RegExpExecArray => !!m);
  if (failedTests.length) {
    const names = failedTests.map((m) => m[2]!);
    const shown = names.slice(0, 2).join(", ") + (names.length > 2 ? ` and ${names.length - 2} more` : "");
    return `${names.length} test${names.length > 1 ? "s" : ""} failed: ${shown}`;
  }
  const gameTest = lines.map((l) => /\]: (\S+) failed at [^!]*! (.*)$/.exec(l)).find((m) => m);
  if (gameTest) return `Game test ${gameTest[1]} failed: ${gameTest[2]}`;
  const javac = lines.find((l) => /\.java:\d+: error: /.test(l));
  if (javac) return `Compile error: ${javac.replace(/^.*[\\/]/, "")}`;
  const notFound = lines.find((l) => /is not recognized as an internal or external command/.test(l));
  if (notFound) return notFound.replace(/,$/, "");
  const path = lines.find((l) => /cannot find the (path|file) specified/i.test(l));
  if (path) return path;
  const wrong = lines.findIndex((l) => l === "* What went wrong:");
  if (wrong >= 0) {
    const next = lines.slice(wrong + 1).find((l) => l && !l.startsWith("*"));
    if (next) {
      const detail = lines.slice(wrong + 1).find((l) => l.startsWith(">"));
      return detail && detail !== next ? `${next} ${detail.replace(/^>\s*/, "")}` : next.replace(/^>\s*/, "");
    }
  }
  return null;
}
