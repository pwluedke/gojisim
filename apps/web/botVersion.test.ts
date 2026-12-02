import { describe, expect, it } from "vitest";
import { botVersion } from "./botVersion";

const noGit = () => {
  throw new Error("not a git repository");
};

describe("botVersion (#365: BOT_VERSION from the commit, not a hand-edited line)", () => {
  it("is the commit's date and short SHA from git", () => {
    expect(botVersion({}, () => "2026-12-02-4b11814\n")).toBe(
      "2026-12-02-4b11814",
    );
  });

  it("without git, Railway's commit with the build's date", () => {
    expect(
      botVersion(
        { RAILWAY_GIT_COMMIT_SHA: "4b11814c0ffee000000000000000000000000000" },
        noGit,
        () => "2026-12-03",
      ),
    ).toBe("2026-12-03-4b11814");
  });

  it("with neither, dev", () => {
    expect(botVersion({}, noGit)).toBe("dev");
    // Git output that isn't a version (a broken repository) counts as no git.
    expect(botVersion({}, () => "fatal: bad object")).toBe("dev");
  });

  it("this checkout's own version has the date first, as /results reads it", () => {
    expect(botVersion()).toMatch(/^\d{4}-\d{2}-\d{2}-[0-9a-f]{7,}$/);
  });
});
