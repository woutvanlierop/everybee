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
const artboard = $("artboard");
const svgNS = "http://www.w3.org/2000/svg";
let visibleGroups = [];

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
  const list = $("species-list");
  list.replaceChildren();
  const genera = new Map();
  shown.forEach(bee => {
    const genus = bee.name.trim().split(/\s+/)[0];
    if (!genera.has(genus)) genera.set(genus, []);
    genera.get(genus).push(bee);
  });
  visibleGroups = [...genera.entries()].sort(([a], [b]) => a.localeCompare(b));
  visibleGroups.forEach(([genus, group]) => {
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
    list.append(section);
  });
  drawCollage();
  $("empty").hidden = shown.length > 0;
  $("export").disabled = shown.length === 0;
}

function svgElement(tag, attributes = {}, text = "") {
  const node = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (text) node.textContent = text;
  return node;
}

function drawCollage(aspectRatio) {
  const width = 1000;
  const rect = artboard.getBoundingClientRect();
  const height = width * (typeof aspectRatio === "number" ? aspectRatio : rect.width && rect.height ? rect.height / rect.width : 0.65);
  artboard.setAttribute("viewBox", `0 0 ${width} ${height}`);
  artboard.replaceChildren();
  if (!visibleGroups.length) return;

  const groups = visibleGroups.map(([genus, species], index) => {
    const columns = Math.ceil(Math.sqrt(species.length * 1.4));
    const rows = Math.ceil(species.length / columns);
    return {genus, species, index, columns, width: columns * 105 + 54, height: rows * 100 + 45};
  }).sort((a, b) => b.height - a.height || b.width - a.width);
  function pack(scale) {
    const gap = 12 * scale;
    let x = gap, y = gap, rowHeight = 0;
    const positions = [];
    for (const group of groups) {
      const w = group.width * scale, h = group.height * scale;
      if (w + gap * 2 > width || h + gap * 2 > height) return null;
      if (x + w + gap > width) {
        x = gap;
        y += rowHeight + gap;
        rowHeight = 0;
      }
      if (y + h + gap > height) return null;
      positions.push({group, x, y, w, h});
      x += w + gap;
      rowHeight = Math.max(rowHeight, h);
    }
    return positions;
  }
  let low = 0, high = 4;
  for (let i = 0; i < 32; i++) {
    const middle = (low + high) / 2;
    if (pack(middle)) low = middle;
    else high = middle;
  }
  const positions = pack(low);
  if (!positions) return;
  const gap = 12 * low;
  const bounds = positions.reduce((acc, p) => ({
    right: Math.max(acc.right, p.x + p.w),
    bottom: Math.max(acc.bottom, p.y + p.h),
  }), {right: 0, bottom: 0});
  const offsetX = (width - bounds.right - gap) / 2;
  const offsetY = (height - bounds.bottom - gap) / 2;
  const colours = ["#f0eddf", "#e8eee1", "#f4e9d8", "#e8e9f0", "#f3e5e2"];
  positions.forEach(({group, x, y}) => {
    const cluster = svgElement("g", {transform: `translate(${x + offsetX} ${y + offsetY}) scale(${low})`});
    cluster.append(svgElement("rect", {x: 0, y: 0, width: group.width, height: group.height,
      rx: Math.min(group.width, group.height) * 0.32, fill: colours[group.index % colours.length]}));
    const heading = svgElement("text", {x: group.width / 2, y: 20, "text-anchor": "middle",
      "font-family": "sans-serif", "font-size": 11, "font-weight": 700, "letter-spacing": 1, fill: "#667062"}, group.genus.toUpperCase());
    if (group.genus.length > 14) {
      heading.setAttribute("textLength", String(group.width - 25));
      heading.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
    cluster.append(heading);
    group.species.forEach((bee, i) => {
      const col = i % group.columns, row = Math.floor(i / group.columns);
      const rowCount = Math.min(group.columns, group.species.length - row * group.columns);
      const cx = 17 + (group.columns - rowCount) * 52.5 + col * 105 + 52.5 + (row % 2 ? 18 : 0);
      const cy = 35 + row * 100 + 32 + (col % 2 ? 5 : 0);
      const sticker = svgElement("g", {transform: `translate(${cx} ${cy})`});
      sticker.append(svgElement("title", {}, bee.name));
      const beeDrawing = svgElement("g", {transform: `rotate(${[-14, 9, -5, 15][i % 4]})`});
      beeDrawing.append(
        svgElement("ellipse", {cx: -16, cy: -15, rx: 17, ry: 13, fill: "#d1e4dc"}),
        svgElement("ellipse", {cx: 16, cy: -15, rx: 17, ry: 13, fill: "#d1e4dc"}),
        svgElement("ellipse", {cx: 0, cy: 7, rx: 19, ry: 24, fill: "#dfb649"}),
        svgElement("ellipse", {cx: 0, cy: 7, rx: 14, ry: 19, fill: "#dfb649", stroke: "#302f25", "stroke-width": 3})
      );
      sticker.append(beeDrawing);
      const label = svgElement("text", {x: 0, y: 48, "text-anchor": "middle", "font-family": "sans-serif",
        "font-style": "italic", "font-size": 10, fill: "#252d24"}, bee.name);
      if (bee.name.length > 18) {
        label.setAttribute("textLength", "100");
        label.setAttribute("lengthAdjust", "spacingAndGlyphs");
      }
      sticker.append(label);
      cluster.append(sticker);
    });
    artboard.append(cluster);
  });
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
$("export").addEventListener("click", () => {
  if (!visibleGroups.length) return;
  window.print();
});
window.addEventListener("resize", drawCollage);
window.addEventListener("beforeprint", () => drawCollage(190 / 277));
window.addEventListener("afterprint", () => requestAnimationFrame(() => drawCollage()));
setFamilies();
render();
restoreResult();
