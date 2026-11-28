import { describe, expect, it } from "vitest";
import { indexBirds, matchedAlias, searchBirds } from "./bird-search";

const birds = [
  { displayName: "Southern Fiscal", alphabeticalName: "Fiscal, Southern", scientificName: "Lanius collaris" },
  { displayName: "Cape Teal", alphabeticalName: "Teal, Cape", scientificName: "Anas capensis" },
  { displayName: "Cape Robin-chat", alphabeticalName: "Robin-chat, Cape", scientificName: "Dessonornis caffer" },
  { displayName: "Fiscal Flycatcher", alphabeticalName: "Flycatcher, Fiscal", scientificName: "Melaenornis silens" },
  { displayName: "Hamerkop", alphabeticalName: "Hamerkop", scientificName: "Scopus umbretta" },
];
const index = indexBirds(birds);
const names = (q: string) => searchBirds(index, q).map((b) => b.displayName);

describe("searchBirds", () => {
  it("ranks a name that starts with the query first", () => {
    expect(names("fisc")).toEqual(["Fiscal Flycatcher", "Southern Fiscal"]);
  });

  it("matches fragments of several words in any order", () => {
    expect(names("tea cap")).toEqual(["Cape Teal"]);
  });

  it("ignores hyphens", () => {
    expect(names("robin chat")).toEqual(["Cape Robin-chat"]);
  });

  it("finds birds by scientific name", () => {
    expect(names("lanius")).toEqual(["Southern Fiscal"]);
  });

  it("falls back to substring matches", () => {
    expect(names("kop")).toEqual(["Hamerkop"]);
  });

  it("returns nothing for an empty query", () => {
    expect(names("  ")).toEqual([]);
  });
});

describe("searchBirds by common or scientific name", () => {
  const world = [
    { displayName: "Common Ostrich", alphabeticalName: "Ostrich, Common", scientificName: "Struthio camelus" },
    { displayName: "Somali Ostrich", alphabeticalName: "Ostrich, Somali", scientificName: "Struthio molybdophanes" },
    { displayName: "Abert's Towhee", alphabeticalName: "Towhee, Abert's", scientificName: "Melozone aberti" },
    { displayName: "Cape Teal", alphabeticalName: "Teal, Cape", scientificName: "Anas capensis" },
  ];
  const idx = indexBirds(world);
  const common = (q: string) => searchBirds(idx, q, 40, "common").map((b) => b.displayName);
  const scientific = (q: string) => searchBirds(idx, q, 40, "scientific").map((b) => b.scientificName);

  it("finds every ostrich by common name", () => {
    expect(common("ostrich")).toEqual(["Common Ostrich", "Somali Ostrich"]);
  });

  it("ignores scientific names when searching common names", () => {
    expect(common("struthio")).toEqual([]);
    expect(common("aberti")).toEqual([]);
  });

  it("finds birds by scientific name only, ordered by scientific name", () => {
    expect(scientific("struthio")).toEqual(["Struthio camelus", "Struthio molybdophanes"]);
    expect(scientific("ostrich")).toEqual([]);
    expect(scientific("capensis")).toEqual(["Anas capensis"]);
  });

  it("lets apostrophes be left out", () => {
    expect(common("aberts")).toEqual(["Abert's Towhee"]);
    expect(common("abert's tow")).toEqual(["Abert's Towhee"]);
  });
});

describe("local names", () => {
  const dove = {
    displayName: "Ring-necked Dove",
    alphabeticalName: "Dove, Ring-necked",
    scientificName: "Streptopelia capicola",
    aliases: ["Cape Turtle (Ring-necked) Dove"],
  };
  const ibis = { displayName: "Hadada Ibis", alphabeticalName: "Ibis, Hadada", scientificName: "Bostrychia hagedash", aliases: ["Hadeda (Hadada) Ibis"] };
  const plain = { displayName: "Laughing Dove", alphabeticalName: "Dove, Laughing", scientificName: "Spilopelia senegalensis" };
  const localIndex = indexBirds([dove, ibis, plain]);

  it("finds a bird by the name players know it by", () => {
    expect(searchBirds(localIndex, "cape turtle dove", 10, "common")).toEqual([dove]);
    expect(searchBirds(localIndex, "hadeda", 10, "common")).toEqual([ibis]);
  });

  it("doesn't search local names in scientific mode", () => {
    expect(searchBirds(localIndex, "cape turtle", 10, "scientific")).toEqual([]);
  });

  it("names the local name only when the eBird name doesn't explain the match", () => {
    expect(matchedAlias(dove, "cape turtle")).toBe("Cape Turtle (Ring-necked) Dove");
    expect(matchedAlias(dove, "ring-necked")).toBeNull();
    expect(matchedAlias(dove, "dove")).toBeNull();
    expect(matchedAlias(plain, "laugh")).toBeNull();
    expect(matchedAlias(dove, "")).toBeNull();
  });
});
