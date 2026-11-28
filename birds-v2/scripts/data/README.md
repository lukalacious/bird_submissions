# scripts/data

| File | What it is | Read by |
|------|-----------|---------|
| `ebird-clements-2026-living.csv` | The world list: every living species in the eBird/Clements taxonomy v2026 (11,028), with its eBird family. Exported from the "Living species" sheet of `data/eBird_Clements_2026_living_species.xlsx`, which came from the eBird API (`api.ebird.org/v2/ref/taxonomy/ebird`) on 28 Nov 2026, species only, extinct ones left out. | `migrate-v1-to-v2.ts` (as the "World" region), `src/lib/world-list.test.ts` |
| `world-synonyms.json` | Old regional scientific names that eBird has renamed (e.g. *Emberiza capensis* → *Fringillaria capensis*), mapped to the World name so the migration treats them as one species. Only pure renames: same Avibase taxon concept, or a genus move with the same epithet and English name. Splits, lumps and extinct birds are left out on purpose. Rebuild with `build-world-synonyms.py` (see its header). | `migrate-v1-to-v2.ts`, `src/lib/world-list.test.ts` |
| `build-world-synonyms.py` | Generator for `world-synonyms.json` (Python + openpyxl), from the Avibase workbook in `data/`, the CSV above and v1's regional workbook | you |
| `hyphen-group-mapping.json` | Dale's proposed hyphen-group merge for the old regional lists | `migrate-v1-to-v2.ts --group-mapping=…` |

Columns of the CSV: `species_code,common_name,scientific_name,family,taxon_order`. The family is the bird's group for group jokers.

Bird ids are `w_<species_code>`, so they stay the same across the nightly staging refresh.

**Changing the list before cutover:** replace the CSV (same columns), rebuild `world-synonyms.json` with `build-world-synonyms.py`, and the nightly rehearsal and the cutover migration pick them up.

**After cutover, never re-run the migration to update the list.** It truncates every v2 table and rebuilds from v1, so it would delete everything players did in v2. A taxonomy update on the live v2 database needs its own non-destructive importer (add new species and birds, rename in place, never delete).
