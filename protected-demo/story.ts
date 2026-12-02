import { z } from "zod";
import { schemas } from "../server/model";
import sources from "./sources.json";

const facts = new Map(sources.flatMap(source => source.facts.map(fact => [fact.id, {source, fact}] as const)));
const scene = z.object({
  fact: z.string().refine(key => facts.has(key), "Choose a published source"),
  seconds: z.number().int().min(1).max(600),
  narration: z.string().trim().min(1).max(1200),
  visual: z.string().trim().min(1).max(600)
}).strict();
export const submission = z.object({
  id: z.string().uuid(),
  baseVersion: z.number().int().min(0).max(999),
  title: z.string().trim().min(1).max(160),
  scenes: z.array(scene).min(1).max(12)
}).strict().refine(value => {
  const total = value.scenes.reduce((sum, item) => sum + item.seconds, 0);
  return total >= 15 && total <= 1200;
}, {message:"A story must run from 15 seconds to 20 minutes."});

export function buildStory(input: z.infer<typeof submission>) {
  const version = input.baseVersion + 1;
  const film = schemas.film!.parse({
    title: input.title, logline: input.scenes[0].narration.slice(0, 600),
    scholar_ids: [], audience: "Production demonstration", uses: ["internal_review"],
    treatment: input.scenes.map(s => s.narration).join("\n\n"),
    target_seconds: input.scenes.reduce((sum, s) => sum + s.seconds, 0),
    owner: "workspace-editor", scientific_reviewer: "unassigned", editorial_reviewer: "unassigned",
    stage: "development", restrictions: "Draft for internal review. An editor must check wording against its source."
  });
  const script = schemas.script!.parse({
    film_id: input.id, title: film.title, version,
    scenes: input.scenes.map((s, index) => ({
      id: "scene-" + (index + 1), order: index + 1, purpose: facts.get(s.fact)!.fact.heading,
      duration: s.seconds, audio: s.narration, audio_type: "proposed_narration", visual: s.visual,
      visual_class: "illustrative_animation", claim_ids: [s.fact], quote_ids: [], asset_ids: [], status: "draft"
    }))
  });
  const selected = new Set(input.scenes.map(s => s.fact));
  const evidence = sources.flatMap(s => s.facts.filter(f => selected.has(f.id)).map(f => ({
    claim_id: f.id, source_id: s.id, title: s.title, url: s.url, period: s.period,
    checkedAt: s.checkedAt, source_wording: f.text
  })));
  return {id: input.id, version, film, script, evidence};
}
