import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const sources = [
  "public/directory.js",
  "public/planning.js",
  "src/campus.js",
  "src/engine.js",
  "src/handler.js"
];
const code = sources.map(file => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
mkdirSync(new URL("build/", import.meta.url), { recursive: true });
writeFileSync(new URL("build/worker.mjs", import.meta.url), code);
