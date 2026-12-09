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
let currentResult = null;
const storageKey = "everybee.collage.v1";
const worker = new Worker("worker.js");
const file = $("file");
const remember = $("remember");
const storageStatus = $("storage-status");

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

function showResult(result) {
  currentResult = result;
  bees = result.species;
  $("mode").textContent = "YOUR COLLAGE";
  $("collection-title").textContent = "Your bees";
  $("summary").textContent = `${bees.length} species · ${result.rows} rows read`;
  $("search").value = "";
  setFamilies();
  const review = $("review");
  review.replaceChildren();
  result.review.forEach(item => review.append(element("li", "", `${item.name} — ${item.reason} (row ${item.row})`)));
  $("review-count").textContent = `(${result.review.length})`;
  $("review-section").hidden = result.review.length === 0;
  render();
}

function isSavedResult(value) {
  return value && value.version === 1 && value.result &&
    Number.isSafeInteger(value.result.rows) && value.result.rows >= 0 &&
    Array.isArray(value.result.species) && value.result.species.every(bee =>
      bee && typeof bee.id === "string" && typeof bee.name === "string" &&
      typeof bee.family === "string" && (bee.date === null || typeof bee.date === "string")) &&
    Array.isArray(value.result.review) && value.result.review.every(item =>
      item && typeof item.name === "string" && typeof item.reason === "string" &&
      Number.isSafeInteger(item.row) && item.row > 0);
}

function saveResult() {
  if (!currentResult) {
    storageStatus.textContent = "Your next imported collage will be saved on this device.";
    return;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify({version: 1, result: currentResult}));
    storageStatus.textContent = "Collage saved in this browser.";
  } catch (error) {
    storageStatus.textContent = "Could not save this collage. Check browser storage settings or available space; an older saved collage may remain.";
    console.error("Could not save the collage:", error);
  }
}

function restoreResult() {
  let saved;
  try {
    saved = localStorage.getItem(storageKey);
  } catch (error) {
    storageStatus.textContent = "Could not access saved data. Check your browser storage settings.";
    console.error("Could not access saved collage:", error);
    return;
  }
  if (saved === null) return;
  let value;
  try {
    value = JSON.parse(saved);
  } catch (error) {
    storageStatus.textContent = "Saved data could not be read. Use Forget my data to remove it.";
    console.error("Could not read saved collage:", error);
    return;
  }
  if (!isSavedResult(value)) {
    storageStatus.textContent = "Saved data is invalid or from an unsupported version. Use Forget my data to remove it.";
    return;
  }
  remember.checked = true;
  showResult(value.result);
  storageStatus.textContent = "Restored your collage from this browser.";
}

function removeSavedResult() {
  try {
    localStorage.removeItem(storageKey);
    return true;
  } catch (error) {
    storageStatus.textContent = "Could not remove saved data. Check your browser storage settings.";
    console.error("Could not remove saved collage:", error);
    return false;
  }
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
    showResult(message.result);
    $("status").textContent = "Your file was read in this browser.";
    if (remember.checked) saveResult();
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
remember.addEventListener("change", () => {
  if (remember.checked) {
    saveResult();
  } else if (removeSavedResult()) {
    storageStatus.textContent = "Saved collage removed. The current view remains until you leave or forget it.";
  } else {
    remember.checked = true;
  }
});
$("forget").addEventListener("click", () => {
  if (!removeSavedResult()) return;
  ++importId;
  remember.checked = false;
  currentResult = null;
  bees = sample;
  $("mode").textContent = "SAMPLE COLLAGE";
  $("collection-title").textContent = "A little buzz of bees";
  $("summary").textContent = "A made-up list to explore.";
  $("search").value = "";
  $("review").replaceChildren();
  $("review-section").hidden = true;
  if ($("status").textContent === "Reading your file…") {
    $("status").textContent = "Your file stays in this browser.";
  }
  setFamilies();
  render();
  storageStatus.textContent = "Saved data removed and the current collage cleared.";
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
restoreResult();
