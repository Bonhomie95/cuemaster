import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { listedProducts } from "../mobile/src/app/listedProducts";
import { PRODUCTS } from "../server/src/store";

test("native shops use only published, priced products in catalog order", () => {
  const catalog = [
    { id: "a", available: false },
    { id: "b", available: true },
    { id: "c", available: true },
    { id: "d", available: true },
  ];
  assert.deepEqual(listedProducts(catalog, []), []);
  assert.deepEqual(
    listedProducts(catalog, [
      { id: "c", displayPrice: "€2.99" },
      { id: "a", displayPrice: "€0.99" },
      { id: "d", displayPrice: "  " },
      { id: "unknown", displayPrice: "$9.99" },
    ]),
    [
      { ...catalog[0], price: "€0.99" },
      { ...catalog[2], price: "€2.99" },
    ],
  );
});

test("both store drafts match server products, prices and grant quantities", () => {
  for (const file of ["asc-upload.mjs", "play-upload.mjs"]) {
    const script = readFileSync(`${__dirname}/../tools/${file}`, "utf8");
    const match = script.match(/const PRODUCTS = (\[[\s\S]*?\n\]);/);
    assert.ok(match, file);
    const rows: [string, number, string, string][] = JSON.parse(
      match[1].replace(/,\s*\]/g, "]"),
    );
    assert.equal(rows.length, PRODUCTS.length);
    for (const p of PRODUCTS) {
      const row = rows.find((r) => r[0] === p.id);
      assert.ok(row, p.id);
      assert.equal(row[1], p.usd);
      if (p.kind === "rubies" || p.kind === "coins")
        assert.ok(
          row[3]
            .replaceAll(",", "")
            .startsWith(String(p.grants[p.kind]) + " " + p.kind),
          p.id,
        );
    }
  }
});
