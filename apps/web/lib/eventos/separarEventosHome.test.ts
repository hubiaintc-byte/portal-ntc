import { describe, expect, it } from "vitest";

import { separarEventosHome } from "./separarEventosHome";

function ev(slug: string, data: string, destaqueHome = false) {
  return { slug, card: { deadlineIso: data, destaqueHome } };
}

const slugs = (l: { slug: string }[]) => l.map((e) => e.slug);

describe("separarEventosHome", () => {
  it("evento único sem destaque vai para a grade principal", () => {
    const r = separarEventosHome([ev("sicx", "2027-01-27")]);
    expect(slugs(r.principais)).toEqual(["sicx"]);
    expect(r.secundarios).toEqual([]);
  });

  it("destacados primeiro; completa até 3 com os próximos por data", () => {
    const r = separarEventosHome([
      ev("c", "2027-03-01"),
      ev("d1", "2027-05-01", true),
      ev("a", "2027-01-01"),
      ev("b", "2027-02-01"),
    ]);
    expect(slugs(r.principais)).toEqual(["d1", "a", "b"]);
    expect(slugs(r.secundarios)).toEqual(["c"]);
  });

  it("com 3 ou mais destacados, todos ficam em cima e os demais embaixo", () => {
    const r = separarEventosHome([
      ev("d1", "2027-01-01", true),
      ev("d2", "2027-01-02", true),
      ev("d3", "2027-01-03", true),
      ev("d4", "2027-01-04", true),
      ev("x", "2027-01-05"),
    ]);
    expect(slugs(r.principais)).toEqual(["d1", "d2", "d3", "d4"]);
    expect(slugs(r.secundarios)).toEqual(["x"]);
  });
});
