// Client 0008 decision 7: the one-line reason a build job failed, from real Gradle / Windows output.
import { describe, expect, it } from "vitest";
import { failureReason } from "../src/renderer/src/screens/jobReason.js";

describe("failureReason", () => {
  it("names failed unit tests", () => {
    const tail = "> Task :test\n\nOfflineLifeTest > earlierHungerIsNotFedForFree() FAILED\n    org.opentest4j.AssertionFailedError at OfflineLifeTest.java:99\n\n53 tests completed, 1 failed\n\n> Task :test FAILED\n\n* What went wrong:\nExecution failed for task ':test'.";
    expect(failureReason(tail)).toBe("1 test failed: earlierHungerIsNotFedForFree");
  });
  it("says what a game test reported", () => {
    const tail = "[23:39:33] [Server thread/ERROR] [minecraft/LogTestReporter]: mod:villager/offline_shared_chest failed at -12, 4, 33! The first left 20 of 20 bread on tick 36\n* What went wrong:\nExecution failed for task ':runGameTestServer'.";
    expect(failureReason(tail)).toBe("Game test mod:villager/offline_shared_chest failed: The first left 20 of 20 bread on tick 36");
  });
  it("shows a compile error without the long path", () => {
    expect(failureReason("D:\\x\\src\\Needs.java:12: error: cannot find symbol\n1 error")).toBe("Compile error: Needs.java:12: error: cannot find symbol");
  });
  it("recognises Windows shell errors", () => {
    expect(failureReason("Already on 'x'\n'gradlew.bat' is not recognized as an internal or external command,\noperable program or batch file.")).toBe("'gradlew.bat' is not recognized as an internal or external command");
    expect(failureReason("The system cannot find the path specified.")).toBe("The system cannot find the path specified.");
  });
  it("falls back to Gradle's 'What went wrong'", () => {
    expect(failureReason("* What went wrong:\nExecution failed for task ':runGameTestServer'.\n> Process 'java.exe' finished with non-zero exit value 3\n\n* Try:")).toBe("Execution failed for task ':runGameTestServer'. Process 'java.exe' finished with non-zero exit value 3");
    expect(failureReason("something else")).toBeNull();
  });
});
