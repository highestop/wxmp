# wxmp

**Read WeChat Official Account (微信公众号) articles from the terminal, or let your coding agent do it.**

`wxmp` is a small local CLI that does three things:

| Command | Result | Login |
| --- | --- | --- |
| `wxmp read <article-url>` | The article as clean Markdown | No |
| `wxmp resolve <article-url>` | The account behind an article: name, ID, home page link and QR code | No |
| `wxmp list <account-id \| article-url>` | The account's articles (currently unavailable) | Yes |

- Save or summarize an article with its images, code blocks, tables and formulas intact.
- Start from any article and open its account in WeChat by link or QR code.
- Give an agent structured output and clear exit codes.

> [!WARNING]
> **`list` is currently unavailable.** `read` and `resolve` work. See [Why `list` is unavailable](#why-list-is-unavailable).

## Example

Made-up data:

```console
$ wxmp read https://mp.weixin.qq.com/s/example
# An example article

- Account: Example Account (MP_WXS_1234567890)
- Author: Example Author
- Published: 2026-01-01T00:00:00.000Z
- URL: https://mp.weixin.qq.com/s/example

The article body as Markdown...

$ wxmp resolve https://mp.weixin.qq.com/s/example
Account: Example Account (MP_WXS_1234567890)
Home (opens in WeChat only): https://mp.weixin.qq.com/mp/profile_ext?action=home&__biz=MTIzNDU2Nzg5MA==&scene=124#wechat_redirect
QR code (scan with WeChat): https://open.weixin.qq.com/qr/code?username=gh_example123
```

The home page link works only inside WeChat; browsers show a notice instead. The QR code link is a public image: open it anywhere and scan it with WeChat.

## Get started

Requires Node.js 22 or later.

```bash
git clone https://github.com/highestop/wxmp.git
cd wxmp
npm ci
npm link
```

To use `list`, run `wxmp login` and scan the QR code with WeChat.

Add `--json` for structured output. Run `wxmp --help` for paging and exit codes. Agents can follow the bundled skill in [`skills/wxmp`](skills/wxmp/SKILL.md).

## Why `list` is unavailable

WeChat has no public API for an account's article list, so `list` uses the unofficial API of the WeRead e-ink client. In the only live test (December 2026), login succeeded but the first list request was rejected with error `-2041`: WeRead requires human verification.

- **It is not an expired login.** The session was accepted. [Another project's users](https://github.com/teng-lin/weread-omni/issues/10) report that logging in again or changing the device ID does not help.
- **The CLI cannot complete the verification.** It has to be done by a person in an official client, and `wxmp` does not bypass it. Whether doing so would unblock this CLI is untested.
- **The exact trigger is unknown.** WeRead does not document it.

The command stays in place in case access returns. When blocked, it stops with exit code 4 and does not retry. Until then, open the account in WeChat with the home page link or QR code from `wxmp resolve`.

## Before you log in

- The login is a WeRead (微信读书) session with **full access to that account**; WeRead offers no narrower scope. It is stored only on your computer, in `~/.config/wxmp/credentials.json`. Any program running as your user can read it.
- `wxmp logout` deletes the local copy. It does not end the session on WeRead's side.
- `list` uses an unofficial API. It can stop working or lead to account restrictions at any time.
- Keep it personal and low-volume, and respect WeChat's terms and authors' copyright. `wxmp` never bypasses human verification.

This project is not affiliated with or endorsed by Tencent, WeChat or WeRead.

## Feedback

Bug reports and ideas are welcome in [Issues](https://github.com/highestop/wxmp/issues). Use made-up data only and never post credentials or QR codes. External pull requests are not accepted. Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

Run `npm test` to check a local change. Tests never contact WeChat.

## License

[MIT](LICENSE). The WeRead protocol is based on [weread-omni](https://github.com/teng-lin/weread-omni), also MIT; see [NOTICE](NOTICE).
