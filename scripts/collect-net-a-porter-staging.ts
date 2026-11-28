import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { collectNetAPorterScope } from "../src/collector/netAPorter";

const scope = process.argv[2];
if (scope !== "ballet-flats" && scope !== "loafers") {
  throw new Error("Specify one UK category: ballet-flats or loafers");
}

const report = await collectNetAPorterScope({ scope });
const directory = "data/onboarding/staging/net-a-porter";
await mkdir(directory, { recursive: true });
await writeFile(join(directory, `${scope}.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ ...report, products: report.products.length }));
if (report.status !== "FULL") process.exitCode = 1;
