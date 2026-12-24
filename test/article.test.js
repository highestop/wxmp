import assert from "node:assert/strict";
import { test } from "node:test";
import { articleUrl, read, resolve } from "../src/article.js";
import { ACCOUNT_ID, page, sandbox } from "./helpers.js";

const URL_ = "https://mp.weixin.qq.com/s/example";
const html = (text) => () => new Response(text);
const body = (inner) => page(`<div id="js_content">${inner}</div>`);

test("only WeChat article URLs are accepted", () => {
  assert.equal(articleUrl("http://mp.weixin.qq.com/s?__biz=a&mid=1#rd").href, "https://mp.weixin.qq.com/s?__biz=a&mid=1");
  for (const bad of ["x", "https://example.com/s/a", "https://mp.weixin.qq.com.evil.com/s/a", "https://a@mp.weixin.qq.com/s/a", "https://mp.weixin.qq.com/cgi", "file:///s/a"]) {
    assert.throws(() => articleUrl(bad), { code: "USAGE" }, bad);
  }
});

test("resolve maps an article to its account", async (t) => {
  sandbox(t, html(body("<p>Text</p>")));
  assert.deepEqual(await resolve(URL_), {
    account: {
      id: ACCOUNT_ID,
      name: "Example Account",
      homeUrl: "https://mp.weixin.qq.com/mp/profile_ext?action=home&__biz=MTIzNDU2Nzg5MA==&scene=124#wechat_redirect",
      qrCodeUrl: "https://open.weixin.qq.com/qr/code?username=gh_example123",
    },
    article: { title: "Example & title", author: "Author", publishedAt: "2023-11-14T22:13:20.000Z", url: URL_ },
  });
});

test("resolve accepts original IDs that do not start with gh_", async (t) => {
  sandbox(t, html(page("", { userName: "wxid_example123" })));
  assert.equal((await resolve(URL_)).account.qrCodeUrl, "https://open.weixin.qq.com/qr/code?username=wxid_example123");
});

test("resolve omits the QR code when the page has no usable account name", async (t) => {
  for (const userName of ["", "a&b=c"]) {
    sandbox(t, html(page("", { userName })));
    const { account } = await resolve(URL_);
    assert.equal(account.id, ACCOUNT_ID);
    assert.equal(account.qrCodeUrl, null);
    t.mock.restoreAll();
  }
});

test("read keeps images, code lines, tables and formulas", async (t) => {
  sandbox(t, html(body(`<p>Hello</p><img data-src="https://mmbiz.qpic.cn/a/640">
    <pre><code>if (a) {</code><code>  b();</code><code>}</code></pre>
    <pre><p>Wrapped prose</p></pre>
    <table><tr><td>A</td><td>B|C</td></tr><tr><td>1</td><td>2</td></tr></table>
    <p>Sum <span data-formula="x_1"><svg><text>noise</text></svg></span></p><script>bad()</script>`)));
  const { markdown, warnings } = await read(URL_);
  assert.match(markdown, /!\[\]\(https:\/\/mmbiz\.qpic\.cn\/a\/640\)/);
  assert.match(markdown, /```\nif \(a\) \{\n {2}b\(\);\n\}\n```/);
  assert.match(markdown, /\n\nWrapped prose\n\n/);
  assert.match(markdown, /\| A \| B\\\|C \|\n\| --- \| --- \|\n\| 1 \| 2 \|/);
  assert.match(markdown, /Sum \$x_1\$/);
  assert.doesNotMatch(markdown, /noise|bad\(\)/);
  assert.deepEqual(warnings, []);
});

test("read warns when content may be missing", async (t) => {
  sandbox(t, html(page('<div id="js_content"><p>Intro</p><mpvoice></mpvoice></div>', { extra: "is_pay_subscribe: '1'" })));
  assert.equal((await read(URL_)).warnings.length, 2);
});

test("an article quoting the verification text is still read", async (t) => {
  sandbox(t, html(body("<p>环境异常 is a phrase</p>")));
  assert.match((await read(URL_)).markdown, /环境异常/);
});

test("verification pages stop, missing articles are reported", async (t) => {
  let reply = () => new Response("<p>环境异常</p>");
  const calls = sandbox(t, () => reply());
  await assert.rejects(read(URL_), { code: "BLOCKED", exitCode: 4 });
  assert.equal(calls.length, 1);
  reply = () => new Response(null, { status: 302, headers: { location: "/mp/wappoc_appmsgcaptcha?x=1" } });
  await assert.rejects(resolve(URL_), { code: "BLOCKED" });
  reply = () => new Response("<p>该内容已被发布者删除</p>");
  await assert.rejects(read(URL_), { code: "UNAVAILABLE", exitCode: 1 });
});

test("redirects cannot leave WeChat", async (t) => {
  const calls = sandbox(t, () => new Response(null, { status: 302, headers: { location: "https://example.com/s/a" } }));
  await assert.rejects(read(URL_), { code: "USAGE" });
  assert.equal(calls.length, 1);
});
