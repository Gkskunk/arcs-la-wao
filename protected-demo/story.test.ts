import assert from "node:assert/strict";
import test from "node:test";
import { submission, buildStory } from "./story";

const draft = {id:"cb993803-c3fb-4fd5-82b3-53a6cc65e231",baseVersion:0,title:"Founding date",scenes:[
  {fact:"incorporation",seconds:30,narration:"A date in the chapter history.",visual:"Set the date on a plain background."}
]};
test("exports a versioned Story Studio script linked to the chapter evidence", () => {
  const story = buildStory(submission.parse(draft));
  assert.equal(story.version,1);
  assert.equal(story.film.target_seconds,30);
  assert.deepEqual(story.film.uses,["internal_review"]);
  assert.equal(story.script.scenes[0].claim_ids[0],story.evidence[0].claim_id);
  assert.equal(story.evidence[0].source_id,"source-history");
});
test("requires a known fact and supported runtime", () => {
  for (const part of [{fact:"absent"},{seconds:5},{visual:""}]) {
    assert.equal(submission.safeParse({...draft,scenes:[{...draft.scenes[0],...part}]}).success,false);
  }
});
