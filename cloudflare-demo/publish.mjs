import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = dirname(fileURLToPath(import.meta.url));
const cliPackage = resolve(project, "node_modules/wrangler/package.json");
const cli = resolve(dirname(cliPackage), JSON.parse(readFileSync(cliPackage, "utf8")).bin.wrangler);

function wrangler(args, capture = false) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: project, encoding: "utf8", stdio: ["inherit", capture ? "pipe" : "inherit", "inherit"]
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (capture && result.stdout) process.stderr.write(result.stdout);
    process.exit(result.status ?? 1);
  }
  return result.stdout;
}

const config = JSON.parse(readFileSync(resolve(project, "wrangler.json"), "utf8"));
const binding = config.d1_databases[0];
function findDatabase() {
  const databases = JSON.parse(wrangler(["d1", "list", "--json"], true));
  return databases.find(database => database.name === binding.database_name);
}

console.log("Sign in to the Cloudflare account that will own this demo.");
wrangler(["login"]);
let database = findDatabase();
if (!database) {
  wrangler(["d1", "create", binding.database_name, "--no-update-config"]);
  database = findDatabase();
}
if (!database?.uuid) throw new Error("Cloudflare did not return the database ID. Run the launcher again in the same account.");
binding.database_id = database.uuid;
const deployConfig = resolve(project, ".campus-deploy.json");
writeFileSync(deployConfig, JSON.stringify(config, null, 2) + "\n");

wrangler(["d1", "migrations", "apply", "DB", "--remote", "--config", deployConfig]);
wrangler(["deploy", "--config", deployConfig]);
console.log("Open the workers.dev URL printed above. Copy the base address for your portfolio.");
