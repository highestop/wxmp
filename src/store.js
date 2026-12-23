import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { CliError } from "./errors.js";

const LOCK_STALE_MS = 60_000;
const directory = () => process.env.WXMP_CONFIG_DIR || join(homedir(), ".config", "wxmp");
const credentialsPath = () => join(directory(), "credentials.json");

export async function loadCredentials() {
  let text;
  try {
    text = await readFile(credentialsPath(), "utf8");
  } catch (cause) {
    if (cause.code === "ENOENT") throw new CliError("LOGIN_REQUIRED", "Not logged in. Run: wxmp login");
    throw cause;
  }
  try {
    const value = JSON.parse(text);
    if (value.vid && value.accessToken && value.refreshToken && value.deviceId) return value;
  } catch {
    // Reported below.
  }
  throw new CliError("LOGIN_REQUIRED", "Saved login is unreadable. Run: wxmp login");
}

/** Replace the file atomically so a crash never leaves a half-written login. */
export async function saveCredentials(credentials) {
  await mkdir(directory(), { recursive: true, mode: 0o700 });
  const temporary = `${credentialsPath()}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(credentials, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    await rename(temporary, credentialsPath());
  } finally {
    await rm(temporary, { force: true });
  }
}

export const deleteCredentials = () => rm(credentialsPath(), { force: true });

/** Serialize token refreshes across processes: a refresh may invalidate the previous token. */
export async function withLock(task) {
  await mkdir(directory(), { recursive: true, mode: 0o700 });
  const path = join(directory(), "refresh.lock");
  const deadline = Date.now() + LOCK_STALE_MS * 1.5;
  for (;;) {
    try {
      await (await open(path, "wx", 0o600)).close();
      break;
    } catch (cause) {
      if (cause.code !== "EEXIST") throw cause;
    }
    const age = Date.now() - ((await stat(path).catch(() => undefined))?.mtimeMs ?? Date.now());
    if (age > LOCK_STALE_MS) await rm(path, { force: true });
    else if (Date.now() > deadline) throw new CliError("BUSY", "Another wxmp process is refreshing the login");
    else await sleep(100);
  }
  try {
    return await task();
  } finally {
    await rm(path, { force: true });
  }
}
