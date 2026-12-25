import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const script = resolve("scripts/publish-validated-automation-pr.sh");

// Real local Git history, index and worktrees. There is no remote, and all publication
// commands are intercepted. Stop at the push boundary, before any external service.
function replay(change: string, options: {
  overlap?: boolean; race?: boolean; fail?: string; runId?: string; attempt?: string; remoteStatus?: number;
} = {}) {
  const root = mkdtempSync(join(tmpdir(), "capone-publication-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (file: string, body: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), body, { mode: file.startsWith("bin/") ? 0o755 : 0o644 });
  };
  try {
    git("init", "-q", "-b", "main");
    git("config", "user.email", "local@example.invalid");
    git("config", "user.name", "Local test");
    write("src/App.tsx", "old");
    write("data/catalog.json", "old");
    git("add", ".");
    git("commit", "-qm", "collection base");
    const base = git("rev-parse", "HEAD");
    if (change === "link") {
      rmSync(join(root, "src/App.tsx"));
      symlinkSync("../data/catalog.json", join(root, "src/App.tsx"));
    } else if (change === "delete") {
      rmSync(join(root, "src/App.tsx"));
    } else if (change === "storage") {
      write("src/App.tsx", "localStorage.setItem('value', 'updated')");
    } else if (change !== "unchanged") {
      write("src/App.tsx", "new UI");
      if (change !== "ui") write(change, "other change");
    }
    git("add", ".");
    if (change !== "unchanged") git("commit", "-qm", "intervening merge");
    const main = git("rev-parse", "HEAD");
    git("switch", "--detach", "-q", base);
    write("data/catalog.json", "fresh");
    if (options.overlap) write("src/App.tsx", "conflict");
    git("add", ".");
    write("unstaged", "must not leak into validation");
    write("trace", "");
    write("bin/gh", "#!/bin/bash\nexit 97\n");
    write("bin/git", `#!/bin/bash
case "$1" in
  ls-remote) exit "$REMOTE_STATUS" ;;
  fetch)
    if [[ -e "$ROOT/fetched" && "$RACE" == 1 ]]; then
      exec "$GIT" update-ref refs/remotes/origin/main HEAD
    fi
    touch "$ROOT/fetched"
    exec "$GIT" update-ref refs/remotes/origin/main "$MAIN" ;;
  push) echo "$* $(git rev-parse HEAD)" >> "$ROOT/trace"; exit 91 ;;
  *) exec "$GIT" "$@" ;;
esac
`);
    write("bin/npm", `#!/bin/bash
set -e
[[ -z "$GH_TOKEN" && ! -e unstaged && "$(cat src/App.tsx)" == "new UI" && "$(cat data/catalog.json)" == fresh ]]
echo "$* $(git rev-parse HEAD)" >> "$ROOT/trace"
if [[ "$*" == "$FAIL" ]]; then exit 92; fi
`);
    const result = spawnSync("bash", [script], {
      cwd: root, encoding: "utf8", timeout: 10000,
      env: {
        PATH: `${root}/bin:${process.env.PATH}`, ROOT: root, MAIN: main,
        GIT: execFileSync("which", ["git"], { encoding: "utf8" }).trim(),
        RACE: options.race ? "1" : "0", FAIL: options.fail ?? "",
        REMOTE_STATUS: String(options.remoteStatus ?? 2),
        GITHUB_RUN_ID: options.runId ?? "781", GITHUB_RUN_ATTEMPT: options.attempt ?? "2",
        GH_TOKEN: "test-placeholder", GITHUB_REPOSITORY: "example/repo", GITHUB_REF: "refs/heads/main",
        GITHUB_WORKFLOW_REF: "example/repo/.github/workflows/capone-refresh-cycle.yml@refs/heads/main",
        AUTOMATION_DISPATCH_CI: "true", AUTOMATION_BRANCH: "automation/complete-refresh",
        AUTOMATION_COMMIT_MESSAGE: "refresh", AUTOMATION_PR_TITLE: "refresh", AUTOMATION_PR_BODY: "test",
      },
    });
    const head = git("rev-parse", "HEAD");
    const trace = readFileSync(join(root, "trace"), "utf8").trim();
    return { ...result, trace, head, main, parent: git("log", "-1", "--format=%P") };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe.skipIf(process.platform !== "linux")("consolidated refresh delivery replay", () => {
  it("validates the exact combined head once in a clean checkout before publication", () => {
    const result = replay("src/components/brands/BrandsIndex.tsx");
    expect(result.status, result.stderr).toBe(91);
    expect(result.parent).toBe(result.main);
    expect(result.trace).toBe(`test ${result.head}\nrun build ${result.head}\npush --set-upstream origin automation/complete-refresh-781-2 ${result.head}`);
  });

  it("keeps the original single validation when main did not advance", () => {
    const result = replay("unchanged", { attempt: "3" });
    expect(result.status, result.stderr).toBe(91);
    expect(result.trace).toBe(`push --set-upstream origin automation/complete-refresh-781-3 ${result.head}`);
  });

  it.each([{ runId: "" }, { runId: "3/4" }, { attempt: "0" }, { attempt: "one" }])("rejects invalid workflow identity %j", options => {
    const result = replay("unchanged", options);
    expect(result.stderr).toContain("Invalid consolidated refresh");
    expect(result.trace).toBe("");
  });

  it.each([0, 128])("stops when the per-run branch exists or cannot be checked (%s)", remoteStatus => {
    const result = replay("unchanged", { remoteStatus });
    expect(result.status).toBe(1);
    expect(result.trace).toBe("");
  });

  it.each(["src/catalog/buildCatalogDelivery.ts", "src/registry/data/brands.ts", "data/catalog.json",
    "scripts/run-refresh-cycle.ts", "src/research/storage.ts", ".github/workflows/capone-ci.yml",
    "package-lock.json", "src/components/brands/Unknown.tsx", "storage", "link", "delete"])("blocks %s", change => {
    const result = replay(change);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Refusing replay");
    expect(result.trace).toBe("");
  });

  it("refuses any overlap with the generated delivery", () => {
    const result = replay("ui", { overlap: true });
    expect(result.stderr).toContain("delivery overlap");
    expect(result.trace).toBe("");
  });

  it.each(["test", "run build"])("stops on failed npm %s", fail => {
    const result = replay("ui", { fail });
    expect(result.status, result.stderr).toBe(92);
    expect(result.trace).not.toContain("push");
  });

  it("does not replay a second time if main changes during validation", () => {
    const result = replay("ui", { race: true });
    expect(result.stderr).toContain("refusing stale merge");
    expect(result.trace).toBe(`test ${result.head}\nrun build ${result.head}`);
  });
});
