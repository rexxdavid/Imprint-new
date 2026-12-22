// E439 already provisions a dedicated QA namespace. No new live toggle or
// redeployment of secrets is needed for text. An explicit "0" is a kill switch.
export function approvedQaRuntime(env = process.env) {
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
