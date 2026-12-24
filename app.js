"use strict";

const $ = id => document.getElementById(id);
const sample = [
  {id: "sample-1", name: "Bombus terrestris", family: "Apidae", female_body_length_mm: 14.593, body_length_basis: "species"},
  {id: "sample-2", name: "Apis mellifera", family: "Apidae", female_body_length_mm: 10.306, body_length_basis: "species"},
  {id: "sample-3", name: "Osmia bicornis", family: "Megachilidae", female_body_length_mm: 11.646, body_length_basis: "species"},
  {id: "sample-4", name: "Andrena fulva", family: "Andrenidae", female_body_length_mm: 11.654, body_length_basis: "species"},
  {id: "sample-5", name: "Halictus rubicundus", family: "Halictidae", female_body_length_mm: 10.3, body_length_basis: "species"},
  {id: "sample-6", name: "Colletes succinctus", family: "Colletidae", female_body_length_mm: 10.33, body_length_basis: "genus"},
  {id: "sample-7", name: "Melitta haemorrhoidalis", family: "Melittidae", female_body_length_mm: 10.868, body_length_basis: "itd_estimate"},
  {id: "sample-8", name: "Megachile centuncularis", family: "Megachilidae", female_body_length_mm: 10.916, body_length_basis: "itd_estimate"},
  {id: "sample-9", name: "Bombus pascuorum", family: "Apidae", female_body_length_mm: 12.791, body_length_basis: "species"},
  {id: "sample-10", name: "Bombus lapidarius", family: "Apidae", female_body_length_mm: 11.611, body_length_basis: "species"},
  {id: "sample-11", name: "Osmia cornuta", family: "Megachilidae", female_body_length_mm: 12.396, body_length_basis: "itd_estimate"},
];
let bees = sample;
let listView = false;
let importId = 0;
let currentResult = null;
const storageKey = "everybee.collage.v1";
const referenceBodyLengthMm = 12;
const stickerSpecies = new Map([
  "Bombus hortorum", "Bombus hypnorum", "Bombus lapidarius", "Bombus lucorum", "Bombus pascuorum",
  "Bombus pratorum", "Bombus rupestris", "Bombus sylvestris", "Bombus terrestris", "Bombus vestalis",
  "Andrena bicolor", "Andrena chrysosceles", "Andrena cineraria", "Andrena clarkella", "Andrena dorsata",
  "Andrena flavipes", "Andrena florea", "Andrena fulva", "Andrena fulvago", "Andrena gravida",
  "Anthophora furcata", "Anthophora plumipes", "Anthophora quadrimaculata", "Nomada flava",
  "Nomada fucata", "Nomada goodeniana", "Nomada lathburiana", "Nomada marshamella",
  "Nomada signata", "Nomada zonata", "Xylocopa violacea",
  "Andrena haemorrhoa", "Andrena nitida", "Andrena rosae", "Andrena trimmerana", "Andrena vaga",
  "Andrena ventralis", "Andrena wilkella", "Anthidium manicatum", "Apis mellifera",
  "Chelostoma campanularum", "Colletes cunicularius", "Colletes hederae", "Dasypoda hirtipes",
  "Eucera longicornis", "Halictus quadricinctus", "Halictus rubicundus", "Halictus scabiosae",
  "Halictus tumulorum", "Heriades truncorum", "Hoplitis leucomelana", "Hylaeus hyalinatus",
  "Lasioglossum calceatum", "Lasioglossum leucozonium", "Lasioglossum morio",
  "Megachile centuncularis", "Megachile ericetorum", "Megachile willughbiella",
  "Osmia bicornis", "Osmia caerulescens", "Sphecodes albilabris",
  "Epeolus variegatus", "Nomada distinguenda", "Nomada fabriciana", "Nomada ferruginata",
  "Nomada flavopicta", "Andrena nycthemera", "Andrena ovatula", "Andrena mitis",
].map((name, index) => [name.toLowerCase(), index]));
const stickerUrls = [];
const stickerProfiles = [];
let stickerLoaded = false;
let stickerFailed = false;
// Load the fixed set on every visit, so image requests do not reveal imported species.
const stickerReady = (async () => {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 640;
  const context = canvas.getContext("2d", {willReadFrequently: true});
  if (!context) throw new Error("Could not prepare species illustrations.");
  const results = await Promise.all([...stickerSpecies.keys()].map((name, index) => new Promise(resolve => {
    const path = `assets/stickers/${name.replace(" ", "-")}.webp`;
    const image = new Image();
    image.onload = () => {
      try {
        context.clearRect(0, 0, canvas.width, canvas.height);
        const scale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
        const width = image.naturalWidth * scale;
        const height = image.naturalHeight * scale;
        context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const bands = Array.from({length: Math.ceil(canvas.height / 32)}, () => ({
          left: canvas.width, right: 0,
        }));
        for (let y = 0; y < canvas.height; y++) {
          const band = bands[Math.floor(y / 32)];
          for (let x = 0; x < canvas.width; x++) {
            if (!pixels[(y * canvas.width + x) * 4 + 3]) continue;
            band.left = Math.min(band.left, x);
            band.right = Math.max(band.right, x + 1);
          }
        }
        // The 512:640 image is centered within the SVG's 60-by-66 image viewport.
        stickerProfiles[index] = bands.flatMap((band, row) => band.right > band.left ? [{
          left: -26.4 + band.left * 66 / 640 - 1, right: -26.4 + band.right * 66 / 640 + 1,
          top: -33 + row * 32 * 66 / 640 - 1, bottom: -33 + (row + 1) * 32 * 66 / 640 + 1,
        }] : []);
        if (!stickerProfiles[index].length) throw new Error("Species illustration is empty.");
        stickerUrls[index] = canvas.toDataURL("image/webp", 0.9);
        resolve(true);
      } catch (error) {
        console.error("Could not prepare species illustration:", path, error);
        resolve(false);
      }
    };
    image.onerror = () => {
      console.error("Could not load species illustration:", path);
      resolve(false);
    };
    image.src = path;
  })));
  return results.every(Boolean);
})().catch(error => {
  console.error("Could not prepare species illustrations:", error);
  return false;
});
const worker = new Worker("worker.js");
const file = $("file");
const remember = $("remember");
const storageStatus = $("storage-status");
const artboard = $("artboard");
const svgNS = "http://www.w3.org/2000/svg";
let visibleGroups = [];

function stickerIndex(bee) {
  const name = typeof bee.accepted_name === "string" ? bee.accepted_name : bee.name;
  return stickerSpecies.get(name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase());
}

function hasSticker(index) {
  return stickerLoaded && index !== undefined && typeof stickerUrls[index] === "string";
}

function stickerImage(index, attributes = {}) {
  return svgElement("image", {...attributes, class: "sticker-image", href: stickerUrls[index]});
}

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
  const grouped = $("group-genus").checked;
  artboard.setAttribute("aria-label", grouped ? "Bee collage grouped by genus" : "Bee collage");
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
  visibleGroups.forEach(([, group]) => group.sort((a, b) => a.name.localeCompare(b.name)));
  if (!grouped && visibleGroups.length) {
    const ordered = visibleGroups.map(([, group]) => group);
    const mixed = [];
    for (let i = 0; ordered.some(group => i < group.length); i++) {
      ordered.forEach(group => { if (i < group.length) mixed.push(group[i]); });
    }
    visibleGroups = mixed.map(bee => [null, [bee]]);
  }
  const listGroups = grouped ? visibleGroups : [[null, visibleGroups.flatMap(([, group]) => group)]];
  listGroups.forEach(([genus, group]) => {
    const section = element("section", "genus");
    const cluster = element("div", "genus-bees");
    group.forEach((bee, index) => {
      const item = element("article", "bee");
      const illustration = element("span", "bee-art");
      illustration.setAttribute("aria-hidden", "true");
      illustration.dataset.variant = String(index % 4);
      const artwork = stickerIndex(bee);
      if (hasSticker(artwork)) {
        illustration.classList.add("has-sticker");
        const preview = svgElement("svg", {viewBox: "0 0 512 640"});
        preview.append(stickerImage(artwork, {x: 0, y: 0, width: 512, height: 640}));
        illustration.append(preview);
      }
      item.append(illustration, element("span", "bee-name", bee.name));
      cluster.append(item);
    });
    if (genus) section.append(element("h3", "genus-name", genus));
    section.append(cluster);
    list.append(section);
  });
  drawCollage();
  $("empty").hidden = shown.length > 0;
  const waitingForStickers = !stickerLoaded && shown.some(bee => stickerIndex(bee) !== undefined);
  $("export").disabled = shown.length === 0 || waitingForStickers;
  const artworkStatus = $("artwork-status");
  artworkStatus.hidden = !waitingForStickers && !stickerFailed;
  artworkStatus.textContent = stickerFailed ?
    "Some species illustrations could not be loaded; generic bees are shown instead." : "Loading species illustrations…";
}

function svgElement(tag, attributes = {}, text = "") {
  const node = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (text) node.textContent = text;
  return node;
}

function bodyLengthScale(bee) {
  const length = Number(bee.female_body_length_mm);
  return Number.isFinite(length) && length > 0 ? length / referenceBodyLengthMm : 1;
}

function looseBeeBounds(bee, index) {
  const artwork = stickerIndex(bee);
  const profile = hasSticker(artwork) ? stickerProfiles[artwork] : [
    {left: -33, right: 33, top: -28, bottom: -2},
    {left: -27, right: 27, top: -28, bottom: 12},
    {left: -19, right: 19, top: -17, bottom: 31},
  ];
  const angle = [-14, 9, -5, 15][index % 4] * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle), scale = bodyLengthScale(bee);
  const bands = profile.map(bounds => {
    const corners = [bounds.left, bounds.right].flatMap(x => [bounds.top, bounds.bottom].map(y => ({
      x: (x * cos - y * sin) * scale,
      y: (x * sin + y * cos) * scale,
    })));
    return {left: Math.min(...corners.map(p => p.x)), right: Math.max(...corners.map(p => p.x)),
      top: Math.min(...corners.map(p => p.y)), bottom: Math.max(...corners.map(p => p.y))};
  });
  const left = Math.min(...bands.map(band => band.left)), top = Math.min(...bands.map(band => band.top));
  return {left, top, width: Math.max(...bands.map(band => band.right)) - left,
    height: Math.max(...bands.map(band => band.bottom)) - top,
    bands: bands.map(band => ({left: band.left - left, right: band.right - left,
      top: band.top - top, bottom: band.bottom - top}))};
}

function arrangeGroups(groups, width, height, scale, arrangement) {
  const gap = (arrangement === "free" ? 22 : 12) * scale;
  const positions = [];
  if (arrangement === "oval" && groups.length === 1) {
    const group = groups[0];
    const w = group.width * scale, h = group.height * scale;
    if (((w + 2 * gap) / width) ** 2 + ((h + 2 * gap) / height) ** 2 > 1) return null;
    return [{group, x: (width - w) / 2, y: (height - h) / 2, w, h}];
  }
  let y = arrangement === "oval" ? height * 0.025 : gap;
  let next = 0;
  let row = 0;
  while (next < groups.length) {
    const rowHeight = (groups[next].height + (arrangement === "free" ? 24 : 0)) * scale;
    if (y + rowHeight + gap > height) return null;
    let left = gap, right = width - gap;
    if (arrangement === "oval") {
      const top = 2 * y / height - 1;
      const bottom = 2 * (y + rowHeight) / height - 1;
      const edge = Math.max(Math.abs(top), Math.abs(bottom));
      if (edge >= 1) return null;
      const halfWidth = width / 2 * Math.sqrt(1 - edge * edge);
      left = width / 2 - halfWidth + gap;
      right = width / 2 + halfWidth - gap;
    }
    let x = left;
    const start = positions.length;
    while (next < groups.length) {
      const group = groups[next];
      const w = group.width * scale, h = group.height * scale;
      if (x + w > right) break;
      const stagger = arrangement === "free" ? (group.index * 17 % 25) * scale : 0;
      positions.push({group, x, y: y + stagger, w, h});
      x += w + gap;
      next++;
    }
    if (positions.length === start) return null;
    const remainder = right - (x - gap);
    const shift = arrangement === "free" ? remainder * (row % 2 ? 0.65 : 0.25) : remainder / 2;
    for (let i = start; i < positions.length; i++) positions[i].x += shift;
    y += rowHeight + gap;
    row++;
  }
  if (arrangement !== "oval") {
    const bottom = Math.max(...positions.map(p => p.y + p.h));
    const shiftY = (height - bottom - gap) / 2;
    positions.forEach(p => { p.y += shiftY; });
  } else {
    const top = Math.min(...positions.map(p => p.y));
    const bottom = Math.max(...positions.map(p => p.y + p.h));
    const shiftY = (height - bottom - top) / 2;
    const inside = (x, y) => ((x - width / 2) / (width / 2)) ** 2 + ((y - height / 2) / (height / 2)) ** 2 <= 1;
    if (positions.every(p => [p.x, p.x + p.w].every(x =>
      [p.y + shiftY, p.y + p.h + shiftY].every(y => inside(x, y))))) {
      positions.forEach(p => { p.y += shiftY; });
    }
  }
  return positions;
}

function arrangeBees(groups, width, height, arrangement) {
  const positions = [];
  const cells = new Map();
  const cellSize = 128;
  const gap = 2;
  const aspect = Math.sqrt(width / height);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  function cellKeys(box) {
    const keys = [];
    for (let x = Math.floor(box.left / cellSize); x <= Math.floor(box.right / cellSize); x++) {
      for (let y = Math.floor(box.top / cellSize); y <= Math.floor(box.bottom / cellSize); y++) {
        keys.push(`${x},${y}`);
      }
    }
    return keys;
  }

  groups.forEach(group => {
    const halfWidth = group.width / 2 + gap / 2;
    const halfHeight = group.height / 2 + gap / 2;
    const spacing = 12;
    for (let step = 0; ; step++) {
      const radius = spacing * Math.sqrt(step);
      const angle = step * goldenAngle + group.index * goldenAngle;
      const x = radius * Math.cos(angle) * aspect;
      const y = radius * Math.sin(angle) / aspect;
      const box = {left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight};
      const keys = cellKeys(box);
      const bands = group.bounds ? group.bounds.bands : [{left: 0, right: group.width, top: 0, bottom: group.height}];
      const overlaps = keys.some(key => (cells.get(key) || []).some(other => {
        if (box.left >= other.right || box.right <= other.left ||
          box.top >= other.bottom || box.bottom <= other.top) return false;
        return bands.some(band => other.bands.some(otherBand =>
          box.left + band.left < otherBand.right &&
          box.left + band.right + gap > otherBand.left &&
          box.top + band.top < otherBand.bottom &&
          box.top + band.bottom + gap > otherBand.top));
      }));
      if (overlaps) continue;
      positions.push({group, x, y});
      box.bands = bands.map(band => ({left: box.left + band.left, right: box.left + band.right + gap,
        top: box.top + band.top, bottom: box.top + band.bottom + gap}));
      keys.forEach(key => {
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(box);
      });
      break;
    }
  });

  const left = Math.min(...positions.map(p => p.x - p.group.width / 2));
  const right = Math.max(...positions.map(p => p.x + p.group.width / 2));
  const top = Math.min(...positions.map(p => p.y - p.group.height / 2));
  const bottom = Math.max(...positions.map(p => p.y + p.group.height / 2));
  const centerX = (left + right) / 2, centerY = (top + bottom) / 2;
  let scale = Math.min(4, width * 0.96 / (right - left), height * 0.96 / (bottom - top));
  if (arrangement === "oval") {
    const extent = Math.max(...positions.map(p => Math.hypot(
      (Math.abs(p.x - centerX) + p.group.width / 2) / (width / 2),
      (Math.abs(p.y - centerY) + p.group.height / 2) / (height / 2))));
    scale = Math.min(scale, 0.96 / extent);
  }
  return {scale, positions: positions.map(p => ({
    group: p.group,
    x: width / 2 + (p.x - centerX - p.group.width / 2) * scale,
    y: height / 2 + (p.y - centerY - p.group.height / 2) * scale,
  }))};
}

function drawCollage(aspectRatio) {
  const width = 1000;
  const rect = artboard.getBoundingClientRect();
  const height = width * (typeof aspectRatio === "number" ? aspectRatio : rect.width && rect.height ? rect.height / rect.width : 0.65);
  artboard.setAttribute("viewBox", `0 0 ${width} ${height}`);
  artboard.replaceChildren();
  if (!visibleGroups.length) return;

  const grouped = $("group-genus").checked;
  const showNames = $("show-names").checked;
  const arrangement = $("arrangement").value;
  const looseBees = !grouped && !showNames && arrangement !== "fit";
  const groups = visibleGroups.map(([genus, species], index) => {
    const columns = Math.ceil(Math.sqrt(species.length * 1.4));
    const rows = Math.ceil(species.length / columns);
    const largestBee = Math.max(...species.map(bodyLengthScale));
    const bounds = looseBees ? looseBeeBounds(species[0], index) : null;
    const cellWidth = bounds ? bounds.width : Math.max(105, 70 * largestBee);
    const stickerLabelHeight = showNames && species.some(bee => hasSticker(stickerIndex(bee))) ?
      80 * largestBee + 30 : 0;
    const cellHeight = bounds ? bounds.height : Math.max(100, 62 * largestBee + 8, stickerLabelHeight);
    return {genus, species, index, columns, cellWidth, cellHeight, bounds,
      width: grouped ? columns * cellWidth + 54 : cellWidth,
      height: grouped ? rows * cellHeight + 50 : cellHeight};
  }).sort((a, b) => b.height - a.height || b.width - a.width);
  let positions, scale;
  if (looseBees) {
    ({positions, scale} = arrangeBees(groups, width, height, arrangement));
  } else {
    const pack = value => arrangeGroups(groups, width, height, value, arrangement);
    let low = 0, high = 4;
    for (let i = 0; i < 32; i++) {
      const middle = (low + high) / 2;
      if (pack(middle)) low = middle;
      else high = middle;
    }
    scale = low;
    positions = pack(scale);
  }
  if (!positions) return;
  const colours = ["#f0eddf", "#e8eee1", "#f4e9d8", "#e8e9f0", "#f3e5e2"];
  positions.forEach(({group, x, y}) => {
    const cluster = svgElement("g", {transform: `translate(${x} ${y}) scale(${scale})`});
    if (grouped) {
      const w = group.width, h = group.height;
      const bend = group.index % 2 ? 0.16 : 0.22;
      const balloon = `M ${w * bend} ${h * 0.04}
        C ${w * 0.4} 0, ${w * 0.8} 0, ${w * 0.92} ${h * 0.12}
        C ${w} ${h * 0.23}, ${w} ${h * 0.73}, ${w * 0.92} ${h * 0.88}
        C ${w * 0.8} ${h}, ${w * 0.3} ${h}, ${w * 0.1} ${h * 0.92}
        C 0 ${h * 0.84}, 0 ${h * 0.25}, ${w * 0.08} ${h * 0.13}
        Q ${w * 0.12} ${h * 0.06}, ${w * bend} ${h * 0.04} Z`;
      cluster.append(svgElement("path", {d: balloon, fill: colours[group.index % colours.length]}));
      const heading = svgElement("text", {x: group.width / 2, y: 20, "text-anchor": "middle",
        "font-family": "sans-serif", "font-size": 11, "font-weight": 700, "letter-spacing": 1, fill: "#667062"}, group.genus.toUpperCase());
      if (group.genus.length > 14) {
        heading.setAttribute("textLength", String(group.width - 25));
        heading.setAttribute("lengthAdjust", "spacingAndGlyphs");
      }
      cluster.append(heading);
    }
    group.species.forEach((bee, i) => {
      const col = i % group.columns, row = Math.floor(i / group.columns);
      const rowCount = Math.min(group.columns, group.species.length - row * group.columns);
      const cx = grouped ? 17 + (group.columns - rowCount) * group.cellWidth / 2 +
        col * group.cellWidth + group.cellWidth / 2 + (row % 2 ? 18 : 0) + (i % 3 - 1) * 3 :
        looseBees ? -group.bounds.left : group.cellWidth / 2;
      const cy = grouped ? 35 + row * group.cellHeight + Math.max(32, group.cellHeight / 2) +
        (col % 2 ? 5 : 0) + (i % 4 - 1.5) * 2 :
        looseBees ? -group.bounds.top : group.cellHeight > 100 ? group.cellHeight / 2 : 46;
      const sticker = svgElement("g", {transform: `translate(${cx} ${cy})`});
      const bodyLength = Number(bee.female_body_length_mm);
      const sizeMm = Number.isFinite(bodyLength) && bodyLength > 0 ? bodyLength : referenceBodyLengthMm;
      const basis = {species: "species mean", itd_estimate: "ITD-based estimate",
        itd_extrapolation: "ITD-based extrapolation", genus: "genus mean",
        family: "family mean", all_bees: "bee-wide mean"}[bee.body_length_basis];
      const sizeDescription = basis || "reference size";
      sticker.append(svgElement("title", {},
        `${bee.name} · female body length ${sizeMm.toFixed(1)} mm (${sizeDescription})`));
      const beeDrawing = svgElement("g", {class: "bee-drawing",
        "data-body-length-mm": sizeMm,
        transform: `rotate(${[-14, 9, -5, 15][(grouped ? i : group.index) % 4]}) scale(${bodyLengthScale(bee)})`});
      const artwork = stickerIndex(bee);
      if (hasSticker(artwork)) {
        beeDrawing.append(stickerImage(artwork, {x: -30, y: -33, width: 60, height: 66}));
      } else {
        beeDrawing.append(
          svgElement("ellipse", {cx: -16, cy: -15, rx: 17, ry: 13, fill: "#d1e4dc"}),
          svgElement("ellipse", {cx: 16, cy: -15, rx: 17, ry: 13, fill: "#d1e4dc"}),
          svgElement("path", {d: "M-14,-4 L-24,1 M-15,5 L-26,11 M14,-4 L24,1 M15,5 L26,11 M-5,-16 Q-9,-27 -14,-27 M5,-16 Q9,-27 14,-27",
            fill: "none", stroke: "#302f25", "stroke-width": 2, "stroke-linecap": "round"}),
          svgElement("ellipse", {cx: 0, cy: 7, rx: 19, ry: 24, fill: "#dfb649"}),
          svgElement("ellipse", {cx: 0, cy: 7, rx: 14, ry: 19, fill: "#dfb649", stroke: "#302f25", "stroke-width": 3}),
          svgElement("path", {d: "M-13,1 Q0,6 13,1 M-13,13 Q0,18 13,13",
            fill: "none", stroke: "#302f25", "stroke-width": 4})
        );
      }
      sticker.append(beeDrawing);
      if (showNames) {
        const labelY = hasSticker(artwork) ? Math.max(48, 40 * bodyLengthScale(bee) + 12) : 48;
        const label = svgElement("text", {class: "species-label", x: 0, y: labelY, "text-anchor": "middle",
          "font-family": "sans-serif", "font-style": "italic", "font-size": 10, fill: "#252d24"}, bee.name);
        if (bee.name.length > 18) {
          label.setAttribute("textLength", "100");
          label.setAttribute("lengthAdjust", "spacingAndGlyphs");
        }
        sticker.append(label);
      }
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
$("group-genus").addEventListener("change", render);
$("show-names").addEventListener("change", () => drawCollage());
$("arrangement").addEventListener("change", () => drawCollage());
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
stickerReady.then(loaded => {
  stickerLoaded = true;
  stickerFailed = !loaded;
  render();
});
