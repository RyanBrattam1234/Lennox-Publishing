import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const placeholder = "00000000-0000-4000-8000-000000000000";
const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID;
if (!databaseId || databaseId === placeholder) {
  throw new Error(
    "Set CLOUDFLARE_D1_DATABASE_ID to the ID of the Cloudflare D1 database named lennox-publishing.",
  );
}
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(databaseId)) {
  throw new Error("CLOUDFLARE_D1_DATABASE_ID must be a valid database UUID.");
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const wrangler = fileURLToPath(
  new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url),
);
run("npm", ["run", "build"]);
run(process.execPath, [
  wrangler,
  "d1",
  "migrations",
  "apply",
  "lennox-publishing",
  "--remote",
  "--config",
  "dist/server/wrangler.json",
]);
run(process.execPath, [
  wrangler,
  "deploy",
  "--config",
  "dist/server/wrangler.json",
]);
