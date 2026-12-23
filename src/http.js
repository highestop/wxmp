import { CliError } from "./errors.js";

/** Fetch without following redirects; network failures become a CliError. */
export async function request(url, init = {}, timeoutMs = 30_000) {
  try {
    const response = await fetch(url, { redirect: "manual", ...init, signal: AbortSignal.timeout(timeoutMs) });
    return { status: response.status, headers: response.headers, text: await response.text() };
  } catch (cause) {
    const reason = cause.name === "TimeoutError" ? "timed out" : (cause.cause?.code ?? cause.message);
    throw new CliError("NETWORK", `Request to ${new URL(url).host} failed: ${reason}`, { cause });
  }
}

export async function requestJson(url, init, timeoutMs) {
  const { status, text } = await request(url, init, timeoutMs);
  try {
    const body = JSON.parse(text);
    if (body !== null && typeof body === "object") return { status, body };
  } catch {
    // Reported below.
  }
  throw new CliError("UPSTREAM", `${new URL(url).host} returned an unexpected response (HTTP ${status})`);
}
