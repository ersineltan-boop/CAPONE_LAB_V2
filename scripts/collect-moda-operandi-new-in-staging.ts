/** Bounded Moda Operandi New In staging collect. Does not publish or activate the source. */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { collectModaOperandiNewIn } from "../src/collector/modaOperandiNewIn";
import { AUTOMATED_MARKETPLACE_IDS } from "../src/marketplaces/automation";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const productsPath = join(root, "data", "multibrand", "products.json");
const stagingDir = join(root, "data", "onboarding", "staging", "moda-operandi-new-in");
const evidencePath = join(root, "data", "registry", "moda-operandi-new-in-staging.json");

function sha256(value: Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

if ((AUTOMATED_MARKETPLACE_IDS as readonly string[]).includes("moda-operandi")) {
  throw new Error("Refusing to stage while Moda Operandi is on the production marketplace refresh list");
}

const before = await readFile(productsPath);
const beforeHash = sha256(before);
const result = await collectModaOperandiNewIn();
const afterHash = sha256(await readFile(productsPath));
if (beforeHash !== afterHash) {
  throw new Error("Production data/multibrand/products.json changed during staging collect");
}

const { products, ...report } = result;
const evidence = {
  activation: "UNCHANGED",
  productionCatalog: "UNCHANGED",
  productionCatalogSha256: afterHash,
  registryActivation: "LEFT_FOR_RELEASE_REVIEW",
  automatedRefreshIncludesSource: false,
  report,
  products: result.status === "FULL" ? products : [],
};

await mkdir(stagingDir, { recursive: true });
await mkdir(dirname(evidencePath), { recursive: true });
const body = `${JSON.stringify(evidence, null, 2)}\n`;
await writeFile(join(stagingDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
if (result.status === "FULL") {
  await writeFile(join(stagingDir, "catalog.json"), `${JSON.stringify(products, null, 2)}\n`);
}
await writeFile(evidencePath, body);

console.log(JSON.stringify({
  status: result.status,
  sourceTotal: result.sourceTotal,
  products: products.length,
  preorder: result.preorder,
  categoryCoverage: result.categoryCoverage,
  completeCategoryCoverage: result.completeCategoryCoverage,
  paginationExhausted: result.paginationExhausted,
  errors: result.errors,
  evidence: "data/registry/moda-operandi-new-in-staging.json",
}, null, 2));

if (result.status !== "FULL") process.exitCode = 1;
