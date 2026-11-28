# scripts/data

| File | What it is | Read by |
|------|-----------|---------|
| `ebird-clements-2026-living.csv` | The world list: every living species in the eBird/Clements taxonomy v2026 (11,028), with its eBird family. Exported from the "Living species" sheet of `data/eBird_Clements_2026_living_species.xlsx`, which came from the eBird API (`api.ebird.org/v2/ref/taxonomy/ebird`) on 28 Nov 2026, species only, extinct ones left out. | `migrate-v1-to-v2.ts` (as the "World" region), `src/lib/world-list.test.ts` |
| `hyphen-group-mapping.json` | Dale's proposed hyphen-group merge for the old regional lists | `migrate-v1-to-v2.ts --group-mapping=…` |

Columns of the CSV: `species_code,common_name,scientific_name,family,taxon_order`. The family is the bird's group for group jokers.

To move to a newer eBird taxonomy, replace the CSV with the same columns and re-run the migration (or pass `--world-list=<file>`). Bird ids are `w_<species_code>`, so they stay the same across runs.
