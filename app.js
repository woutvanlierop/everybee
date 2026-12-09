"use strict";

const $ = id => document.getElementById(id);
const sample = [
  {id: "sample-1", name: "Bombus terrestris", family: "Apidae"},
  {id: "sample-2", name: "Apis mellifera", family: "Apidae"},
  {id: "sample-3", name: "Osmia bicornis", family: "Megachilidae"},
  {id: "sample-4", name: "Andrena fulva", family: "Andrenidae"},
  {id: "sample-5", name: "Halictus rubicundus", family: "Halictidae"},
  {id: "sample-6", name: "Colletes succinctus", family: "Colletidae"},
  {id: "sample-7", name: "Melitta haemorrhoidalis", family: "Melittidae"},
  {id: "sample-8", name: "Megachile centuncularis", family: "Megachilidae"},
  {id: "sample-9", name: "Bombus pascuorum", family: "Apidae"},
  {id: "sample-10", name: "Bombus lapidarius", family: "Apidae"},
  {id: "sample-11", name: "Osmia cornuta", family: "Megachilidae"},
];
let bees = sample;
let listView = false;
let importId = 0;
const worker = new Worker("worker.js");
const file = $("file");

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function render() {
  const query = $("search").value.trim().toLocaleLowerCase();
  const family = $("family").value;
  const shown = bees.filter(bee => (!family || bee.family === family) && bee.name.toLocaleLowerCase().includes(query));
  const collage = $("collage");
  collage.classList.toggle("list", listView);
  collage.replaceChildren();
  const genera = new Map();
  shown.forEach(bee => {
    const genus = bee.name.trim().split(/\s+/)[0];
    if (!genera.has(genus)) genera.set(genus, []);
    genera.get(genus).push(bee);
  });
  [...genera.entries()].sort(([a], [b]) => a.localeCompare(b)).forEach(([genus, group]) => {
    const section = element("section", "genus");
    const heading = element("h3", "genus-name", genus);
    const cluster = element("div", "genus-bees");
    group.sort((a, b) => a.name.localeCompare(b.name)).forEach((bee, index) => {
      const item = element("article", "bee");
      const illustration = element("span", "bee-art");
      illustration.setAttribute("aria-hidden", "true");
      illustration.dataset.variant = String(index % 4);
      item.append(illustration, element("span", "bee-name", bee.name));
      cluster.append(item);
    });
    section.append(heading, cluster);
    collage.append(section);
  });
  $("empty").hidden = shown.length > 0;
}

function setFamilies() {
  const select = $("family");
  select.replaceChildren(new Option("All families", ""));
  [...new Set(bees.map(bee => bee.family))].sort().forEach(family => select.add(new Option(family, family)));
}

worker.onmessage = event => {
  const message = event.data;
  if (message.id !== undefined && message.id !== importId) return;
  if (message.type === "ready") {
    file.disabled = false;
    $("status").textContent = "Your file stays in this browser.";
    $("catalogue-date").textContent = `, accessed ${message.retrieved.slice(0, 10)}`;
  } else if (message.type === "error") {
    $("status").textContent = `Could not ${message.id === undefined ? "start the importer" : "read this file"}: ${message.message}`;
    file.disabled = message.id === undefined;
  } else if (message.type === "result") {
    bees = message.result.species;
    $("mode").textContent = "YOUR COLLAGE";
    $("collection-title").textContent = "Your bees";
    $("summary").textContent = `${bees.length} species · ${message.result.rows} rows read`;
    $("status").textContent = "Your file was read in this browser.";
    $("search").value = "";
    setFamilies();
    const review = $("review");
    review.replaceChildren();
    message.result.review.forEach(item => review.append(element("li", "", `${item.name} — ${item.reason} (row ${item.row})`)));
    $("review-count").textContent = `(${message.result.review.length})`;
    $("review-section").hidden = message.result.review.length === 0;
    render();
  }
};
worker.onerror = () => {
  file.disabled = true;
  $("status").textContent = "Could not start the importer. Check your connection and reload.";
};
file.addEventListener("change", async () => {
  if (!file.files.length) return;
  const id = ++importId;
  $("status").textContent = "Reading your file…";
  try {
    const text = await file.files[0].text();
    if (id === importId) worker.postMessage({type: "import", id, text});
  } catch {
    if (id === importId) $("status").textContent = "Could not read this file. Please try again.";
  } finally {
    file.value = "";
  }
});
$("search").addEventListener("input", render);
$("family").addEventListener("change", render);
$("toggle").addEventListener("click", () => {
  listView = !listView;
  $("toggle").setAttribute("aria-pressed", String(listView));
  $("toggle").textContent = listView ? "Collage view" : "List view";
  render();
});
setFamilies();
render();
