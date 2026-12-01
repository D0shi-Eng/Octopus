import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../src", import.meta.url));
const marker = String.fromCharCode(101, 118, 97, 108, 40);

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (full.endsWith(".js") && readFileSync(full, "utf8").includes(marker)) {
      console.error(`تنفيذ ديناميكي في ${full}`);
      process.exit(1);
    }
  }
}

walk(root);
