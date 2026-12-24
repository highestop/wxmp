#!/usr/bin/env node
import { parseArgs } from "node:util";
import qrcode from "qrcode-terminal";
import { read, resolve } from "./article.js";
import { CliError } from "./errors.js";
import { deleteCredentials } from "./store.js";
import { list, login } from "./weread.js";

const HELP = `wxmp - list, read and resolve WeChat Official Account articles

  wxmp read <article-url>                  Print an article as Markdown
  wxmp resolve <article-url>               Show the account, its home page and QR code
  wxmp list <account-id | article-url>     List an account's articles (needs login;
                                           currently blocked by WeRead, see README)
       --limit <1-100>   default 20
       --offset <n>      continue from a previous nextOffset
  wxmp login                               Log in to WeRead by QR code
  wxmp logout                              Delete the saved login

  --json    Print JSON; errors are JSON on stderr
  --help    Show this help

Exit codes: 1 failed, 2 bad usage, 3 login required, 4 human verification required (do not retry)`;

const log = (message) => process.stderr.write(`${message}\n`);

function integer(name, value, min, max) {
  const number = Number(value);
  if (!/^\d+$/.test(value) || number < min || number > max) {
    throw new CliError("USAGE", `--${name} must be an integer from ${min} to ${max}`);
  }
  return number;
}

const heading = ({ account, article }) =>
  [
    `# ${article.title}`,
    "",
    `- Account: ${account.name ?? "unknown"} (${account.id ?? "unknown"})`,
    `- Author: ${article.author ?? "unknown"}`,
    `- Published: ${article.publishedAt ?? "unknown"}`,
    `- URL: ${article.url}`,
  ].join("\n");

const commands = {
  async read(url) {
    const result = await read(url);
    const warnings = result.warnings.map((warning) => `> ${warning}\n\n`).join("");
    return [result, `${heading(result)}\n\n${warnings}${result.markdown}`];
  },
  async resolve(url) {
    const result = await resolve(url);
    const { id, name, homeUrl, qrCodeUrl } = result.account;
    const lines = [
      `Account: ${name ?? "unknown"} (${id})`,
      `Home (opens in WeChat only): ${homeUrl}`,
      `QR code (scan with WeChat): ${qrCodeUrl ?? "unavailable"}`,
    ];
    return [result, lines.join("\n")];
  },
  async list(target, options) {
    const limit = integer("limit", options.limit, 1, 100);
    const offset = integer("offset", options.offset, 0, 1_000_000);
    const accountId = /^MP_WXS_\d+$/.test(target) ? target : (await resolve(target)).account.id;
    const result = await list(accountId, { limit, offset });
    const lines = result.articles.map((item) => [item.publishedAt?.slice(0, 10), item.title, item.url].join("\t"));
    if (result.nextOffset !== null) lines.push(`More: --offset ${result.nextOffset}`);
    return [result, lines.join("\n") || "No articles"];
  },
  async login() {
    await login({
      onQr(url) {
        qrcode.generate(url, { small: true }, log);
        log(`Scan with WeChat within 5 minutes. QR content: ${url}`);
      },
      onScanned: () => log("Scanned. Confirm in WeChat."),
    });
    return [{ loggedIn: true }, "Logged in"];
  },
  async logout() {
    await deleteCredentials();
    return [{ loggedIn: false }, "Logged out"];
  },
};
const TAKES_TARGET = new Set(["read", "resolve", "list"]);

async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
        limit: { type: "string", default: "20" },
        offset: { type: "string", default: "0" },
      },
    });
  } catch (cause) {
    throw new CliError("USAGE", cause.message, { cause });
  }
  const { values, positionals } = parsed;
  const [name, ...targets] = positionals;
  if (values.help || !name) return console.log(HELP);
  if (!Object.hasOwn(commands, name)) throw new CliError("USAGE", `Unknown command: ${name}. See wxmp --help`);
  if (targets.length !== (TAKES_TARGET.has(name) ? 1 : 0)) {
    throw new CliError("USAGE", `Wrong number of arguments for ${name}. See wxmp --help`);
  }
  const [result, text] = await commands[name](targets[0], values);
  console.log(values.json ? JSON.stringify(result, null, 2) : text);
}

const argv = process.argv.slice(2);
main(argv).catch((error) => {
  const { code = "INTERNAL", message, exitCode = 1 } = error;
  log(argv.includes("--json") ? JSON.stringify({ error: { code, message } }) : `Error: ${message}`);
  process.exitCode = exitCode;
});
