import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const run = (...args) =>
  spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: { ...process.env, WXMP_CONFIG_DIR: join(tmpdir(), "wxmp-does-not-exist") },
  });

test("help succeeds", () => assert.equal(run("--help").status, 0));

test("bad usage exits 2 before any request", () => {
  for (const args of [["nope"], ["read"], ["read", "https://example.com"], ["list", "MP_WXS_1", "--limit", "0"], ["--bad"]]) {
    assert.equal(run(...args).status, 2, args.join(" "));
  }
});

test("errors are JSON on stderr with --json", () => {
  const result = run("list", "MP_WXS_1", "--json");
  assert.equal(result.status, 3);
  assert.equal(result.stdout, "");
  assert.equal(JSON.parse(result.stderr).error.code, "LOGIN_REQUIRED");
});
