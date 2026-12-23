import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { deleteCredentials, loadCredentials, saveCredentials } from "../src/store.js";
import { list, login } from "../src/weread.js";
import { ACCOUNT_ID, sandbox } from "./helpers.js";

const SAVED = { vid: "1", accessToken: "old", refreshToken: "r1", deviceId: "d1" };
const entries = (count) => Array.from({ length: count }, (_, i) => ({ reviewId: `r${i}`, mpInfo: { title: `T${i}`, time: 1700000000 } }));

test("list needs a login", async (t) => {
  const calls = sandbox(t, () => ({}));
  await assert.rejects(list(ACCOUNT_ID, { limit: 1, offset: 0 }), { code: "LOGIN_REQUIRED", exitCode: 3 });
  assert.equal(calls.length, 0);
});

test("list pages by synckey first, then by offset", async (t) => {
  const calls = sandbox(t, (url) => ({ data: entries(Number(url.searchParams.get("count"))) }));
  await saveCredentials(SAVED);
  const result = await list(ACCOUNT_ID, { limit: 60, offset: 0 });
  assert.equal(result.articles.length, 60);
  assert.equal(result.nextOffset, 60);
  assert.deepEqual(calls.map(({ url }) => url.search), [
    `?bookId=${ACCOUNT_ID}&count=50&synckey=0`,
    `?bookId=${ACCOUNT_ID}&count=10&offset=50`,
  ]);
  assert.equal(calls[0].init.headers.accessToken, "old");
});

test("list stops on a short page and finds article URLs", async (t) => {
  const token = "A".repeat(22);
  sandbox(t, () => ({
    data: [
      { reviewId: "x", mpInfo: { title: "A", time: 1700000000, doc_url: "http://mp.weixin.qq.com/s/a" } },
      { reviewId: `${ACCOUNT_ID}_${token}`, title: "B", createTime: 1700000000 },
      { reviewId: "opaque" },
    ],
  }));
  await saveCredentials(SAVED);
  const { articles, nextOffset } = await list(ACCOUNT_ID, { limit: 20, offset: 0 });
  assert.deepEqual(articles.map(({ url }) => url), ["https://mp.weixin.qq.com/s/a", `https://mp.weixin.qq.com/s/${token}`, null]);
  assert.equal(nextOffset, null);
});

test("parallel calls refresh an expired login only once", async (t) => {
  const calls = sandbox(t, (url, init) => {
    if (url.pathname === "/login") return { vid: 1, accessToken: "new", refreshToken: "r2" };
    return init.headers.accessToken === "new" ? { data: [] } : { errCode: -2012 };
  });
  await saveCredentials(SAVED);
  await Promise.all([1, 2, 3].map(() => list(ACCOUNT_ID, { limit: 1, offset: 0 })));
  assert.equal(calls.filter(({ url }) => url.pathname === "/login").length, 1);
  assert.deepEqual(await loadCredentials(), { ...SAVED, accessToken: "new", refreshToken: "r2" });
  assert.deepEqual(readdirSync(process.env.WXMP_CONFIG_DIR), ["credentials.json"]);
});

test("a login that stays rejected asks for a new one", async (t) => {
  sandbox(t, (url) => (url.pathname === "/login" ? { accessToken: "new" } : new Response("{}", { status: 401 })));
  await saveCredentials(SAVED);
  await assert.rejects(list(ACCOUNT_ID, { limit: 1, offset: 0 }), { code: "LOGIN_REQUIRED" });
  assert.equal((await loadCredentials()).refreshToken, "r1");
});

test("human verification is never retried", async (t) => {
  const calls = sandbox(t, () => ({ errCode: -2041 }));
  await saveCredentials(SAVED);
  await assert.rejects(list(ACCOUNT_ID, { limit: 1, offset: 0 }), { code: "BLOCKED", exitCode: 4 });
  assert.equal(calls.length, 1);
});

test("QR login saves a private login that logout deletes", async (t) => {
  const polls = [{ wx_errcode: 408 }, { wx_errcode: 404 }, { wx_errcode: 405, wx_code: "code" }];
  sandbox(t, (url, init) => {
    if (url.pathname === "/wxticket") return { signature: "s", timeStamp: 1 };
    if (url.pathname === "/connect/sdk/qrconnect") return { errcode: 0, uuid: "u" };
    if (url.pathname === "/connect/l/qrconnect") return polls.shift();
    assert.equal(JSON.parse(init.body).code, "code");
    return { vid: 7, accessToken: "a", refreshToken: "r" };
  });
  const seen = [];
  await login({ onQr: (url) => seen.push(url), onScanned: () => seen.push("scanned") });
  assert.deepEqual(seen, ["https://open.weixin.qq.com/connect/confirm?uuid=u", "scanned"]);
  assert.equal((await loadCredentials()).vid, "7");
  const file = join(process.env.WXMP_CONFIG_DIR, "credentials.json");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  await deleteCredentials();
  await assert.rejects(loadCredentials(), { code: "LOGIN_REQUIRED" });
});
