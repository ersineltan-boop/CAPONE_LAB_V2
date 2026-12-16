/** Scheduled ESSĒN refresh. --stage-only writes evidence outside the catalog.
 * --publish-staged verifies that evidence against the checkout before replacing any file.
 */
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { collectEssen } from "../src/collector/essen";
import { applyPremiumDelivery, evaluatePremiumCatalog, premiumDigest, type PremiumCatalog } from "../src/collector/premiumDelivery";

function revisions() {
  const git = (ref: string) => execFileSync("git", ["rev-parse", "--verify", ref], {encoding:"utf8"}).trim();
  return {gitHead: git("HEAD"), mainSha: git("origin/main")};
}

const [, , mode, directory] = process.argv;
if (mode && (!directory || !["--stage-only", "--publish-staged"].includes(mode))) {
  throw new Error("Expected --stage-only DIR or --publish-staged DIR");
}
const start = revisions();
const staged = mode === "--publish-staged";
const catalog: PremiumCatalog = staged
  ? JSON.parse(await readFile(join(directory, "catalog.json"), "utf8"))
  : await collectEssen();
if (catalog.slug !== "essen-the-label") throw new Error("Wrong official catalog");
if (catalog.errors.length) throw new Error(catalog.errors.join(", "));
evaluatePremiumCatalog(catalog);
const age = Date.now() - Date.parse(catalog.collectedAt);
if (!Number.isFinite(age) || age < 0 || age > 60 * 60_000) throw new Error("Stale collection");

const evidence = { ...start, collectedAt: catalog.collectedAt, catalogDigest: premiumDigest(catalog) };
const report = {
  ...evidence, status: "FULL", source: catalog.root, startTotal: catalog.total, endTotal: catalog.endTotal,
  paginationExhausted: catalog.paginationExhausted, accepted: catalog.products.length, excluded: catalog.excluded.length,
  sizes: catalog.products.reduce((total, p) => total + (p.sourceSizes?.length ?? 0), 0),
  photos: catalog.products.reduce((total, p) => total + (p.images?.length ?? 0), 0),
  galleries: catalog.products.filter(p => (p.images?.length ?? 0) >= 2).length,
};
const now = revisions();
if (now.gitHead !== start.gitHead || now.mainSha !== start.mainSha) throw new Error("Checkout changed");
const json = (data: unknown) => JSON.stringify(data, null, 2) + "\n";
if (mode === "--stage-only") {
  await mkdir(directory, {recursive:true});
  await writeFile(join(directory, "catalog.json"), JSON.stringify(catalog));
  await writeFile(join(directory, "report.json"), json(report));
  console.log(json(report));
} else {
  if (staged && await readFile(join(directory, "report.json"), "utf8") !== json(report)) {
    throw new Error("Catalog, report or checkout changed after staging");
  }
  const result = await applyPremiumDelivery({root: process.cwd(), catalog, evidence, ...revisions()});
  const summary = {...report, ...result, generatedAt: new Date().toISOString(), published: true};
  await writeFile("data/registry/essen-the-label-staging-report.json", json(summary));
  console.log(json(summary));
}
