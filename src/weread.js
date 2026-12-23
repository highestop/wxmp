import { createHash, randomBytes, randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { CliError } from "./errors.js";
import { requestJson } from "./http.js";
import { loadCredentials, saveCredentials, withLock } from "./store.js";

// Unofficial WeRead e-ink client protocol, as documented by teng-lin/weread-omni (MIT).
const API = "https://i.weread.qq.com";
const WECHAT_APP_ID = "wxab9b71ad2b90ff34";
const CLIENT_HEADERS = {
  baseapi: "30",
  appver: "2.1.2.10245900",
  basever: "2.1.2.10245900",
  osver: "11",
  channelId: "900",
  "user-agent": "WeRead/2.1.2 WRBrand/Onyx wr_eink Dalvik/2.1.0 (Linux; U; Android 11; BOOX Build/onyx)",
};
const PAGE_SIZE = 50;
const LOGIN_TIMEOUT_MS = 5 * 60_000;

const digits = (length) => Array.from({ length }, () => randomInt(10)).join("");
const newDeviceId = () =>
  `eink334691225${BigInt.asUintN(63, randomBytes(8).readBigUInt64BE()).toString().padStart(19, "0")}`;

/** Exchange a WeChat code or a refresh token for a session. */
async function openSession(deviceId, grant) {
  const timestamp = Date.now();
  const random = randomInt(1, 1000);
  const { status, body } = await requestJson(`${API}/login`, {
    method: "POST",
    headers: { ...CLIENT_HEADERS, "content-type": "application/json; charset=UTF-8" },
    body: JSON.stringify({
      deviceId,
      deviceName: "BOOX",
      deviceType: 3,
      random,
      signature: createHash("sha256").update(`${timestamp}${deviceId}${random}`).digest("hex"),
      timestamp,
      trackId: "",
      ...grant,
    }),
  });
  if (status !== 200 || !body.accessToken) {
    if (body.errCode === -2041) throw blocked();
    if (status >= 500) throw new CliError("UPSTREAM", `WeRead login returned HTTP ${status}`);
    throw new CliError("LOGIN_REQUIRED", `WeRead rejected the login (${body.errCode ?? status}). Run: wxmp login`);
  }
  return { accessToken: body.accessToken, refreshToken: body.refreshToken, vid: body.vid };
}

const blocked = () =>
  new CliError("BLOCKED", "WeRead requires human verification (-2041). Stop: retrying or logging in again will not help");

export async function login({ onQr, onScanned }) {
  const ticket = await requestJson(`${API}/wxticket?nonceStr=weread`, { headers: CLIENT_HEADERS });
  const query = new URLSearchParams({
    appid: WECHAT_APP_ID,
    noncestr: "weread",
    timestamp: String(ticket.body.timeStamp),
    scope: "snsapi_userinfo,snsapi_timeline,snsapi_friend",
    signature: String(ticket.body.signature),
  });
  const { body: qr } = await requestJson(`https://open.weixin.qq.com/connect/sdk/qrconnect?${query}`);
  if (qr.errcode !== 0 || !qr.uuid) throw new CliError("UPSTREAM", `WeChat did not issue a QR code (${qr.errcode})`);
  await onQr(`https://open.weixin.qq.com/connect/confirm?uuid=${encodeURIComponent(qr.uuid)}`);

  const code = await waitForScan(qr.uuid, onScanned);
  const deviceId = (await loadCredentials().catch(() => undefined))?.deviceId ?? newDeviceId();
  const session = await openSession(deviceId, {
    appFirstInstall: 1,
    code,
    installId: `eink31${digits(26)}`,
    isAutoLogout: 0,
    isFromQrcode: 1,
  });
  if (!session.refreshToken || !session.vid) throw new CliError("UPSTREAM", "WeRead returned an incomplete login");
  await withLock(() => saveCredentials({ ...session, vid: String(session.vid), deviceId }));
}

async function waitForScan(uuid, onScanned) {
  const deadline = Date.now() + LOGIN_TIMEOUT_MS;
  let last;
  while (Date.now() < deadline) {
    const query = new URLSearchParams({ f: "json", uuid, ...(last ? { last: String(last) } : {}) });
    const { body } = await requestJson(`https://long.open.weixin.qq.com/connect/l/qrconnect?${query}`, {}, 65_000);
    const status = Number(body.wx_errcode);
    if (status === 405 && body.wx_code) return body.wx_code;
    if (status === 402) break;
    if (status === 403) throw new CliError("LOGIN_REQUIRED", "Login was declined in WeChat");
    if (status === 404) {
      if (last !== 404) onScanned();
    } else if (status !== 408) {
      throw new CliError("UPSTREAM", `Unknown WeChat login status ${body.wx_errcode}`);
    }
    last = status;
    await sleep(500);
  }
  throw new CliError("LOGIN_REQUIRED", "The QR code expired. Run: wxmp login");
}

/** Refresh once, unless another process already replaced the rejected token. */
function refresh(rejected) {
  return withLock(async () => {
    const current = await loadCredentials();
    if (current.accessToken !== rejected.accessToken) return current;
    const session = await openSession(current.deviceId, {
      inBackground: 0,
      kickType: 1,
      refCgi: "",
      refreshToken: current.refreshToken,
    });
    const next = {
      ...current,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken ?? current.refreshToken,
    };
    await saveCredentials(next);
    return next;
  });
}

async function get(path, query) {
  let credentials = await loadCredentials();
  for (let attempt = 0; ; attempt += 1) {
    const { status, body } = await requestJson(`${API}${path}?${new URLSearchParams(query)}`, {
      headers: { ...CLIENT_HEADERS, vid: credentials.vid, accessToken: credentials.accessToken },
    });
    const code = body.errCode ?? body.errcode ?? 0;
    if (status === 401 || code === -2012) {
      if (attempt) throw new CliError("LOGIN_REQUIRED", "WeRead login expired. Run: wxmp login");
      credentials = await refresh(credentials);
      continue;
    }
    if (code === -2041) throw blocked();
    if (status !== 200 || code !== 0) {
      throw new CliError("UPSTREAM", `WeRead returned ${code || `HTTP ${status}`} ${body.errMsg ?? body.errmsg ?? ""}`.trim());
    }
    return body;
  }
}

function listItem(entry) {
  const info = entry.mpInfo ?? {};
  // A review ID ends with the token of the article's short link.
  const token = /^MP_WXS_\d+_([\w-]{22})$/.exec(entry.reviewId ?? "")?.[1];
  const seconds = info.time ?? entry.createTime;
  return {
    title: info.title ?? entry.title ?? null,
    publishedAt: seconds > 0 ? new Date(seconds * 1000).toISOString() : null,
    url: info.doc_url?.replace(/^http:/, "https:") ?? (token ? `https://mp.weixin.qq.com/s/${token}` : null),
  };
}

/** List an account's articles, newest first as WeRead returns them. */
export async function list(accountId, { limit, offset }) {
  const articles = [];
  let position = offset;
  let more = true;
  while (more && articles.length < limit) {
    const count = Math.min(PAGE_SIZE, limit - articles.length);
    // The first page is selected by synckey, later ones by offset; WeRead clients never mix them.
    const body = await get("/mp/chapters", { bookId: accountId, count, ...(position ? { offset: position } : { synckey: 0 }) });
    if (!Array.isArray(body.data)) throw new CliError("UPSTREAM", "WeRead returned no article list");
    articles.push(...body.data.slice(0, count).map(listItem));
    position += Math.min(count, body.data.length);
    more = body.data.length >= count && body.hasMore !== 0;
  }
  return { accountId, articles, nextOffset: more ? position : null };
}
