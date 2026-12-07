/* The observation file stays in this worker; no imported names are requested over the network. */
importScripts("https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js");

let ready;
async function initialise() {
  const [python, source, catalogue] = await Promise.all([
    loadPyodide({indexURL: "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/"}),
    fetch("importer.py").then(response => {
      if (!response.ok) throw new Error("Could not load the Python importer.");
      return response.text();
    }),
    fetch("data/bee-catalogue.json").then(response => {
      if (!response.ok) throw new Error("Could not load the bee catalogue.");
      return response.text();
    }),
  ]);
  python.runPython(source);
  python.globals.set("catalogue_json", catalogue);
  return {python, retrieved: JSON.parse(catalogue).retrieved};
}

ready = initialise();
ready.then(({retrieved}) => postMessage({type: "ready", retrieved})).catch(error => postMessage({type: "error", message: error.message}));

self.onmessage = async event => {
  if (event.data.type !== "import") return;
  try {
    const {python} = await ready;
    python.globals.set("csv_text", event.data.text);
    try {
      const result = python.runPython("parse_json(csv_text, catalogue_json)");
      postMessage({type: "result", id: event.data.id, result: JSON.parse(result)});
    } finally {
      python.globals.delete("csv_text");
    }
  } catch (error) {
    postMessage({type: "error", id: event.data.id, message: error.message});
  }
};
