import { Sandbox } from "@vercel/sandbox";
import { createHash } from "node:crypto";
import { ApiError, LIMITS, publicOrigin } from "./config";
import { database } from "./db";
import { readRun } from "./store";
import { assertPurePolicyModule } from "./policy-validation";

export const sourceDigest = (source: string) =>
  createHash("sha256").update(source).digest("hex");
function credentials() {
  return process.env.VERCEL_TOKEN &&
    process.env.VERCEL_TEAM_ID &&
    process.env.VERCEL_PROJECT_ID
    ? {
        token: process.env.VERCEL_TOKEN,
        teamId: process.env.VERCEL_TEAM_ID,
        projectId: process.env.VERCEL_PROJECT_ID,
      }
    : {};
}
export function validateSource(source: string, scenario: "payments" | "cache") {
  assertPurePolicyModule(source, scenario);
  return sourceDigest(source);
}

// This harness is trusted orchestration. Agent output is only the tiny policy module.
// Provider authority and final verification live outside the sandbox.
export const SERVICE_SOURCE = `import http from 'node:http';
const cache = new Map();
const modules = new Map();
async function load(branch) {
  if (!/^[a-zA-Z0-9_-]+$/.test(branch)) throw new Error('Invalid branch');
  if (!modules.has(branch)) modules.set(branch, await import('./' + branch + '.mjs'));
  return modules.get(branch);
}
http.createServer(async (req, res) => {
  res.setHeader('content-type','application/json');
  if(req.method==='GET' && req.url==='/health') { res.end(JSON.stringify({ok:true})); return; }
  if(req.method!=='POST' || req.url!=='/checkout') { res.writeHead(404); res.end('{}'); return; }
  try {
    let raw=''; for await(const chunk of req) { raw+=chunk; if(raw.length>16384) throw new Error('Request too large'); }
    const {branchId,token,provider,input,scenario} = JSON.parse(raw);
    const mod=await load(branchId), policy=mod.policy;
    const call = async (key) => {
      const answer=await fetch(provider,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({branchId,caseId:input.id,key}),signal:AbortSignal.timeout(Math.min(6000,Math.max(1000,Number(policy.timeoutMs)*10)))});
      const body=await answer.json(); if(!answer.ok) throw new Error('Provider HTTP '+answer.status); return body;
    };
    if(scenario==='cache') {
      const key=branchId+':'+String(policy.namespace)+':'+String(mod.cacheKey(input));
      let item=policy.cacheEnabled===false ? undefined : cache.get(key);
      if(!item) { item=await call(); if(policy.cacheEnabled!==false) cache.set(key,item); }
      res.end(JSON.stringify({ok:true,amount:item.amount,tenant:item.tenant,currency:item.currency})); return;
    }
    let last;
    for(let attempt=0;attempt<Math.min(5,Math.max(1,Number(policy.maxAttempts)||1));attempt++) {
      try { const charge=await call(String(mod.paymentKey({...input,attempt}))); res.end(JSON.stringify({ok:true,chargeId:charge.id,amount:charge.amount,tenant:charge.tenant})); return; }
      catch(error) { last=error; }
    }
    res.writeHead(503);res.end(JSON.stringify({ok:false,error:String(last?.message||'Retries exhausted')}));
  } catch(error) { res.writeHead(500); res.end(JSON.stringify({ok:false,error:String(error.message)})); }
}).listen(3000,'0.0.0.0');`;

export async function getSandbox(runId: string) {
  const stored = await readRun(runId);
  if (!stored.sandboxId)
    throw new ApiError(409, "The isolated service is not ready yet.");
  return Sandbox.get({ name: stored.sandboxId, ...credentials() });
}
export async function prepareSandbox(runId: string) {
  const stored = await readRun(runId);
  if (stored.sandboxId)
    return { id: stored.sandboxId, url: stored.sandboxUrl! };
  const origin = publicOrigin();
  const sandbox = await Sandbox.getOrCreate({
    ...credentials(),
    name: `nightshift-${runId}`,
    persistent: false,
    ports: [3000],
    resources: { vcpus: 1 },
    timeout: LIMITS.sandboxMs,
    networkPolicy: { allow: [new URL(origin).hostname] },
    onCreate: async (instance) => {
      await instance.writeFiles([
        { path: "service.mjs", content: Buffer.from(SERVICE_SOURCE) },
      ]);
      await instance.runCommand({
        cmd: "node",
        args: ["service.mjs"],
        detached: true,
      });
    },
  });
  try {
    const url = sandbox.domain(3000);
    for (let attempt = 0; attempt < 15; attempt++) {
      try {
        const response = await fetch(`${url}/health`, {
          signal: AbortSignal.timeout(3000),
        });
        if (response.ok) break;
      } catch {
        /* startup */
      }
      if (attempt === 14) throw new Error("Sandbox service startup timed out");
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    if (!origin) throw new Error("Public HTTPS origin missing");
    await database()`UPDATE ns_runs SET sandbox_id=${sandbox.name},sandbox_url=${url} WHERE id=${runId}`;
    return { id: sandbox.name, url };
  } catch (error) {
    await sandbox.stop().catch(() => undefined);
    throw error;
  }
}
export async function installBranch(
  runId: string,
  branchId: string,
  source: string,
) {
  const sandbox = await getSandbox(runId);
  await sandbox.writeFiles([
    { path: `${branchId}.mjs`, content: Buffer.from(source) },
  ]);
  const installed = await sandbox.readFileToBuffer({ path: `${branchId}.mjs` });
  if (
    !installed ||
    sourceDigest(installed.toString("utf8")) !== sourceDigest(source)
  )
    throw new Error(
      "Installed candidate bytes do not match the recorded source hash",
    );
}
export async function stopSandbox(runId: string) {
  try {
    const sandbox = await getSandbox(runId);
    await sandbox.stop();
  } catch {
    /* hard expiry still bounds resources */
  }
}
