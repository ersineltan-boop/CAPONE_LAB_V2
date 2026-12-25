/** Official Chloé shoes with article-level SKUs, publicly listed EU sizes and explicitly observed size SKUs. */
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { collectChloe } from "../src/collector/chloe";
import { applyPremiumDelivery, evaluatePremiumCatalog, premiumDigest } from "../src/collector/premiumDelivery";

type ChloeCatalog = Awaited<ReturnType<typeof collectChloe>>;

function revisions(root: string) {
  const git = (ref: string) => execFileSync("git", ["rev-parse", "--verify", ref], { cwd: root, encoding: "utf8" }).trim();
  return { gitHead: git("HEAD"), mainSha: git("origin/main") };
}

const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

export async function refreshChloe(input: {
  root: string;
  args: string[];
  collect?: () => Promise<ChloeCatalog>;
  revisions?: typeof revisions;
}) {
  const { root, args, collect = collectChloe } = input;
  const [mode, directory] = args;
  if (args.length && (args.length !== 2 || !directory || !["--stage-only", "--publish-staged"].includes(mode))) {
    throw new Error("Expected --stage-only DIR or --publish-staged DIR");
  }
  const checkout = () => (input.revisions ?? revisions)(root);
  const start = checkout();
  const dir = resolve(root, directory ?? ".");
  const staged = mode === "--publish-staged";
  const catalog: ChloeCatalog = staged ? JSON.parse(await readFile(join(dir, "catalog.json"), "utf8")) : await collect();
  if (catalog.slug !== "chlo" || catalog.errors.length) {
    throw new Error("Incomplete CHLOÉ collection: " + catalog.errors.join(", "));
  }
  evaluatePremiumCatalog(catalog);
  const age = Date.now() - Date.parse(catalog.collectedAt);
  if (!Number.isFinite(age) || age < 0 || age > 60 * 60_000) throw new Error("Stale collection");
  const evidence = { ...start, collectedAt: catalog.collectedAt, catalogDigest: premiumDigest(catalog) };
  const report = {
    ...evidence, status: "FULL", source: catalog.root, startTotal: catalog.total, endTotal: catalog.endTotal,
    paginationExhausted: catalog.paginationExhausted,
    articleSkus: new Set(catalog.products.map(p => p.sourceArticleCode)).size,
    sizeSkus: catalog.products.flatMap(p => p.sourceSizes ?? []).filter(s => s.sku !== null).length,
    sizesWithStockData: catalog.products.flatMap(p => p.sourceSizes ?? []).filter(s => s.selectable !== null).length,
    accepted: catalog.products.length, excluded: catalog.excluded.length,
    models: new Set(catalog.products.map(p => p.sourceModelCode)).size,
    sizes: catalog.products.reduce((total, p) => total + (p.sourceSizes?.length ?? 0), 0),
    photos: catalog.products.reduce((total, p) => total + (p.images?.length ?? 0), 0),
    galleries: catalog.products.filter(p => (p.images?.length ?? 0) >= 2).length,
  };
  if (staged && await readFile(join(dir, "report.json"), "utf8") !== json(report)) {
    throw new Error("Catalog, report or checkout changed after staging");
  }
  const now = checkout();
  if (now.gitHead !== start.gitHead || now.mainSha !== start.mainSha) throw new Error("Checkout changed");
  if (mode === "--stage-only") {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "catalog.json"), JSON.stringify(catalog));
    await writeFile(join(dir, "report.json"), json(report));
    return report;
  }
  const result = await applyPremiumDelivery({ root, catalog, evidence, ...now });
  const summary = { ...report, ...result, generatedAt: new Date().toISOString(), published: true };
  await writeFile(join(root, "data/registry/chlo-staging-report.json"), json(summary));
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(json(await refreshChloe({ root: process.cwd(), args: process.argv.slice(2) })));
}
