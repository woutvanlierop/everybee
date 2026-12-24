# Everybee

An experimental, static bee life-list collage inspired by [Everybird](https://github.com/yusuftaleb/everybird).
Sixty-nine bee species use AI-generated draft stickers; other species use generic
illustrations. The drafts have not been reviewed by a specialist and must not
be used as identification guides. Their [reference sources and limitations](assets/stickers/references.md)
are documented alongside the artwork.

## Sticker production workflow

The VS Code Copilot custom agents research, generate and review sticker
drafts. In a new Copilot-harness chat, select **Bee Sticker Coordinator**.
Research, coordination and review use Copilot; image generation uses the
separately billed OpenAI API. The coordinator first prepares a pilot for your
review. No image request should be sent until you explicitly approve it.

The pilot script uses Node.js 20+, `gpt-image-2.5-sunburst`, high quality,
1024x1024 transparent WebP and one existing sticker as a style reference. This
is the latest detailed model with documented Batch API support as of 24
December 2026; GPT Image 2.6 does not currently list Batch support.
Batch jobs can take up to 24 hours. Check
[model availability](https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst),
[Batch support](https://developers.openai.com/api/docs/guides/batch#model-availability)
and [pricing](https://developers.openai.com/api/docs/pricing#image-generation)
before running. Configure an `OPENAI_API_KEY` process environment variable
securely outside the chat. Never put the key in source, a manifest or command
arguments. The script does not read credential files.

The coordinator creates a private JSON manifest, with image paths relative to
the manifest file (or absolute paths). Each reference photo must be
species-matched and cleared for sending to OpenAI; the project sticker is
sent as a style reference. For a revision, use the previous draft as the style
reference and include the review findings. The prompt contains sourced visible traits and
intended sex, not personal observation data. Example shape:

```json
{
  "requests": [{
    "id": "example-bee",
    "species": "Example species",
    "prompt": "Female; replace with verified, sourced field traits.",
    "style_image": "path-to-existing-sticker.webp",
    "reference_image": "path-to-licensed-photo.jpg"
  }]
}
```

Inspect the manifest, images and sources, then run
`node scripts\bee_sticker_openai.cjs <manifest>` for a local dry run. After
explicit approval, add `--submit <new-private-output-directory>` to upload
and submit the Batch job. The output directory must not already exist. Check
status and collect results later with
`node scripts\bee_sticker_openai.cjs --collect <output-directory>`.
The script saves original WebPs, downloaded result files and a ledger there.
Before review, use FFmpeg and ffprobe to create light and dark composites and
an alpha report in a new private directory:

```text
node scripts\bee_sticker_review.cjs <output-directory> <new-preview-directory>
```

Inspect both composites against the cited source photos and traits. RGB colors
under transparent pixels can appear as scenery in some viewers but are not
visible on the actual composite. Alpha counts and transparent corners alone do
not prove a clean silhouette. Review candidates before integration; AI review
is not specialist validation, and no prompt can guarantee a revision-free result.

Each batch accepts at most **ten** requests, including revisions. There is
**no hard spending cap**: all submitted requests can incur charges before
usage is available, other API usage is not tracked, and failures can have
unknown charges. Check OpenAI billing and reconcile the ledger before
submitting another batch; never automatically retry failures or timeouts.
Across batches, allow at most two revisions per successful draft, each with
fresh approval. Copilot's 1,000-credit target is also instructional, not an
enforced cap. Check your account's spending controls; a stated balance is not
verified by the script.

## Collage

Use **Group by genus** to toggle genus clusters and their coloured backgrounds.
Use **Show species names** to show or hide labels on the collage and PDF; names
remain visible in list view and on hover.
Search and family filtering apply to both the collage and list views.
Choose **Free** for a looser arrangement, **Fit** for compact rows, or **Oval**
to place the bees inside an oval. With genus grouping and species names both
off, Free and Oval pack individual bees into an irregular sticker collage.
The same arrangement and filters are
used for PDF export. The collage scales to fit within the screen, including for large lists; use list
view when labels become too small. Export PDF opens the browser's print dialog:
choose **Save as PDF**. It prints the currently filtered collage on one A4
landscape page, even if list view is selected.

## Use

Open the published GitHub Pages site, wait for Python to load, and choose an
observation.org **Observed species** CSV. The file is parsed in your browser
using Python and Pyodide; the CSV is not uploaded or saved. By default,
reloading returns to the synthetic sample. Select **Remember this collage on
this device** before or after importing to save the processed species,
first-observed dates, row count and review items in browser local storage.
The collage then returns on later visits in the same browser and device.
Uncheck the option to remove the saved copy while keeping the current view, or
select **Forget my data** to remove the saved copy and clear the current view.
Other open tabs may still display their in-memory copies until reloaded.
Anyone with access to this browser may be able to see saved data; private
browsing, browser settings or clearing site data can remove or block it.
Saved data reflects the taxonomy at import time; re-import to update it.
The site downloads Pyodide from jsDelivr and
the catalogue and application files from the site host; those hosts receive
normal web requests. All sticker files are requested on every visit,
regardless of the imported list, so their requests do not reveal which species
were imported.
The page also loads fonts from Google Fonts. An internet
connection is needed to load the application.

The importer matches scientific names to a local GBIF snapshot of seven bee
families. Exact accepted names and unambiguous synonyms are shown as named in
the export. Different names for the same accepted species are shown separately,
but share the accepted species' size, family and available sticker. Saved
collages created before stickers were introduced need to be re-imported for
synonyms to receive their accepted species' artwork. Repeated occurrences of the
same name count once. Accepted names take priority over identical synonym
names, so a historical synonym may be interpreted as the accepted species
instead. Unmatched names, names with multiple accepted matches, subspecies,
aggregates and explicitly uncertain records are listed for review, not guessed.
The species export does not necessarily
include observation-level certainty, so a species without such a field is not
claimed to have been individually verified. Only the earliest valid
first-observed date is retained for each species.

The catalogue also stores mean female body length in millimetres. Species
means are calculated from female specimens in Kendall et al.'s global
pollinator-size dataset. Where body length is unavailable but female ITD is
known, an ITD-based estimate is used; otherwise the catalogue uses the mean for
the genus, then the family, then the overall mean of measured bee taxa. The
fallback means do not include ITD-based estimates. Each catalogue row records
the level used in `body_length_basis`. The checked-in
`data/female-bee-lengths.csv` contains female body-length means and counts for
160 source taxa; the source dataset covers fewer genera than the taxonomy
catalogue, so family and bee-wide fallbacks are labelled rather than presented
as species measurements. The original dataset is
available from the [University of New England repository](https://hdl.handle.net/1959.11/62414)
and is licensed [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
Citation: Kendall et al. (2019), [Pollinator size and its consequences:
Robust estimates of body size in pollinating insects](https://doi.org/10.1002/ece3.4835).
The bee drawings scale proportionally to the catalogue body-length values;
12 mm is the illustration's reference size. Sticker silhouettes are stylised,
so apparent image dimensions are not exact measurements.

The same CSV also contains female intertegular distance (ITD) means in
millimetres, their separate specimen counts and source identifiers. It contains
326 taxa with ITD measurements, including taxa without measured body length.
ITD values are measured source-taxon means and are included in catalogue and
imported species only when available. Kendall et al.'s female
specimens provide the primary ITD source; for additional *Xylocopa* species,
female specimens come from Ostwald et al. (2025), [Estimating body size in the
large carpenter bees](https://doi.org/10.17161/jom.vi125.23025), [dataset](https://doi.org/10.5281/zenodo.11106427),
CC0 1.0. When both sources contain a species, Kendall is used; named
subspecies in the carpenter-bee dataset are pooled under their species.
Specimen means are rounded to 0.001 mm, and direct catalogue matches require an
exact species name. Other potentially useful ITD datasets did not reliably
identify specimen sex and were not treated as female measurements. No
additional suitable female body-length dataset was found in this search.

For the 160 source taxa with both measurements, an unweighted least-squares
fit of body length against the natural logarithm of ITD gives
`length = 3.581802 + 7.281443 × ln(ITD)` (mm; in-sample R² 0.877, RMSE
1.24 mm). The CSV stores the 166 predictions separately in
`estimated_body_length_mm`, leaving measured body length and sample counts
unchanged. Catalogue matches use `itd_estimate` or `itd_extrapolation` as their
basis, and the collage scales using these estimated lengths. The training ITD
range is 0.906–8.020 mm; six predictions fall outside it and are extrapolations.
These are approximate population-level predictions, not direct measurements;
the reported fit statistics are in-sample, not independent validation.

## Development

Python 3.9 or later is required for the catalogue builder and tests. No Python
packages are required.

```text
python -m unittest discover -s tests -v
python scripts/build_catalogue.py --refresh-estimates
python scripts/build_catalogue.py
```

Refresh the derived CSV estimates after editing measurements, then rebuild the
catalogue; the builder rejects missing or stale estimates.

For the browser collage checks, run `python -m http.server` from the repository
root, then open `http://localhost:8000/tests/collage.html`. The page uses
synthetic species and reports PASS or the failed check.

The catalogue builder downloads public GBIF Backbone Taxonomy data for Apidae,
Andrenidae, Colletidae, Halictidae, Megachilidae, Melittidae and Stenotritidae.
It fetches accepted species and species-ranked synonyms except pro-parte
synonyms, drops synonym names that match an accepted species name, records the source and
retrieval time, and replaces the snapshot only after a complete successful
download. It enriches each species with the checked-in female-size snapshot.
Taxonomic classifications can change; review snapshot changes before
publishing. It never reads users' CSV files. Source: GBIF Secretariat (2023),
[GBIF Backbone Taxonomy](https://doi.org/10.15468/39omei), CC BY 4.0; the
snapshot records its access date.

GitHub Pages serves the repository as static files, including its project
subpath. Configure Pages to publish the repository root or use a static
deployment workflow; do not enable or publish it without approval. Ordinary
`file://` access does not work because the browser fetches application files.
The host must serve `.py` and `.json` files and allow Web Workers and WebAssembly.

No observations or private exports belong in the repository. Test fixtures are
synthetic.


## website
https://woutvanlierop.github.io/everybee
