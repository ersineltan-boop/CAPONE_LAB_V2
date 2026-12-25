import { runCloudRefresh } from "../src/refresh/runCloudRefresh";

try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--only")) {
    throw new Error("Usage: refresh-cloud.ts [--only brand-id,other-brand-id]");
  }
  await runCloudRefresh(args[1]?.split(",").map(id => id.trim()));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`\nCloud refresh aborted: ${message}`);
  process.exit(1);
}
