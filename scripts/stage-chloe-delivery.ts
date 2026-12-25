import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { refreshChloe } from "./refresh-chloe";
import type { ChloeCatalog } from "../src/collector/chloe";
import { premiumDigest } from "../src/collector/premiumDelivery";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const base = "b4387196896ed7520a7f54094b9cfda70e97dfd3";
const head = git("rev-parse", "HEAD");
const hash = (body: string | Buffer) => createHash("sha256").update(body).digest("hex");
const check = (ok: unknown, why: string) => { if (!ok) throw Error(why); };
const { summary, result } = JSON.parse(await readFile(".chloe-source-evidence/chloe-adapter-full-evidence.json", "utf8")) as {
  summary: Record<string, any>; result: ChloeCatalog;
};
check(git("rev-parse", "HEAD^") === base && git("rev-parse", "origin/main") === base, "base/main drift");
check(summary.gitHead === "c905bc61067f730f3ca8d9e00ef69794cf258d60" && summary.mainSha === base &&
  summary.adapterDigest === "83eee65b200901b06fb787a72ea1de51769405a3cc17fffecaad3de565cc70c9" &&
  hash(await readFile("src/collector/chloe.ts")) === summary.adapterDigest, "source adapter or source checkout drift");
check(summary.status === "FULL" && summary.published === false && summary.accepted === 271 &&
  summary.startTotal === 271 && summary.endTotal === 271 && summary.excluded === 0 && summary.galleries === 271 &&
  summary.models === 176 && summary.photos === 1731 && summary.sizes === 2307 && summary.sizeSkus === 377 &&
  summary.verifiedNew === 0 && summary.paginationExhausted === true && summary.errors.length === 0 &&
  summary.collectedAt === result.collectedAt && summary.source === result.root &&
  summary.catalogDigest === "6e9caeca10a2b2359096dfa77eb44f5db875155dcc4e0f0850520ad920162de2" &&
  hash(JSON.stringify(result.products)) === summary.catalogDigest, "source proof drift");
const report = await refreshChloe({root: process.cwd(), args:["--stage-only", ".chloe-delivery"], collect: async () => result});
check(report.catalogDigest === premiumDigest(result) &&
  report.gitHead === head && report.mainSha === base && report.galleries === 271 && report.models === 176 &&
  report.accepted === 271 && report.sizes === 2307 && report.sizeSkus === 377, "stage result mismatch");
git("fetch", "--no-tags", "origin", "main:refs/remotes/origin/main");
check(git("rev-parse", "origin/main") === base && git("rev-parse", "HEAD") === head, "head or main changed before write");
const delivered = await refreshChloe({root: process.cwd(), args:["--publish-staged", ".chloe-delivery"]});
check("familyCount" in delivered && delivered.familyCount === 176 && delivered.colorwayCount === 271 &&
  delivered.verifiedNew === 0 && delivered.published, "initial shard count or NEW mis-match");
check(git("diff", "--name-only") === "data/multibrand/model-families/manifest.json", "unexpected tracked write");
check(git("rev-parse", "HEAD") === head && git("rev-parse", "origin/main") === base, "checkout changed");
console.log("CHLOE_DELIVERY", JSON.stringify({ ...delivered, sourceGitHead: summary.gitHead, sourceProductsDigest: summary.catalogDigest }));
