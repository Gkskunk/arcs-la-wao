# Protected Story Studio

The Worker serves the ARCS LA Story Studio editor, versioned scripts and a dated source library. Published source notes are available through the tenant MCP tool `arcs_sources`. The editor and downloads use the repository's film and script schemas in `server/model.ts`.

The production database starts empty. Each browser has an HTTPS-only workspace cookie and a separate encryption key derived from that cookie. Saves append a revision in D1. The export contains the saved film, script, source IDs, URLs and reporting periods. Clearing the browser credential removes access to that browser’s drafts.

Use the Worker configuration example for local binding names. Bind D1 as `DRAFTS`, run `schema.sql` on that database and bind the PHX gateway as `PHX`. Set the demo login verifier `DEMO_HASH` privately. The Worker authenticates each asset request. The PHX service binding checks the credential on incoming MCP requests.

The source library uses public chapter material. The separate origin-story video, chapter member information and local historical database are outside this release.
