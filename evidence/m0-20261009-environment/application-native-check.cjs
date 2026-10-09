const { createRequire } = require("node:module");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");
const root = require("node:path").resolve(__dirname, "../..");
for (const module of ["frontend", "plugin", "relay"]) {
 const load = createRequire(join(root, module, "package.json"));
 for (const name of ["sharp", "unrs-resolver", "@tailwindcss/oxide", "bufferutil", "utf-8-validate", "keccak", "esbuild", "workerd"]) {
  let path;
  try { path = load.resolve(name); } catch { continue; }
  const dependency = load(name);
  if (name === "esbuild") dependency.transformSync("const answer = 42", { minify: true });
  if (name === "workerd") execFileSync(dependency.default, ["--version"], {stdio:"pipe"});
  console.log(module, name, "PASS", path);
 }
}
