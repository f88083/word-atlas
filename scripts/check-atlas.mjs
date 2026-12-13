#!/usr/bin/env node
/** Validate each published dataset, its chunks, and its media references. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "public/atlas");
const read = (file) => JSON.parse(fs.readFileSync(path.join(pub, file), "utf8"));
const expectedIds = ["word-atlas-open", "toeic", "daily-phrases", "english-in-context"];
const { datasets } = read("catalog.json");
const errors = [];
const fail = (message) => {
  if (errors.length < 50) errors.push(message);
};
const report = [];
const mediaBits = { img: 1, thumb: 0, uk: 2, us: 4, ex: 8, ex2: 16 };

if (JSON.stringify(datasets.map(({ id }) => id)) !== JSON.stringify(expectedIds))
  fail("catalog must list these datasets in order: " + expectedIds.join(", "));

for (const { id, index: file } of datasets) {
  const legacy = id === expectedIds[0];
  const prefix = legacy ? "" : id + "/";
  if (!expectedIds.includes(id) || file !== prefix + "index.json") {
    fail("invalid catalog index: " + id);
    continue;
  }
  const index = read(file);
  if (id !== index.id || !Number.isSafeInteger(index.version) || index.version < 1 ||
      index.entriesPath !== prefix + "versions/" + index.version + "/entries" ||
      !Number.isSafeInteger(index.chunk) || index.chunk < 1 || !/^[a-f0-9]{64}$/.test(index.digest)) {
    fail("invalid dataset index metadata: " + id);
    continue;
  }

  const ids = new Set();
  let illustrated = 0;
  index.words.forEach(([wordId, word, zh, , level, topic, flags]) => {
    if (!/^[a-z0-9-]{1,64}$/.test(wordId) || ids.has(wordId)) fail(id + ": invalid or duplicate word ID " + wordId);
    ids.add(wordId);
    if (!word || !zh) fail(id + ": empty word or meaning " + wordId);
    if (!Number.isInteger(level) || level < -1 || level >= index.cefr.length) fail(id + ": bad level " + wordId);
    if (!Number.isInteger(topic) || topic < 0 || topic >= index.topics.length) fail(id + ": bad topic " + wordId);
    if (!Number.isInteger(flags) || flags < 0 || flags > 31) fail(id + ": invalid media flags " + wordId);
    if (flags & 1) illustrated++;
    const assets = index.assets?.[wordId] ?? (legacy ? {
      ...(flags & 1 ? { img: "img/" + wordId + ".webp", thumb: "thumb/" + wordId + ".webp" } : {}),
      ...Object.fromEntries(["uk", "us", "ex", "ex2"].filter((key) => flags & mediaBits[key])
        .map((key) => [key, "audio/" + key + "/" + wordId + ".mp3"])),
    } : {});
    let found = 0;
    for (const [kind, asset] of Object.entries(assets)) {
      const allowed = kind === "img" || kind === "thumb"
        ? new RegExp("^" + kind + "/[a-z0-9-]+\\.webp$")
        : new RegExp("^audio/" + kind + "/[a-z0-9-]+\\.mp3$");
      if (!Object.hasOwn(mediaBits, kind) || !allowed.test(asset) || !fs.existsSync(path.join(pub, asset)))
        fail(id + ": invalid media reference " + asset);
      else found |= mediaBits[kind];
    }
    if (found !== flags) fail(id + ": asset references differ from media flags for " + wordId);
  });

  let entries = 0;
  let examples = 0;
  const warnings = { headwordNotInExample: 0, missingIpa: 0, oneExample: 0 };
  for (let n = 0; n * index.chunk < index.count; n++) {
    const chunk = read(index.entriesPath + "/" + n + ".json");
    chunk.forEach((entry, offset) => {
      const row = index.words[n * index.chunk + offset];
      if (!row || row[0] !== entry.id || row[1] !== entry.w || row[6] !== entry.m) {
        fail(id + ": chunk " + n + " and index differ at " + entry.id);
        return;
      }
      entries++;
      if (!entry.senses?.length || entry.senses.some((sense) => !sense.zh)) fail(id + ": no senses " + entry.id);
      if (!entry.ex?.length || entry.ex.some((example) => !example.en || !example.zh)) fail(id + ": bad examples " + entry.id);
      examples += entry.ex.length;
      if (entry.ex.length < 2) warnings.oneExample++;
      if (!entry.uk && !entry.us) warnings.missingIpa++;
      const stem = entry.w.toLowerCase().split(" ")[0].replace(/(e|y)$/, "").slice(0, 5);
      if (entry.ex[0] && !entry.ex[0].en.toLowerCase().includes(stem)) warnings.headwordNotInExample++;
      for (const key of ["col", "fam", "syn", "ant"]) if (!Array.isArray(entry[key])) fail(id + ": " + key + " not array " + entry.id);
    });
  }
  if (index.count !== index.words.length || entries !== index.count || examples !== index.examples || illustrated !== index.illustrated)
    fail(id + ": index and dataset totals differ");
  report.push({ id, version: index.version, words: entries, examples, illustrated, warnings });
}

console.log(JSON.stringify({ datasets: report, errors: errors.length }, null, 2));
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
}
