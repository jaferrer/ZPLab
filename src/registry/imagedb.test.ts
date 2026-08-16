import { describe, it, expect } from "vitest";
import { imagedb, type ImageDbProps } from "@zplab/core/registry/imagedb";
import type { LabelObject } from "@zplab/core/types/Group";

const makeImageDb = (overrides: Partial<ImageDbProps> = {}) => ({
  id: "test",
  type: "imagedb" as const,
  positionType: "FO" as const,
  x: 10,
  y: 20,
  rotation: 0 as const,
  props: {
    content: overrides.content ?? "«odoo.image.image_1920»",
    widthDots: overrides.widthDots ?? 200,
    heightDots: overrides.heightDots ?? 150,
    threshold: overrides.threshold ?? 128,
    rotation: overrides.rotation ?? "N",
  },
}) as Extract<LabelObject, { type: "imagedb" }>;

describe("imagedb.toZPL", () => {
  it("emits a ^FX anchor comment naming the marker key, size and threshold", () => {
    const zpl = imagedb.toZPL(makeImageDb());
    expect(zpl).toContain("^FX IMGDB:odoo.image.image_1920:200:150:128:N^FS");
  });

  it("emits an empty ^GFA placeholder so the object keeps its footprint", () => {
    const zpl = imagedb.toZPL(makeImageDb());
    expect(zpl).toContain("^GFA,0,0,0,");
  });

  it("carries the rotation into the anchor comment", () => {
    const zpl = imagedb.toZPL(makeImageDb({ rotation: "R" }));
    expect(zpl).toContain(":R^FS");
  });

  it("emits an empty key when the content is not a single-marker binding", () => {
    const zpl = imagedb.toZPL(makeImageDb({ content: "" }));
    expect(zpl).toContain("^FX IMGDB::200:150:128:N^FS");
  });

  it("emits an empty key for literal (non-marker) content", () => {
    const zpl = imagedb.toZPL(makeImageDb({ content: "not a marker" }));
    expect(zpl).toContain("^FX IMGDB::200:150:128:N^FS");
  });

  it("terminates the field with ^FS", () => {
    const zpl = imagedb.toZPL(makeImageDb());
    expect(zpl.endsWith("^FS")).toBe(true);
  });
});

describe("imagedb.preflight", () => {
  it("flags an unbound field (no marker)", () => {
    const findings = imagedb.preflight?.(makeImageDb({ content: "" }), {} as never) ?? [];
    expect(findings).toEqual([{ kind: "imageDbUnbound" }]);
  });

  it("does not flag a bound field", () => {
    const findings = imagedb.preflight?.(makeImageDb(), {} as never) ?? [];
    expect(findings).toEqual([]);
  });
});

describe("imagedb.commitTransform", () => {
  it("scales width and height independently (no aspect lock)", () => {
    const snap = (n: number): number => n;
    const patch = imagedb.commitTransform?.(
      makeImageDb({ widthDots: 200, heightDots: 100 }),
      { sx: 2, sy: 0.5, snap, nodeHeight: 0, anchor: null },
    );
    expect(patch).toEqual({ widthDots: 400, heightDots: 50 });
  });

  it("clamps to a minimum of 8 dots per axis", () => {
    const snap = (n: number): number => n;
    const patch = imagedb.commitTransform?.(
      makeImageDb({ widthDots: 10, heightDots: 10 }),
      { sx: 0.01, sy: 0.01, snap, nodeHeight: 0, anchor: null },
    );
    expect(patch).toEqual({ widthDots: 8, heightDots: 8 });
  });
});
