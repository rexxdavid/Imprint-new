// Synthetic deployment profile for local tests only. Import db.ts and check
// resetLocalDbForTests before installing this profile for PGlite route tests.
export function clientTestingEnv(extra:Partial<NodeJS.ProcessEnv>={}):NodeJS.ProcessEnv {
  const url="postgresql://synthetic:synthetic@imprint-test-db:5432/imprint_test";
  return {NODE_ENV:"production",DATABASE_URL:url,DATABASE_URL_UNPOOLED:url,
    IMPRINT_REQUIRE_DATABASE:"1",IMPRINT_AVA_CLIENT:"1",IMPRINT_AVA_CLIENT_CAP_USD:"10",
    IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_LOCAL:"0",IMPRINT_REALTIME_SEMANTIC:"1",
    IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_CLIENT_TESTING:"1",...extra};
}
