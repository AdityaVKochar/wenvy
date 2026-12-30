import { readFileSync, rmSync, writeFileSync } from "node:fs";

const template = new URL("../wrangler.jsonc", import.meta.url);
const output = new URL("../.wrangler-titancode.json", import.meta.url);
rmSync(output, { force: true });

const config = JSON.parse(readFileSync(template, "utf8"));
setResourceId(config.kv_namespaces, "WENVY_CONFIG_CACHE", "WENVY_KV_NAMESPACE_ID");
setResourceId(config.hyperdrive, "WENVY_DB", "WENVY_HYPERDRIVE_ID");
writeFileSync(output, JSON.stringify(config, null, 2) + "\n");

function setResourceId(bindings, name, variable) {
  const binding = bindings.find(({ binding }) => binding === name);
  if (!binding) throw new Error(`Missing ${name} binding in wrangler.jsonc`);

  const id = process.env[variable]?.trim();
  if (!id || !/^[a-f0-9]{32}$/iu.test(id)) {
    throw new Error(`Set ${variable} to the 32-character resource ID in Workers Builds.`);
  }
  binding.id = id;
}
