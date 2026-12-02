import { buildStory, submission } from "./story";
import sources from "./sources.json";

type Env = { DRAFTS: D1Database; ASSETS: Fetcher };
const cookieName = "__Host-arcs_studio";
const utf8 = new TextEncoder();
const hex = (data: Uint8Array) => Array.from(data, byte => byte.toString(16).padStart(2, "0")).join("");
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, c => String.fromCharCode(c)).join(""));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
async function digest(text: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(text)));
}
async function protect(key: CryptoKey, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({name:"AES-GCM", iv}, key, utf8.encode(text));
  return toBase64(iv) + "." + toBase64(new Uint8Array(encrypted));
}
async function reveal(key: CryptoKey, cipher: string) {
  const [iv, data] = cipher.split(".").map(fromBase64);
  const plain = await crypto.subtle.decrypt({name:"AES-GCM", iv}, key, data);
  return JSON.parse(new TextDecoder().decode(plain));
}
const fail = (reason: string, status: number) => Response.json({error:reason}, {status});
async function body(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const decoder = new TextDecoder("utf-8", {fatal:true});
  let total = 0, text = "";
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 65536) { await reader.cancel(); throw new RangeError(); }
    text += decoder.decode(value, {stream:true});
  }
  return JSON.parse(text + decoder.decode());
}

export async function serveStudio(request: Request, env: Env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) {
    if (!["GET","HEAD"].includes(request.method)) return fail("Method unavailable",405);
    return env.ASSETS.fetch(request);
  }
  if (url.pathname === "/api/sources" && request.method === "GET") return Response.json({sources});
  let token = request.headers.get("cookie")?.split(";").map(s=>s.trim()).find(s=>s.startsWith(cookieName+"="))?.slice(cookieName.length+1);
  const known = !!token && /^[a-f0-9]{64}$/.test(token);
  if (!known) {
    if (url.pathname !== "/api/workspace" || request.method !== "GET") return fail("Open the workspace first",401);
    token = hex(crypto.getRandomValues(new Uint8Array(32)));
  }
  const owner = hex(await digest("arcs-owner:" + token));
  const key = await crypto.subtle.importKey("raw", await digest("arcs-drafts:" + token), "AES-GCM", false, ["encrypt","decrypt"]);
  if (url.pathname === "/api/workspace" && request.method === "GET") {
    const result = await env.DRAFTS.prepare("SELECT v.draft_id,v.revision,v.ciphertext FROM story_versions v JOIN (SELECT draft_id,MAX(revision) AS revision FROM story_versions WHERE owner=? GROUP BY draft_id) latest USING(draft_id,revision) WHERE v.owner=? ORDER BY v.updated DESC,v.draft_id").bind(owner,owner).all<{draft_id:string;revision:number;ciphertext:string}>();
    const drafts = await Promise.all(result.results.map(async r => ({id:r.draft_id,version:r.revision,title:(await reveal(key,r.ciphertext)).film.title})));
    const headers = new Headers();
    if (!known) headers.set("Set-Cookie",cookieName+"="+token+"; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict");
    return Response.json({sources, drafts},{headers});
  }
  const match = /^\/api\/drafts\/([a-f0-9-]{36})$/.exec(url.pathname);
  if (match && request.method === "GET") {
    const row = await env.DRAFTS.prepare("SELECT ciphertext FROM story_versions WHERE owner=? AND draft_id=? ORDER BY revision DESC LIMIT 1").bind(owner,match[1]).first<{ciphertext:string}>();
    return row ? Response.json(await reveal(key,row.ciphertext)) : fail("Draft unavailable in this browser",404);
  }
  if (url.pathname !== "/api/drafts" || request.method !== "POST") return fail("Route unavailable",404);
  if (request.headers.get("Origin") !== url.origin || request.headers.get("Sec-Fetch-Site") === "cross-site") return fail("Open the editor on this site",403);
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") return fail("JSON required",415);
  let input;
  try { input = await body(request); } catch (error) { return fail("Invalid request body",error instanceof RangeError ? 413 : 400); }
  const parsed = submission.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message,400);
  const story = buildStory(parsed.data);
  const serialized = JSON.stringify(story);
  const fingerprint = hex(await digest(token + ":" + serialized));
  const sealed = await protect(key,serialized);
  // The next revision and workspace quota are checked inside the same D1 statement.
  const committed = await env.DRAFTS.prepare(`
    INSERT OR IGNORE INTO story_versions(owner,draft_id,revision,fingerprint,ciphertext)
    SELECT ?1,?2,?3,?4,?5 WHERE
      (SELECT COALESCE(MAX(revision),0) FROM story_versions WHERE owner=?1 AND draft_id=?2)=?6
      AND (?6>0 OR (SELECT COUNT(*) FROM story_versions WHERE owner=?1 AND revision=1)<64)
  `).bind(owner,story.id,story.version,fingerprint,sealed,parsed.data.baseVersion).run();
  if (committed.meta.changes === 1) return Response.json(story,{status:201});
  const existing = await env.DRAFTS.prepare("SELECT fingerprint FROM story_versions WHERE owner=? AND draft_id=? AND revision=?").bind(owner,story.id,story.version).first<{fingerprint:string}>();
  if (existing?.fingerprint === fingerprint) return Response.json(story);
  return fail("The draft changed or this workspace reached its draft limit. Reopen the saved draft before editing.",409);
}
