// E439 already provisions a dedicated QA namespace. No new live toggle or
// redeployment of secrets is needed for text. An explicit "0" is a kill switch.
export function approvedQaRuntime(env = process.env) {
  if (env.IMPRINT_AVA_CLIENT !== undefined || env.IMPRINT_AVA_CLIENT_KEY) return false;
  if (env.IMPRINT_AVA_QA !== undefined) return env.IMPRINT_AVA_QA === "1";
  if (env.GITHUB_ACTIONS || env.IMPRINT_ACCEPTANCE_SYNTHETIC || env.IMPRINT_REQUIRE_DATABASE !== "1" ||
      env.IMPRINT_ENABLE_FOLLOWUP !== "1" || env.IMPRINT_REALTIME_LOCAL === "1" ||
      env.IMPRINT_SEMANTIC_PROVIDER_CLEARED !== "1" || env.IMPRINT_REALTIME_SEMANTIC !== "1" ||
      env.IMPRINT_ENABLE_CLIENT_AI !== "1" || env.IMPRINT_OPENROUTER_RETENTION !== "approved_safety_retention" ||
      env.IMPRINT_OPENROUTER_MODELS !== "openai/gpt-6.2-sol") return false;
  return [env.DATABASE_URL, env.DATABASE_URL_UNPOOLED].every(value => {
    if (!value || !URL.canParse(value)) return false;
    const url = new URL(value);
    return /^postgres(ql)?:$/.test(url.protocol) && url.hostname === "imprint-qa-db" &&
      url.pathname === "/imprint_qa" && !url.search && !url.hash && (!url.port || url.port === "5432");
  });
}

// Production has a separate credential, database, activation decision and provider meter.
// Older paired deployments attest the original "10" environment marker. Its
// value never grants funds. Only the dedicated key determines available credit.
// The legacy modules cannot discover this key via openRouterKey().
export function approvedClientRuntime(env = process.env) {
  if (typeof window !== "undefined" || env.NODE_ENV !== "production" ||
      env.IMPRINT_AVA_CLIENT !== "1" || env.IMPRINT_AVA_QA !== undefined ||
      env.GITHUB_ACTIONS || env.IMPRINT_ACCEPTANCE_SYNTHETIC || env.IMPRINT_REQUIRE_DATABASE !== "1" ||
      env.IMPRINT_ENABLE_FOLLOWUP === "1" || env.IMPRINT_ENABLE_CLIENT_AI !== "1" ||
      env.IMPRINT_REALTIME_LOCAL !== "0" || env.IMPRINT_REALTIME_SEMANTIC !== "1" ||
      env.IMPRINT_SEMANTIC_PROVIDER_CLEARED !== "1" || env.IMPRINT_OPENROUTER_API_KEY ||
      env.IMPRINT_OPENROUTER_MODELS !== "openai/gpt-6.2-sol" ||
      env.IMPRINT_OPENROUTER_RETENTION !== "approved_safety_retention" ||
      (env.IMPRINT_AVA_CLIENT_CAP_USD !== undefined && !["10","unlimited"].includes(env.IMPRINT_AVA_CLIENT_CAP_USD)) || !/^sk-or-v1-[0-9a-f]{64}$/.test(env.IMPRINT_AVA_CLIENT_KEY ?? "") ||
      (env.IMPRINT_DATABASE_URL && env.IMPRINT_DATABASE_URL !== env.DATABASE_URL) ||
      (env.IMPRINT_DATABASE_URL_UNPOOLED && env.IMPRINT_DATABASE_URL_UNPOOLED !== env.DATABASE_URL_UNPOOLED)) return false;
  return [env.DATABASE_URL, env.DATABASE_URL_UNPOOLED].every(value => {
    if (!value || !URL.canParse(value)) return false;
    const url = new URL(value);
    return /^postgres(ql)?:$/.test(url.protocol) && url.hostname === "imprint-test-db" &&
      url.pathname === "/imprint_test" && !url.search && !url.hash && (!url.port || url.port === "5432");
  });
}

export function avaProviderKey(route: "text" | "files" | "voice", env = process.env) {
  if (approvedQaRuntime(env)) return env.IMPRINT_OPENROUTER_API_KEY?.trim() || "";
  if (!approvedClientRuntime(env) || (route === "voice" && env.IMPRINT_AVA_CLIENT_VOICE !== "1") ||
      (route === "files" && env.IMPRINT_AVA_CLIENT_FILES !== "1")) return "";
  return env.IMPRINT_AVA_CLIENT_KEY || "";
}
