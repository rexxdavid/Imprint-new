import { approvedClientRuntime } from "./ava-runtime";

// Owner-approved policy for the public client-testing release. This is a
// server decision. No URL, cookie, submission or admin receipt selects it.
// Switch the release default off when testing ends. An explicit server "0"
// can close testing sooner. QA, local builds and other databases stay closed.
const PUBLIC_TESTING_RELEASE = true;
export function clientTesting(env: Record<string, string | undefined> = process.env): boolean {
  return PUBLIC_TESTING_RELEASE &&
    (env.IMPRINT_CLIENT_TESTING === undefined || env.IMPRINT_CLIENT_TESTING === "1") &&
    approvedClientRuntime(env as NodeJS.ProcessEnv);
}
