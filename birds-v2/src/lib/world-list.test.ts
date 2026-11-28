import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alphabeticalName, parseCsv, parseSynonyms, parseWorldList } from "./world-list";

describe("alphabeticalName", () => {
  it("files a bird under the last word of its name", () => {
    expect(alphabeticalName("Malachite Kingfisher")).toBe("Kingfisher, Malachite");
    expect(alphabeticalName("White-faced Whistling Duck")).toBe("Duck, White-faced Whistling");
  });

  it("keeps a hyphenated last word together", () => {
    expect(alphabeticalName("Cape Robin-Chat")).toBe("Robin-Chat, Cape");
  });

  it("leaves one-word names alone", () => {
    expect(alphabeticalName("Hamerkop")).toBe("Hamerkop");
  });
});

describe("parseCsv", () => {
  it("reads quoted cells with commas and doubled quotes", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
  });
});

describe("parseWorldList", () => {
  it("parses rows and refuses a wrong header", () => {
    const csv = 'species_code,common_name,scientific_name,family,taxon_order\nostric2,Common Ostrich,Struthio camelus,Ostriches,2\nmallar3,Mallard,Anas platyrhynchos,"Ducks, Geese, and Waterfowl",400\n';
    expect(parseWorldList(csv)).toEqual([
      { speciesCode: "ostric2", commonName: "Common Ostrich", scientificName: "Struthio camelus", family: "Ostriches", taxonOrder: 2 },
      { speciesCode: "mallar3", commonName: "Mallard", scientificName: "Anas platyrhynchos", family: "Ducks, Geese, and Waterfowl", taxonOrder: 400 },
    ]);
    expect(() => parseWorldList("name,sci\nx,y\n")).toThrow(/header/);
  });

  it("reads the committed eBird list: every living species once", () => {
    const list = parseWorldList(readFileSync("scripts/data/ebird-clements-2026-living.csv", "utf8"));
    expect(list.length).toBe(11028);
    expect(new Set(list.map((s) => s.scientificName)).size).toBe(list.length);
    expect(new Set(list.map((s) => s.commonName)).size).toBe(list.length);
    expect(list.filter((s) => s.commonName.endsWith("Ostrich")).map((s) => s.commonName)).toEqual(["Common Ostrich", "Somali Ostrich"]);
  });
});

describe("parseSynonyms", () => {
  const world = new Set(["Fringillaria capensis", "Ketupa lactea"]);

  it("maps old regional names to World names", () => {
    const json = JSON.stringify({ "Emberiza capensis": { world: "Fringillaria capensis", why: "genus move" } });
    expect(parseSynonyms(json, world)).toEqual(new Map([["Emberiza capensis", "Fringillaria capensis"]]));
  });

  it("refuses a target that isn't on the World list, or mapping a World name away", () => {
    expect(() => parseSynonyms(JSON.stringify({ "Bubo lacteus": { world: "Bubo lactea", why: "" } }), world)).toThrow(/not on the World list/);
    expect(() => parseSynonyms(JSON.stringify({ "Ketupa lactea": { world: "Fringillaria capensis", why: "" } }), world)).toThrow(/can't be mapped/);
  });

  it("accepts the committed renames: every target on the World list, no two names merged into one", () => {
    const list = parseWorldList(readFileSync("scripts/data/ebird-clements-2026-living.csv", "utf8"));
    const map = parseSynonyms(readFileSync("scripts/data/world-synonyms.json", "utf8"), new Set(list.map((s) => s.scientificName)));
    expect(map.get("Emberiza capensis")).toBe("Fringillaria capensis");
    expect(new Set(map.values()).size).toBe(map.size);
  });
});
