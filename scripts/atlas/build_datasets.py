"""Build the public datasets using only version-controlled text and public assets."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from functools import cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public" / "atlas"
DATA = ROOT / "data"
LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"]
BITS = {"img": 1, "thumb": 0, "uk": 2, "us": 4, "ex": 8, "ex2": 16}
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


DEFINITION = read(DATA / "public-datasets.json")
IELTS = DEFINITION["defaultId"]


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def need(condition, message):
    if not condition:
        raise ValueError(message)


def text(value):
    return isinstance(value, str) and bool(value.strip())


def ielts_media(word_id):
    files = {
        "img": f"img/{word_id}.webp",
        "thumb": f"thumb/{word_id}.webp",
        **{key: f"audio/{key}/{word_id}.mp3" for key in ("uk", "us", "ex", "ex2")},
    }
    return {key: value for key, value in files.items() if (PUBLIC / value).is_file()}


@cache
def original_ielts_words():
    # The frozen, pre-versioned chunks describe the text of the stock recordings.
    return {
        entry["id"]: entry
        for chunk in (PUBLIC / "entries").glob("*.json")
        for entry in read(chunk)
    }


def validate_media(dataset_id, entry, media, ielts_words):
    word_id = entry["id"]
    need(isinstance(media, dict) and media.keys() <= BITS.keys(), f"{word_id}: invalid media keys")
    for key, value in media.items():
        prefix = key if key in ("img", "thumb") else f"audio/{key}"
        ext = "webp" if key in ("img", "thumb") else "mp3"
        match = re.fullmatch(rf"{prefix}/([a-z0-9][a-z0-9-]{{0,79}})\.{ext}", value) if isinstance(value, str) else None
        need(match and (PUBLIC / value).is_file(), f"{word_id}: invalid or missing {key} asset: {value}")
        if dataset_id != IELTS and key in ("uk", "us", "ex", "ex2"):
            source = original_ielts_words().get(match[1]) or ielts_words.get(match[1])
            if source:
                if key in ("uk", "us"):
                    need(source["w"].casefold() == entry["w"].casefold(), f"{word_id}: word recording mismatch")
                else:
                    i = int(key == "ex2")
                    need(len(source["ex"]) > i and len(entry["ex"]) > i and source["ex"][i]["en"] == entry["ex"][i]["en"],
                         f"{word_id}: example recording mismatch")
    need("thumb" not in media or "img" in media, f"{word_id}: thumbnail without image")
    for key, i in (("ex", 0), ("ex2", 1)):
        need(key not in media or len(entry["ex"]) > i, f"{word_id}: audio without example")


def prepare(dataset_id, name, rows, topics, ielts_words):
    need(len({key for key, _ in topics}) == len(topics) and all(text(label) and SLUG.fullmatch(key) for key, label in topics),
         f"{dataset_id}: invalid topics")
    topic_ids = [key for key, _ in topics]
    has_unclassified = any(not row.get("topic") for row in rows)
    if has_unclassified:
        need("unclassified" not in topic_ids, f"{dataset_id}: reserved topic ID")
        topic_ids.append("unclassified")
        topics = [*topics, ["unclassified", "未分類"]]
    words, entries, assets, seen = [], [], {}, set()
    for row in rows:
        word_id = row.get("id", "")
        need(isinstance(word_id, str) and len(word_id) <= 64 and SLUG.fullmatch(word_id) and word_id not in seen,
             f"{dataset_id}: invalid or duplicate word ID: {word_id}")
        seen.add(word_id)
        need(text(row.get("w")), f"{word_id}: missing headword")
        senses, examples = row.get("senses"), row.get("ex")
        need(isinstance(senses, list) and senses and all(isinstance(s, dict) and text(s.get("zh")) and text(s.get("en")) for s in senses),
             f"{word_id}: invalid senses")
        need(isinstance(examples, list) and examples and all(isinstance(e, dict) and text(e.get("en")) and text(e.get("zh")) for e in examples),
             f"{word_id}: invalid examples")
        entry = {"uk": "", "us": "", "col": [], "fam": [], "syn": [], "ant": [], "tip": "", **row}
        level, topic = row.get("cefr") or "", row.get("topic") or "unclassified"
        need((not level or level in LEVELS) and topic in topic_ids, f"{word_id}: invalid level or topic")
        default_media = ielts_media(word_id) if dataset_id == IELTS else {}
        media = entry.pop("media", default_media)
        validate_media(dataset_id, entry, media, ielts_words)
        flags = sum(BITS[key] for key in media)
        if media != default_media or (dataset_id != IELTS and media):
            assets[word_id] = media
        if dataset_id == IELTS:
            entry = {**{key: value for key, value in row.items() if key != "media"}, "m": flags}
        else:
            entry.update(cefr=level, topic=topic, m=flags)
        meaning = senses[0]
        words.append([word_id, row["w"], f'{meaning.get("pos", "")} {meaning["zh"]}'.strip(),
                      entry["uk"] or entry["us"], LEVELS.index(level) if level else -1, topic_ids.index(topic), flags])
        entries.append(entry)
    index = {
        "id": dataset_id, "name": name, "license": "CC BY 4.0", "count": len(words),
        "examples": sum(len(e["ex"]) for e in entries), "illustrated": sum(bool(r[6] & BITS["img"]) for r in words),
        "voiced": sum(bool(r[6] & BITS["uk"]) for r in words), "chunk": 100, "topics": topics,
        "cefr": LEVELS, "words": words,
    }
    if assets:
        index["assets"] = assets
    return index, entries


def dataset_files(index_path, source, entries, previous):
    size = source["chunk"]
    chunks = [encode(entries[i:i + size]) for i in range(0, len(entries), size)]
    digest = hashlib.sha256(encode(source) + b"\n" + b"\n".join(chunks)).hexdigest()
    version = previous.get("version", 1)
    need(type(version) is int and version > 0, f"{index_path}: invalid version")
    if previous.get("digest") not in (None, digest):
        version += 1
    relative = index_path.parent.relative_to(PUBLIC) / "versions" / str(version) / "entries"
    index = {**source, "version": version, "digest": digest, "entriesPath": relative.as_posix()}
    return [*((PUBLIC / relative / f"{i}.json", data) for i, data in enumerate(chunks)), (index_path, encode(index))]


def build(check=False):
    ielts = read(DATA / "word-atlas.json")
    ielts_words = {row["id"]: row for row in ielts}
    catalog = DEFINITION["datasets"]
    outputs = []
    for dataset in catalog:
        dataset_id, name = dataset["id"], dataset["name"]
        path = PUBLIC / dataset["index"]
        previous = read(path) if path.exists() else {}
        if dataset_id == IELTS:
            rows, topics = ielts, previous["topics"]
            # Preserve the legacy index title, which differs from the picker label.
            name = previous["name"]
        else:
            source = read(DATA / "datasets" / f"{dataset_id}.json")
            need(source["id"] == dataset_id, f"{dataset_id}: invalid dataset ID")
            rows, topics = source["words"], source["topics"]
        index, entries = prepare(dataset_id, name, rows, topics, ielts_words)
        outputs.extend(dataset_files(path, index, entries, previous))
    outputs.append((PUBLIC / "catalog.json", encode({"datasets": catalog})))
    for path, data in outputs:
        if "versions" in path.parts and path.exists():
            need(path.read_bytes() == data, f"Existing immutable chunk differs: {path.relative_to(ROOT)}")
    for path, data in outputs:
        if path.exists() and path.read_bytes() == data:
            continue
        need(not check, f"Generated data out of date: {path.relative_to(ROOT)}")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    print(f"{len(catalog)} datasets, {len(outputs)} generated files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    try:
        build(parser.parse_args().check)
    except (OSError, ValueError) as error:
        raise SystemExit(str(error)) from error
