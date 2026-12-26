// Identity System entry points stay off unless the owner sets the flag to "1".
// Unset, empty, "0" and every other value keep the system disabled.

export const IDENTITY_FLAG = "IMPRINT_ENABLE_IDENTITY_SYSTEM";

export function identitySystemEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env[IDENTITY_FLAG] === "1";
}

export class IdentityDisabledError extends Error {
  readonly code = "identity_system_disabled";
  readonly status = 404;
  constructor() {
    super("identity_system_disabled");
    this.name = "IdentityDisabledError";
  }
}

export function requireIdentitySystem(env: Record<string, string | undefined> = process.env): void {
  if (!identitySystemEnabled(env)) throw new IdentityDisabledError();
}
