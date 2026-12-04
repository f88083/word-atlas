"""Compile forge output into the public Word Atlas dataset.

Writes:
  public/atlas/index.json            compact list for search, grid and scheduling
  public/atlas/versions/             versioned chunks in learning order
  public/atlas/img|thumb/<slug>.webp illustrations (512 / 256 px)
  public/atlas/audio/<uk|us|ex>/<slug>.mp3
  data/word-atlas.json|.csv          developer downloads (CC BY 4.0)
Usage: python3 scripts/atlas/build_atlas.py [--no-media]
"""
import argparse
import concurrent.futures as cf
import csv
import hashlib
import json
import re
import subprocess

from build_datasets import build, ielts_media, read

from common import FORGE, ROOT

TOPICS = [
    ("education", "教育"), ("work", "职场"), ("technology", "科技"), ("science", "科学"),
    ("environment", "环境"), ("health", "健康"), ("society", "社会"), ("government", "政法"),
    ("economy", "经济"), ("media", "媒体"), ("arts", "艺术"), ("travel", "旅行"),
    ("city", "城市"), ("nature", "自然"), ("daily", "生活"), ("emotion", "情感"),
    ("thinking", "思维"), ("sport", "运动"), ("history", "历史"),
]
TOPIC_INDEX = {k: i for i, (k, _) in enumerate(TOPICS)}
CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"]
PUB = ROOT / "public" / "atlas"
DATA = ROOT / "data"


def slugify(word):
    s = word.strip().lower().replace("’", "'")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "x"


def clean_entry(e):
    senses = [
        {"pos": (s.get("pos") or "").strip(), "zh": (s.get("zh") or "").strip(), "en": (s.get("en") or "").strip()}
        for s in (e.get("senses") or [])
        if s.get("zh")
    ][:3]
    ex = [
        {"en": (x.get("en") or "").strip(), "zh": (x.get("zh") or "").strip()}
        for x in (e.get("ex") or [])
        if x.get("en")
    ][:2]
    split = lambda xs: [x.strip() for x in (xs or []) if isinstance(x, str) and x.strip()]
    return {
        "w": (e.get("w") or e["src"]).strip(),
        "uk": (e.get("uk") or "").strip(),
        "us": (e.get("us") or "").strip(),
        "senses": senses,
        "ex": ex,
        "col": split(e.get("col"))[:4],
        "fam": split(e.get("fam"))[:4],
        "syn": split(e.get("syn"))[:3],
        "ant": split(e.get("ant"))[:2],
        "tip": (e.get("tip") or "").strip(),
        "cefr": e.get("cefr") if e.get("cefr") in CEFR else "B2",
        "topic": e.get("topic") if e.get("topic") in TOPIC_INDEX else "thinking",
        "note": (e.get("flag") or "").strip(),
    }


def webp(src, dst, size, q):
    if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
        return
    subprocess.run(["cwebp", "-quiet", "-q", str(q), "-m", "6", "-resize", str(size), str(size), str(src), "-o", str(dst)], check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-media", action="store_true")
    a = ap.parse_args()

    raw = {}
    for p in sorted((FORGE / "text").glob("*.json")):
        for e in json.loads(p.read_text(encoding="utf-8")):
            raw[e["hid"]] = e

    entries, warnings, seen = [], [], set()
    for hid, e in sorted(raw.items()):
        c = clean_entry(e)
        if not c["senses"] or len(c["ex"]) < 1:
            warnings.append({"hid": hid, "word": e.get("src"), "flag": "incomplete"})
            continue
        slug = slugify(e["src"])
        if slug in seen:
            slug = f"{slug}-{hid}"
        seen.add(slug)
        c["id"] = slug
        c["_hid"] = hid
        entries.append(c)

    # Learning path: easier levels first, deterministic shuffle inside each level
    # so neighbouring words come from different topics.
    entries.sort(key=lambda c: (CEFR.index(c["cefr"]), hashlib.sha1(c["id"].encode()).hexdigest()))

    if not entries:
        raise SystemExit("No forge entries found. Use the public dataset build for a clean checkout.")

    previous = {entry["id"]: entry for entry in read(DATA / "word-atlas.json")}
    for directory in ("img", "thumb", "audio/uk", "audio/us", "audio/ex", "audio/ex2"):
        (PUB / directory).mkdir(parents=True, exist_ok=True)

    def media(entry):
        hid, slug = entry["_hid"], entry["id"]
        prior = previous.get(slug, {})
        legacy = ielts_media(slug)
        assets = dict(prior.get("media", legacy))
        src = FORGE / "img" / f"{hid}.webp"
        if not a.no_media and src.exists() and src.stat().st_size > 1000:
            digest = hashlib.sha256(src.read_bytes()).hexdigest()[:12]
            image = f"img/{slug}-{digest}.webp"
            thumb = f"thumb/{slug}-{digest}.webp"
            try:
                webp(src, PUB / image, 512, 74)
                webp(src, PUB / thumb, 256, 70)
                assets.update(img=image, thumb=thumb)
            except subprocess.CalledProcessError:
                pass  # Keep the last published image when conversion fails.
        for key in ("uk", "us", "ex", "ex2"):
            audio = FORGE / "audio" / key / f"{hid}.mp3"
            if key in ("ex", "ex2"):
                i = int(key == "ex2")
                old_examples, new_examples = prior.get("ex", []), entry["ex"]
                if i >= len(new_examples):
                    assets.pop(key, None)
                    continue
                if i >= len(old_examples) or new_examples[i]["en"] != old_examples[i]["en"]:
                    assets.pop(key, None)
                stamp = audio.with_suffix(".sha256")
                if not stamp.exists() or stamp.read_text(encoding="ascii").strip() != hashlib.sha256(new_examples[i]["en"].encode()).hexdigest():
                    continue
            if a.no_media or not audio.exists():
                continue
            data = audio.read_bytes()
            if key in assets and (PUB / assets[key]).read_bytes() == data:
                continue
            digest = hashlib.sha256(data).hexdigest()[:12]
            asset = f"audio/{key}/{slug}-{digest}.mp3"
            if not (PUB / asset).exists():
                (PUB / asset).write_bytes(data)
            assets[key] = asset
        if assets != legacy:
            entry["media"] = assets

    with cf.ThreadPoolExecutor(10) as pool:
        list(pool.map(media, entries))

    DATA.mkdir(exist_ok=True)
    public = [{k: v for k, v in c.items() if not k.startswith("_") and k != "m"} for c in entries]
    (DATA / "word-atlas.json").write_text(json.dumps(public, ensure_ascii=False, indent=1), encoding="utf-8")
    with open(DATA / "word-atlas.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "word", "ipa_uk", "ipa_us", "cefr", "topic", "meanings_zh", "definition_en",
                    "example1_en", "example1_zh", "example2_en", "example2_zh", "collocations", "word_family",
                    "synonyms", "antonyms", "tip_zh"])
        for c in public:
            ex = c["ex"] + [{"en": "", "zh": ""}] * (2 - len(c["ex"]))
            w.writerow([c["id"], c["w"], c["uk"], c["us"], c["cefr"], c["topic"],
                        " | ".join(f'{s["pos"]} {s["zh"]}' for s in c["senses"]),
                        " | ".join(s["en"] for s in c["senses"]),
                        ex[0]["en"], ex[0]["zh"], ex[1]["en"], ex[1]["zh"],
                        " ; ".join(c["col"]), " ; ".join(c["fam"]), ", ".join(c["syn"]), ", ".join(c["ant"]), c["tip"]])
    (FORGE / "build-warnings.json").write_text(json.dumps(warnings, ensure_ascii=False, indent=1), encoding="utf-8")
    build()
    print("IELTS entries", len(entries), "warnings", len(warnings))


if __name__ == "__main__":
    main()
