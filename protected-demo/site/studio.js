const byId = id => document.getElementById(id);
const editor = byId("editor"), scenes = byId("scenes"), picker = byId("fact"), status = byId("status");
let id = crypto.randomUUID(), version = 0, lastSaved = null, dirty = false, savedDrafts = [];
const evidence = new Map();

async function api(path, options) {
  const response = await fetch("/api/" + path, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "The workspace could not complete this action.");
  return payload;
}
function summary() {
  const total = [...scenes.querySelectorAll(".seconds")].reduce((sum, el) => sum + Number(el.value || 0), 0);
  byId("runtime").textContent = total + " seconds";
  byId("export").disabled = !lastSaved || dirty;
}
function changed() {
  dirty = true;
  status.textContent = "Unsaved changes.";
  summary();
}
function addScene(factId, row) {
  const source = evidence.get(factId);
  const card = byId("scene-template").content.firstElementChild.cloneNode(true);
  card.dataset.fact = factId;
  card.querySelector("h3").textContent = source.fact.heading;
  card.querySelector(".source-note").textContent = source.title + " · " + source.period;
  card.querySelector(".narration").value = row?.audio ?? source.fact.text;
  card.querySelector(".visual").value = row?.visual ?? "";
  card.querySelector(".seconds").value = row?.duration ?? 15;
  card.querySelector(".remove").onclick = () => { card.remove(); changed(); };
  scenes.append(card);
  summary();
}
function show(story) {
  lastSaved = story;
  id = story?.id ?? crypto.randomUUID();
  version = story?.version ?? 0;
  byId("title").value = story?.film.title ?? "";
  scenes.replaceChildren();
  for (const scene of story?.script.scenes ?? []) addScene(scene.claim_ids[0], scene);
  dirty = false;
  summary();
  status.textContent = story ? "Opened revision " + version + "." : "Choose a source and add a scene.";
}
function sources(data) {
  const library = byId("library"); library.replaceChildren(); picker.replaceChildren(); evidence.clear();
  for (const item of data) {
    const section = document.createElement("div"); section.className = "source-entry";
    const link = document.createElement("a"); link.href = item.url; link.textContent = item.title;
    link.target = "_blank"; link.rel = "noopener noreferrer";
    const date = document.createElement("small"); date.textContent = item.period + " · Checked " + item.checkedAt;
    const details = document.createElement("details"), label = document.createElement("summary"), list = document.createElement("ul");
    label.textContent = "View source notes";
    const group = document.createElement("optgroup"); group.label = item.title;
    for (const fact of item.facts) {
      evidence.set(fact.id, {fact, title: item.title, period: item.period});
      group.append(new Option(fact.heading, fact.id));
      const li = document.createElement("li"); li.textContent = fact.text; list.append(li);
    }
    picker.append(group); details.append(label, list); section.append(link, date, details); library.append(section);
  }
}
function mayLeave() { return !dirty || confirm("Discard the unsaved changes to this draft?"); }
function busy(state) {
  byId("fields").disabled = state;
  byId("new").disabled = state;
  for (const button of byId("saved").querySelectorAll("button")) button.disabled = state;
}
function savedList(drafts) {
  savedDrafts = drafts;
  const list = byId("saved"); list.replaceChildren();
  if (!drafts.length) { const li = document.createElement("li"); li.textContent = "No saved drafts yet."; list.append(li); }
  for (const draft of drafts) {
    const button = document.createElement("button"); button.type = "button";
    button.textContent = draft.title + " · v" + draft.version;
    button.onclick = async () => {
      if (!mayLeave()) return;
      busy(true);
      try { show(await api("drafts/" + draft.id)); } catch (error) { status.textContent = error.message; }
      finally { busy(false); }
    };
    const li = document.createElement("li"); li.append(button); list.append(li);
  }
}
byId("new").onclick = () => { if (mayLeave()) { show(null); byId("title").focus(); } };
byId("add").onclick = () => {
  if (scenes.children.length >= 12) {status.textContent = "A draft can contain up to 12 scenes."; return;}
  addScene(picker.value); changed(); scenes.lastElementChild.querySelector(".visual").focus();
};
editor.addEventListener("input", event => { if (event.target !== picker) changed(); });
editor.onsubmit = async event => {
  event.preventDefault();
  if (!scenes.children.length) {status.textContent = "Add a scene before saving."; return;}
  const draft = {id, baseVersion: version, title: byId("title").value,
    scenes: [...scenes.children].map(card => ({fact: card.dataset.fact, narration: card.querySelector(".narration").value,
      visual: card.querySelector(".visual").value, seconds: Number(card.querySelector(".seconds").value)}))};
  busy(true);
  try {
    const story = await api("drafts", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(draft)});
    show(story);
    savedList([{id: story.id, version: story.version, title: story.film.title}, ...savedDrafts.filter(draft => draft.id !== story.id)]);
    status.textContent = "Saved revision " + version + ".";
  } catch (error) { status.textContent = error.message; }
  finally { busy(false); }
};
byId("export").onclick = () => {
  if (!lastSaved || dirty) return;
  const object = URL.createObjectURL(new Blob([JSON.stringify(lastSaved,null,2)],{type:"application/json"}));
  const link = document.createElement("a"); link.href = object; link.download = "arcs-story-"+id+"-v"+version+".json";
  link.click(); setTimeout(()=>URL.revokeObjectURL(object),1000);
};
async function openWorkspace() {
  byId("retry").hidden = true;
  busy(true);
  try {
    const workspace = await api("workspace");
    sources(workspace.sources); savedList(workspace.drafts); show(null); busy(false);
  } catch (error) {
    status.textContent = error.message;
    byId("retry").hidden = false;
  }
}
byId("retry").onclick = openWorkspace;
await openWorkspace();
