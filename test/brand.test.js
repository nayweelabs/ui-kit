// A Vite app takes the brand files from the package, as @naywee/ui-kit/brand/<file>.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(new URL("../brand/manifest.json", import.meta.url), "utf8"));

test("the package ships brand/", () => {
  assert.ok(pkg.files.includes("brand"));
});

test("every brand file resolves through the package's exports", () => {
  for (const name of Object.keys(manifest.files)) {
    const path = fileURLToPath(import.meta.resolve(`@naywee/ui-kit/brand/${name}`));
    assert.ok(existsSync(path), name);
  }
});
