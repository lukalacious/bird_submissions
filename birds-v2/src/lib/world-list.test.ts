import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alphabeticalName, parseCsv, parseWorldList } from "./world-list";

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
