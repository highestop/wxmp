/** Exit codes are part of the CLI contract: agents branch on them. */
const EXIT_CODES = { USAGE: 2, LOGIN_REQUIRED: 3, BLOCKED: 4 };

export class CliError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.code = code;
    this.exitCode = EXIT_CODES[code] ?? 1;
  }
}
