// Operator command in the server image. Pass one JSON object through stdin,
// never a resume token, API key, private files or unredacted client text.
//   node scripts/studio-provision.cjs inspect   {sessionId}
//   node scripts/studio-provision.cjs grant     {sessionId, identityDigest,
//       masterDigest, publicTopic, calls, expiresAt}
//   campaign uses grant fields plus campaignId (lowercase slug), title and
//   reviewed brief. Requires an existing delivered edition. Never grants itself.
//   reconcile uses pending fields plus revision and requestDigest. The output
//   must already be linked and hash-verified. No credit is added.
//   For campaign pending, close-unfulfilled and reconcile include campaignId.
// Review the two inspected hashes against approved artwork before granting.
// pending takes the session and both reviewed digests. close-unfulfilled
// additionally requires the dispatch revision, requestDigest, and
// confirmedNoOutput:true after manually verifying no output can arrive.
// This never restores credits, retries a job or changes the expiry.
// Use an ISO UTC expiry within 24h and an explicit allowance of 1–20 calls.
import {resolveDatabaseConfig} from "../src/lib/database-config.mjs";
import {provisionStudio} from "../src/lib/studio-live/provision";

async function main() {
  const [mode,...extra]=process.argv.slice(2);
  if ((mode!=="inspect" && mode!=="grant" && mode!=="campaign" && mode!=="reconcile" && mode!=="pending" && mode!=="close-unfulfilled") || extra.length || process.stdin.isTTY) {
    throw Error("studio_provision_pass_inspect_or_grant_and_json_on_stdin");
  }
  if (!resolveDatabaseConfig().runtimeUrl) throw Error("studio_provision_no_database");
  const chunks:Buffer[]=[];
  let length=0;
  for await (const chunk of process.stdin) {
    length+=chunk.length;
    if (length>4096) throw Error("studio_provision_invalid_request");
    chunks.push(chunk);
  }
  const request:unknown=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const {sql,transaction}=await import("../src/lib/db");
  const receipt=await provisionStudio({sql,transaction},mode,request);
  console.log(JSON.stringify({mode,...receipt}));
}

main().catch((error:unknown)=>{
  // Do not print raw database errors, stack traces, credentials or client input.
  console.error(error instanceof Error && /^studio_provision_[a-z_]+$/.test(error.message)
    ? error.message : "studio_provision_check_state_and_database");
  process.exitCode=1;
});
