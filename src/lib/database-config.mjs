// Server-only configuration. Never log or expose connection strings.
// Keep pooled and direct connections in one explicitly configured namespace.
export function resolveDatabaseConfig(env = process.env) {
  const canonical = env.DATABASE_URL?.trim() || "";
  const neon = env.IMPRINT_DATABASE_URL?.trim() || "";
  const canonicalDirect = env.DATABASE_URL_UNPOOLED?.trim() || "";
  const neonDirect = env.IMPRINT_DATABASE_URL_UNPOOLED?.trim() || "";
  if (canonical && neon && canonical !== neon) {
    throw new Error("Conflicting database URL aliases; configure only the intended database");
  }
  if (canonical && neon && canonicalDirect && neonDirect && canonicalDirect !== neonDirect) {
    throw new Error("Conflicting direct database URL aliases");
  }
  return {
    runtimeUrl: canonical || neon,
    migrationUrl: canonical && neon ? canonicalDirect || neonDirect
      : canonical ? canonicalDirect
      : neon ? neonDirect : "",
  };
}
