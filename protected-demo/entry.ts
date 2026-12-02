import sources from "./sources.json";
import { serveStudio } from "./workspace";

interface Environment { DRAFTS: D1Database; ASSETS: Fetcher; PHX: Fetcher; DEMO_HASH: string }
const slug = "arcs-la-wao";
const server = "https://wao-demo.kerr-greg.workers.dev";
const definitions = [
  ["arcs_sources","Read the chapter sources, their reporting periods, and the evidence available in Story Studio."],
  ["phx_projects","Read the PHX project registration for ARCS LA."],
  ["phx_agents","Read the registered PHX agent identities."]
].map(([name,description])=>({name,description,inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true}}));

async function basicAuth(auth: string, expected: string) {
  if (!auth.startsWith("Basic ") || auth.length>1024 || !/^[a-f0-9]{64}$/.test(expected || "")) return false;
  let value; try {value=atob(auth.slice(6));} catch {return false;}
  if (!value.startsWith("demo:")) return false;
  const actual=await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.slice(5)));
  const subtle = crypto.subtle;
  if (!("timingSafeEqual" in subtle) || typeof subtle.timingSafeEqual !== "function") return false;
  return subtle.timingSafeEqual(actual, Uint8Array.from(expected.match(/../g)!, part=>parseInt(part,16))) === true;
}
function secured(response: Response) {
  const out=new Response(response.body,response);
  out.headers.set("Cache-Control","private, no-store");
  out.headers.set("X-Robots-Tag","noindex, nofollow, noarchive, nosnippet");
  out.headers.set("X-Content-Type-Options","nosniff");
  out.headers.set("Referrer-Policy","no-referrer");
  out.headers.set("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  return out;
}
function notAuthorized(mcp: boolean) {
  return new Response("Sign in to the protected demonstration.",{status:401,
    headers:{"WWW-Authenticate":mcp?'Bearer realm="PHX connector"':'Basic realm="WAO demonstration", charset="UTF-8"'}});
}
function hub(env: Environment, path:string, auth:string, method:string, params:object={}) {
  return env.PHX.fetch(server+path,{method:"POST",redirect:"manual",
    headers:{Authorization:auth,"Content-Type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
}
async function mcp(request: Request, env: Environment, path: string) {
  const auth=request.headers.get("Authorization") || "";
  if (auth.length>1024 || !/^(Basic|Bearer) .+/.test(auth)) return notAuthorized(true);
  const origin=request.headers.get("Origin");
  if (origin && origin!==new URL(request.url).origin) return new Response(null,{status:403});
  if (request.method!=="POST") return new Response(null,{status:405,headers:{Allow:"POST"}});
  const check=await hub(env,path,auth,"ping");
  if (check.status===401) return notAuthorized(true);
  if (!check.ok) return new Response(null,{status:check.status});
  const ping:any=await check.json();
  if (ping.id!==1 || !ping.result) return new Response(null,{status:503});
  if (request.headers.get("Content-Type")?.split(";")[0]!=="application/json") return new Response(null,{status:415});
  const reader=request.body?.getReader(); if (!reader) return new Response(null,{status:400});
  const decoder=new TextDecoder(); let text="", size=0;
  for (;;) {
    const part=await reader.read(); if (part.done) break;
    size+=part.value.length;
    if (size>16384) {await reader.cancel();return new Response(null,{status:413});}
    text+=decoder.decode(part.value,{stream:true});
  }
  let msg; try {msg=JSON.parse(text+decoder.decode());} catch {return new Response(null,{status:400});}
  const err=(code:number,message:string)=>Response.json({jsonrpc:"2.0",id:msg?.id??null,error:{code,message}});
  const ok=(result:unknown)=>Response.json({jsonrpc:"2.0",id:msg.id,result});
  if (msg?.jsonrpc!=="2.0" || typeof msg.method!=="string") return err(-32600,"Invalid request");
  if (msg.id===undefined) return msg.method.startsWith("notifications/")?new Response(null,{status:202}):err(-32600,"Missing id");
  if (msg.method==="ping") return ok({});
  if (msg.method==="initialize") {
    const version=msg.params?.protocolVersion;
    return ok({protocolVersion:["2024-11-05","2025-03-26","2025-06-18","2025-11-25"].includes(version)?version:"2025-06-18",
      capabilities:{tools:{}},serverInfo:{name:"arcs-story-studio",version:"1.0.0"}});
  }
  if (msg.method==="tools/list") return ok({tools:definitions});
  if (msg.method!=="tools/call") return err(-32601,"Method unavailable");
  const name=msg.params?.name, args=msg.params?.arguments??{};
  if (!definitions.some(t=>t.name===name) || typeof args!=="object" || Array.isArray(args) || Object.keys(args).length) return err(-32602,"Unknown tool or arguments");
  let result:unknown={project:slug,sources};
  if (name!=="arcs_sources") {
    const reply=await hub(env,path,auth,"tools/call",{name,arguments:{}});
    if (!reply.ok) return err(-32002,"PHX unavailable");
    const data:any=await reply.json();
    const value=JSON.parse(data.result.content[0].text);
    result={observedAt:value.observedAt,rows:name==="phx_agents"?value.rows:value.rows.filter((r:any)=>r.slug===slug)};
  }
  return ok({content:[{type:"text",text:JSON.stringify(result)}],isError:false});
}
export default {async fetch(request: Request, env: Environment) {
  const path=new URL(request.url).pathname;
  try {
    if (path==="/robots.txt") return secured(new Response("User-agent: *\nDisallow: /\n"));
    if (path==="/mcp" || /^\/agents\/[a-z0-9-]+\/mcp$/.test(path)) return secured(await mcp(request,env,path));
    if (!await basicAuth(request.headers.get("Authorization")||"",env.DEMO_HASH)) return secured(notAuthorized(false));
    return secured(await serveStudio(request,env));
  } catch { return secured(Response.json({error:"Story Studio is temporarily unavailable."},{status:503})); }
}};
