/**
 * The world list: every living species in the eBird/Clements checklist,
 * one region for everyone. Twitching is country agnostic from the 2027
 * season, so the checklist always shows this list; the older regional
 * lists stay in the database for past seasons' history.
 *
 * Source: scripts/data/ebird-clements-2026-living.csv (see the README next
 * to it). Pure, no DB, so the migration script can import it too.
 */

export const WORLD_REGION = { id: "rg_world", name: "world", label: "World" } as const;

/** Bird ids are stable across re-imports, so saved trays keep working. */
export const worldBirdId = (speciesCode: string) => `w_${speciesCode}`;

export interface WorldSpecies {
  speciesCode: string;
  commonName: string;
  scientificName: string;
  /** eBird family, e.g. "Kingfishers". Group jokers count by family. */
  family: string;
  taxonOrder: number;
}

/** "Malachite Kingfisher" → "Kingfisher, Malachite", the field-guide index form. */
export function alphabeticalName(commonName: string): string {
  const words = commonName.trim().split(/\s+/);
  return words.length === 1 ? words[0] : `${words.at(-1)}, ${words.slice(0, -1).join(" ")}`;
}

/** Minimal RFC 4180 reader: quoted cells, doubled quotes, \n or \r\n rows. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const HEADER = ["species_code", "common_name", "scientific_name", "family", "taxon_order"];

export function parseWorldList(text: string): WorldSpecies[] {
  const [header, ...rows] = parseCsv(text);
  if (header?.join(",") !== HEADER.join(",")) {
    throw new Error(`World list header should be ${HEADER.join(",")}, got ${header?.join(",")}`);
  }
  return rows
    .filter((r) => r.some((c) => c.trim() !== ""))
    .map((r, i) => {
      const [speciesCode, commonName, scientificName, family, taxonOrder] = r.map((c) => c.trim());
      if (!speciesCode || !commonName || !scientificName || !family || !Number.isFinite(Number(taxonOrder))) {
        throw new Error(`World list row ${i + 2} is incomplete: ${r.join(",")}`);
      }
      return { speciesCode, commonName, scientificName, family, taxonOrder: Number(taxonOrder) };
    });
}

/**
 * Old regional scientific names that eBird now spells differently
 * (scripts/data/world-synonyms.json), as regional name → World name. Only
 * pure renames are listed, so merging them never changes what counts as one
 * species. Refuses a file that maps onto a name not on the World list, or a
 * World name that is itself mapped away.
 */
export function parseSynonyms(json: string, worldScientific: ReadonlySet<string>): Map<string, string> {
  const raw = JSON.parse(json) as Record<string, { world: string; why: string }>;
  const map = new Map<string, string>();
  for (const [regional, { world }] of Object.entries(raw)) {
    if (!worldScientific.has(world)) throw new Error(`Synonym target "${world}" (for "${regional}") is not on the World list`);
    if (worldScientific.has(regional)) throw new Error(`"${regional}" is on the World list and can't be mapped to "${world}"`);
    map.set(regional, world);
  }
  return map;
}
