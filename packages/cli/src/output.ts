import { redactSecrets } from "@sjrshort/api-client";

export interface OutputStreams {
  stdout: { write(chunk: string): unknown; isTTY?: boolean };
  stderr: { write(chunk: string): unknown; isTTY?: boolean };
}

export function shouldUseColor(
  stream: { isTTY?: boolean },
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== "") return false;
  if (env.CI === "true" || env.CI === "1") return false;
  if (env.TERM === "dumb") return false;
  return Boolean(stream.isTTY);
}

export class Formatter {
  private readonly useColor: boolean;
  private readonly apiKey?: string;

  constructor(params: { useColor: boolean; apiKey?: string }) {
    this.useColor = params.useColor;
    this.apiKey = params.apiKey;
  }

  sanitize(text: string): string {
    return redactSecrets(text, this.apiKey);
  }

  bold(text: string): string {
    const safe = this.sanitize(text);
    return this.useColor ? `\x1b[1m${safe}\x1b[0m` : safe;
  }

  dim(text: string): string {
    const safe = this.sanitize(text);
    return this.useColor ? `\x1b[2m${safe}\x1b[0m` : safe;
  }

  green(text: string): string {
    const safe = this.sanitize(text);
    return this.useColor ? `\x1b[32m${safe}\x1b[0m` : safe;
  }

  red(text: string): string {
    const safe = this.sanitize(text);
    return this.useColor ? `\x1b[31m${safe}\x1b[0m` : safe;
  }

  yellow(text: string): string {
    const safe = this.sanitize(text);
    return this.useColor ? `\x1b[33m${safe}\x1b[0m` : safe;
  }

  cyan(text: string): string {
    const safe = this.sanitize(text);
    return this.useColor ? `\x1b[36m${safe}\x1b[0m` : safe;
  }
}

export function writeJson(
  stream: { write(chunk: string): unknown },
  payload: unknown,
  apiKey?: string,
): void {
  const safe = redactSecrets(JSON.stringify(payload, null, 2), apiKey);
  stream.write(`${safe}\n`);
}

export function writeLine(
  stream: { write(chunk: string): unknown },
  line: string,
  apiKey?: string,
): void {
  stream.write(`${redactSecrets(line, apiKey)}\n`);
}
