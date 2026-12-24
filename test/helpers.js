import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const BIZ = Buffer.from("1234567890").toString("base64");
export const ACCOUNT_ID = "MP_WXS_1234567890";

export const page = (body, { biz = BIZ, userName = "gh_example123", extra = "" } = {}) => `<html><head>
<meta property="og:title" content="Example &amp; title" />
<meta property="og:url" content="https://mp.weixin.qq.com/s/example" />
<meta property="og:article:author" content="Author" /></head><body>
<a id="js_name"> Example Account </a>${body}
<script>var biz = "" || "${biz}"; var ct = "1700000000"; var user_name = "${userName}";
var other = { user_name: 'gh_unrelated' }; ${extra}</script></body></html>`;

/** Isolate the saved login and answer every request from `handler(url, init)`. */
export function sandbox(t, handler) {
  process.env.WXMP_CONFIG_DIR = join(mkdtempSync(join(tmpdir(), "wxmp-")), "config");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, init });
    const reply = await handler(url, init);
    return reply instanceof Response ? reply : Response.json(reply);
  });
  return calls;
}
