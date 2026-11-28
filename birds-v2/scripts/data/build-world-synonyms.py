"""
Builds world-synonyms.json: scientific names on the old regional lists that
eBird/Clements now spells differently, mapped to the World-list name, so the
v1 -> v2 migration treats them as one species.

Only safe renames are mapped:
  1. same Avibase taxon concept (a pure rename: same birds, new name), or
  2. a genus move: same species epithet and the same English name, with
     exactly one World candidate that no other regional name already uses.
Splits, lumps, extinct birds and spelling variants are left unmapped on
purpose: merging them would change what counts as "one species".

  python3 scripts/data/build-world-synonyms.py \
    ../data/avibase_data_bibliographic_2025_v1.xlsx \
    scripts/data/ebird-clements-2026-living.csv \
    "../birds-app/prisma/Bird Species Database.xlsx" \
    scripts/data/world-synonyms.json

Needs openpyxl (pip install openpyxl).
"""
import collections
import csv
import json
import re
import sys
import unicodedata

import openpyxl

avi_path, world_path, regional_path, out_path = sys.argv[1:5]
clean = lambda s: " ".join(str(s).replace("​", " ").split())

world = {r["scientific_name"]: r for r in csv.DictReader(open(world_path, encoding="utf-8"))}

# Avibase concept ids per scientific name, from every taxonomy sheet (species rank)
concepts = collections.defaultdict(set)
avi = openpyxl.load_workbook(avi_path, read_only=True)
for name in avi.sheetnames[1:]:
    rows = avi[name].iter_rows(values_only=True)
    hdr = next(rows)
    A, L, S = hdr.index("avibase_id"), hdr.index("level"), hdr.index("sci_name")
    for r in rows:
        if r[L] == "species" and r[S] and r[A] and r[A] != "n/a":
            concepts[r[S].strip()].add(r[A])
world_by_concept = collections.defaultdict(set)
for sci in world:
    for c in concepts.get(sci, ()):
        world_by_concept[c].add(sci)

# every regional list: scientific name -> English name
common_by_sci = {}
for ws in openpyxl.load_workbook(regional_path, read_only=True).worksheets:
    for r in list(ws.iter_rows(values_only=True))[1:]:
        if r[1] and r[2]:
            common_by_sci.setdefault(clean(r[2]), str(r[1]).strip())
missing = sorted(s for s in common_by_sci if s not in world and len(s.split()) == 2)

out = {}
for sci in missing:
    targets = set().union(*(world_by_concept.get(c, set()) for c in concepts.get(sci, ())))
    if len(targets) == 1:
        out[sci] = {"world": targets.pop(), "why": "same Avibase taxon concept"}


def norm(s):
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z]", "", s.lower().replace("grey", "gray"))


by_epithet = collections.defaultdict(list)
for sci, row in world.items():
    by_epithet[sci.split()[-1]].append(row)
taken = {v["world"] for v in out.values()} | {s for s in common_by_sci if s in world}
for sci in missing:
    if sci in out:
        continue
    cands = [w for w in by_epithet[sci.split()[1]] if norm(w["common_name"]) == norm(common_by_sci[sci])]
    if len(cands) == 1 and cands[0]["scientific_name"] not in taken:
        out[sci] = {"world": cands[0]["scientific_name"], "why": "genus move: same epithet and English name"}

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(dict(sorted(out.items())), f, indent=2, ensure_ascii=False)
    f.write("\n")
left = [s for s in missing if s not in out]
print(f"{len(out)} renames mapped; {len(left)} regional species names left unmapped (splits, lumps, extinct, spelling)")
