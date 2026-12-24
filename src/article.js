import domino from "@mixmark-io/domino";
import { CliError } from "./errors.js";
import { request } from "./http.js";
import { toMarkdown } from "./markdown.js";

const HOST = "mp.weixin.qq.com";
const USER_AGENT = "Mozilla/5.0 (compatible; wxmp/0.1)";

export function articleUrl(input) {
  const url = URL.canParse(input) ? new URL(input) : undefined;
  const isArticle = url && (url.pathname === "/s" || url.pathname.startsWith("/s/"));
  if (!isArticle || url.hostname !== HOST || url.port || url.username || !/^https?:$/.test(url.protocol)) {
    throw new CliError("USAGE", `Expected an https://${HOST}/s/... article URL`);
  }
  url.protocol = "https:";
  url.hash = "";
  return url;
}

async function fetchPage(input) {
  let url = articleUrl(input);
  for (let hop = 0; hop < 4; hop += 1) {
    const { status, headers, text } = await request(url, { headers: { "user-agent": USER_AGENT } });
    if (status >= 300 && status < 400) {
      const target = new URL(headers.get("location") ?? "", url);
      if (target.pathname.includes("captcha")) {
        throw new CliError("BLOCKED", "WeChat asked for human verification. Stop and open the URL in a browser");
      }
      url = articleUrl(target.href);
      continue;
    }
    if (status !== 200) throw new CliError("UPSTREAM", `WeChat returned HTTP ${status}`);
    return { html: text, url: url.href };
  }
  throw new CliError("UPSTREAM", "Too many redirects");
}

/** Read the first non-empty literal of `var name = "" || "value"`. */
function variable(html, name) {
  const match = html.match(new RegExp(`var ${name}\\s*=\\s*("[^"\\n]*"(?:\\s*\\|\\|\\s*"[^"\\n]*")*)`));
  return [...(match?.[1] ?? "").matchAll(/"([^"]*)"/g)].map(([, value]) => value).find(Boolean);
}

/** WeRead identifies an account by the number inside its base64 `__biz`. */
export function accountIdFromBiz(biz) {
  const number = Buffer.from(biz ?? "", "base64").toString("latin1");
  return /^\d+$/.test(number) ? `MP_WXS_${number}` : undefined;
}

/** The account's profile page. WeChat only opens it inside its own app. */
function homeUrl(biz) {
  // Keep the base64 padding readable, as WeChat's own links do.
  const id = encodeURIComponent(biz).replaceAll("%3D", "=");
  return `https://${HOST}/mp/profile_ext?action=home&__biz=${id}&scene=124#wechat_redirect`;
}

/** WeChat's public image of the account's QR code. */
function qrCodeUrl(originalId) {
  return `https://open.weixin.qq.com/qr/code?username=${originalId}`;
}

export function parsePage(html, url) {
  const document = domino.createDocument(html);
  const text = (id) => document.getElementById(id)?.textContent.replace(/\s+/g, " ").trim() || undefined;
  const meta = (name) => document.querySelector(`meta[property="${name}"]`)?.getAttribute("content")?.trim() || undefined;

  const biz = variable(html, "biz") ?? new URL(url).searchParams.get("__biz") ?? undefined;
  const accountId = accountIdFromBiz(biz);
  // Usually `gh_...`, but not always. Pages also mention unrelated IDs; only this variable names the publisher.
  const originalId = variable(html, "user_name");
  const title = meta("og:title") ?? text("activity-name");
  const seconds = Number(variable(html, "ct"));
  const nickname = html.match(/var nickname = htmlDecode\("([^"\n]*)"\)/)?.[1];
  return {
    body: document.getElementById("js_content"),
    paid: /is_pay_subscribe\s*:\s*'1'/.test(html),
    account: {
      id: accountId ?? null,
      name: text("js_name") ?? nickname ?? null,
      homeUrl: accountId ? homeUrl(biz) : null,
      qrCodeUrl: /^[\w-]+$/.test(originalId ?? "") ? qrCodeUrl(originalId) : null,
    },
    article: {
      title: title ?? null,
      author: meta("og:article:author") ?? null,
      publishedAt: seconds > 0 ? new Date(seconds * 1000).toISOString() : null,
      url: meta("og:url") ?? url,
    },
  };
}

function unavailable(html) {
  if (/环境异常|secitptpage/.test(html)) {
    return new CliError("BLOCKED", "WeChat asked for human verification. Stop and open the URL in a browser");
  }
  return new CliError("UNAVAILABLE", "The article is deleted, restricted, or not a text article");
}

/** Find the account behind an article URL. No login needed. */
export async function resolve(input) {
  const { html, url } = await fetchPage(input);
  const { account, article } = parsePage(html, url);
  if (!account.id || !article.title) throw unavailable(html);
  return { account, article };
}

/** Read an article as Markdown. No login needed. */
export async function read(input) {
  const { html, url } = await fetchPage(input);
  const { account, article, body, paid } = parsePage(html, url);
  if (!body || !article.title) throw unavailable(html);
  const { markdown, media } = toMarkdown(body);
  if (!markdown) throw unavailable(html);
  const warnings = [];
  if (paid) warnings.push("Paid article: the body may be a preview only");
  if (media) warnings.push(`${media} audio or video item(s) are not included`);
  return { account, article, markdown, warnings };
}
