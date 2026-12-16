// Typo and spelling tolerance for search (pure, no database).
import { describe, expect, it } from "vitest";
import { correctQuery, editDistance, queryWords, spellingVariants } from "@/lib/fuzzy";

const vocab = new Map<string, number>([["ganesha", 30], ["ganesh", 5], ["lakshmi", 12], ["brass", 40], ["diya", 25], ["idol", 30], ["kashi", 3], ["vishwanath", 3], ["rudrabhishek", 4], ["puja", 50], ["mala", 9], ["male", 1]]);

describe("edit distance", () => {
  it("counts insertions, deletions, substitutions and swaps", () => {
    expect(editDistance("ganesha", "ganesha")).toBe(0);
    expect(editDistance("ganesah", "ganesha")).toBe(1); // swapped letters
    expect(editDistance("lakshmi", "laksmi")).toBe(1);
    expect(editDistance("rudrabishek", "rudrabhishek")).toBe(1);
    expect(editDistance("diya", "idol", 2)).toBe(3); // gives up past the limit
  });
});

describe("query correction", () => {
  it("leaves known words alone", () => {
    expect(correctQuery("brass ganesha idol", vocab)).toBeNull();
    expect(correctQuery("108 mala", vocab)).toBeNull();
  });
  it("fixes typos within the allowed distance, preferring common words", () => {
    expect(correctQuery("brass ganesah", vocab)).toBe("brass ganesha");
    expect(correctQuery("rudrabishek", vocab)).toBe("rudrabhishek");
    expect(correctQuery("kashi vishwnath", vocab)).toBe("kashi vishwanath");
    expect(correctQuery("mal", vocab)).toBeNull(); // 3 letters: too short to guess
  });
  it("maps known Indian-English spelling variants to the one the site uses", () => {
    expect(spellingVariants("laxmi")).toContain("lakshmi");
    expect(correctQuery("laxmi diya", vocab)).toBe("lakshmi diya");
    expect(correctQuery("pooja", vocab)).toBe("puja");
    expect(correctQuery("ganpati idol", vocab)).toMatch(/^ganesh(a)? idol$/);
  });
  it("splits on anything that is not a letter or digit, including in Hindi", () => {
    expect(queryWords("Ganesh, aarti!")).toEqual(["ganesh", "aarti"]);
    expect(queryWords("जय गणेश")).toEqual(["जय", "गणेश"]);
    expect(correctQuery("zzzzzz", vocab)).toBeNull();
  });
});
