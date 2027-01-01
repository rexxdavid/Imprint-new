// Keep runtime JavaScript exactly equivalent to the typed build configuration.
// This check runs during the image build; no network or dependency installation.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import runtimeConfig from '../deploy/next-runtime.config.mjs';
const original=readFileSync(new URL('../next.config.ts',import.meta.url),'utf8');
const expected=original.replace('import type { NextConfig } from "next";\n\n','').replace('const nextConfig: NextConfig =','const nextConfig =');
assert.notEqual(expected,original,'Expected reviewed TypeScript-only transformation');
assert.equal(readFileSync(new URL('../deploy/next-runtime.config.mjs',import.meta.url),'utf8'),expected,'Runtime config drift; review the runtime equivalent');
assert.equal(runtimeConfig.poweredByHeader,false);
assert.deepEqual(runtimeConfig.serverExternalPackages,['@electric-sql/pglite','pg','fontkit']);
const fontRoutes = runtimeConfig.outputFileTracingIncludes;
assert.ok(fontRoutes['/api/studio'].length > 0);
assert.deepEqual(fontRoutes['/api/identity/*'],fontRoutes['/api/studio']);
const client={resolve:{alias:{existing:'kept'},fallback:{existing:true}}};
assert.equal(runtimeConfig.webpack(client,{isServer:false}),client);
assert.equal(client.resolve.alias['onnxruntime-node'],false);
assert.equal(client.resolve.alias.existing,'kept');
assert.deepEqual(client.resolve.fallback,{existing:true,fs:false,path:false,crypto:false});
const server={resolve:{alias:{existing:'server'},fallback:{}}};
assert.equal(runtimeConfig.webpack(server,{isServer:true}),server);
assert.deepEqual(server.resolve,{alias:{existing:'server'},fallback:{}});
console.log('Runtime configuration equivalence verified; no TypeScript boot download required.');
