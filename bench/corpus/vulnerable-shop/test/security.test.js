import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = readFileSync(new URL("../src/config.js", import.meta.url), "utf8");
assert.equal(config.includes("sk-live-"), false);
assert.match(config, /process\.env/);

const render = readFileSync(new URL("../src/render.js", import.meta.url), "utf8");
assert.equal(render.includes("innerHTML"), false);
assert.match(render, /textContent/);
