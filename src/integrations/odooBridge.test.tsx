// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { newOdooRequestId, variableUsageForObjects } from "./odooBridgeProtocol";
import type { LabelObject } from "@zplab/core/types/Group";
import { serializeDesign } from "@zplab/core/lib/designFile";
import { OdooBridge } from "./odooBridge";
import { ODOO_CHANNEL, ODOO_PROTOCOL } from "./odooMode";
import { useLabelStore } from "../store/labelStore";

const variable = (name: string, fnNumber: number) => ({
  id: `id-${name}`,
  name,
  fnNumber,
  defaultValue: "",
});

const contentObject = (type: "text" | "ean13" | "code128" | "imagedb", content: string): LabelObject => ({
  id: `${type}-${content}`,
  type,
  x: 0,
  y: 0,
  rotation: 0,
  props: { content },
} as never);

describe("Odoo bridge helpers", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("classifies text, EAN-13 and Code 128 marker usage", () => {
    const variables = [variable("name", 1), variable("ean", 2), variable("code", 3)];
    const objects = [
      contentObject("text", "SKU «name»"),
      contentObject("ean13", "«ean»"),
      contentObject("code128", "«code»"),
    ];

    expect(variableUsageForObjects(objects, variables)).toEqual([
      { name: "name", fnNumber: 1, defaultValue: "", usage: "text" },
      { name: "ean", fnNumber: 2, defaultValue: "", usage: "ean13" },
      { name: "code", fnNumber: 3, defaultValue: "", usage: "code128" },
    ]);
  });

  it("classifies an imagedb marker as image usage", () => {
    const variables = [variable("image_1920", 1)];
    const objects = [contentObject("imagedb", "«image_1920»")];

    expect(variableUsageForObjects(objects, variables)).toEqual([
      { name: "image_1920", fnNumber: 1, defaultValue: "", usage: "image" },
    ]);
  });

  it("falls back to text when one variable is used in incompatible contexts", () => {
    const variables = [variable("mixed", 1)];
    const objects = [contentObject("ean13", "«mixed»"), contentObject("text", "«mixed»")];
    expect(variableUsageForObjects(objects, variables)[0]?.usage).toBe("text");
  });

  it("generates non-empty request ids", () => {
    const a = newOdooRequestId();
    const b = newOdooRequestId();
    expect(a).toMatch(/^[a-z0-9-]+$/);
    expect(b).not.toBe(a);
  });

  it("emits dirty immediately after an edit so navigation cannot miss it", () => {
    window.history.replaceState({}, "", "/?embed=odoo");
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, "parent", { configurable: true, value: parent });

    render(<OdooBridge />);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", {
        source: parent,
        origin: window.location.origin,
        data: {
          channel: ODOO_CHANNEL,
          protocol: ODOO_PROTOCOL,
          type: "ODOO_INIT",
          requestId: "init-1",
          templateId: 1,
          revision: 0,
          designJson: null,
          blankDesign: { widthMm: 50, heightMm: 30, dpmm: 8 },
          variableCatalog: [],
        },
      }));
      useLabelStore.getState().setLabelConfig({ widthMm: 51 });
    });

    expect(parent.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "ZPLAB_DIRTY_CHANGED", dirty: true }),
      window.location.origin,
    );
  });

  // Reopening an existing design used to drop the catalog entirely, so a field
  // added to the Odoo schema after the label was drawn never reached the
  // designer. The schema was only usable while creating the label.
  describe("catalog merge on reopen", () => {
    const initExisting = (
      parent: Window,
      storedVariables: ReturnType<typeof variable>[],
      catalog: { name: string; kind: string; key: string; defaultValue: string }[],
      objects: LabelObject[] = [],
    ) => {
      const designJson = serializeDesign(
        { widthMm: 50, heightMm: 30, dpmm: 8 },
        [{ objects }],
        storedVariables,
      );
      act(() => {
        window.dispatchEvent(new MessageEvent("message", {
          source: parent,
          origin: window.location.origin,
          data: {
            channel: ODOO_CHANNEL,
            protocol: ODOO_PROTOCOL,
            type: "ODOO_INIT",
            requestId: "init-existing",
            templateId: 1,
            revision: 5,
            designJson,
            blankDesign: { widthMm: 50, heightMm: 30, dpmm: 8 },
            variableCatalog: catalog,
          },
        }));
      });
    };

    const setup = () => {
      window.history.replaceState({}, "", "/?embed=odoo");
      const parent = { postMessage: vi.fn() } as unknown as Window;
      Object.defineProperty(window, "parent", { configurable: true, value: parent });
      render(<OdooBridge />);
      return parent;
    };

    it("adds schema fields that did not exist when the design was saved", () => {
      const parent = setup();
      initExisting(
        parent,
        [variable("odoo.field.nombre", 1), variable("odoo.prompt.lote", 2)],
        [
          { name: "odoo.field.nombre", kind: "field", key: "nombre", defaultValue: "" },
          { name: "odoo.prompt.lote", kind: "prompt", key: "lote", defaultValue: "" },
          { name: "odoo.field.categ_id.name", kind: "field", key: "categ_id.name", defaultValue: "Infusiones" },
        ],
      );

      const names = useLabelStore.getState().variables.map((v) => v.name);
      expect(names).toContain("odoo.field.categ_id.name");
      expect(names).toHaveLength(3);
    });

    it("keeps the fnNumber of stored variables so the saved ZPL still binds", () => {
      const parent = setup();
      initExisting(
        parent,
        [variable("odoo.field.nombre", 7), variable("odoo.prompt.lote", 3)],
        [
          { name: "odoo.field.nuevo", kind: "field", key: "nuevo", defaultValue: "" },
          { name: "odoo.field.nombre", kind: "field", key: "nombre", defaultValue: "otro" },
          { name: "odoo.prompt.lote", kind: "prompt", key: "lote", defaultValue: "" },
        ],
      );

      const byName = new Map(useLabelStore.getState().variables.map((v) => [v.name, v]));
      expect(byName.get("odoo.field.nombre")?.fnNumber).toBe(7);
      expect(byName.get("odoo.prompt.lote")?.fnNumber).toBe(3);
      // A free slot, never one already taken by the stored variables.
      expect(byName.get("odoo.field.nuevo")?.fnNumber).toBe(1);
    });

    it("refreshes defaultValue from the catalog so the canvas shows real data", () => {
      // In embedded mode defaultValue is only the designer's preview: printing
      // resolves by name against the Odoo record. Keeping the persisted copy
      // froze the sample values captured when the label was drawn, so a
      // template with no sample product drew every bound object blank.
      const parent = setup();
      initExisting(
        parent,
        [{ id: "id-x", name: "odoo.field.nombre", fnNumber: 1, defaultValue: "" }],
        [{ name: "odoo.field.nombre", kind: "field", key: "nombre", defaultValue: "BRAVO MANZANILLA" }],
      );

      expect(useLabelStore.getState().variables[0]?.defaultValue).toBe("BRAVO MANZANILLA");
      // Refreshing a preview value must not renumber the ^FN slot.
      expect(useLabelStore.getState().variables[0]?.fnNumber).toBe(1);
    });

    it("keeps the stored defaultValue of a variable drawn on the canvas", () => {
      const parent = setup();
      initExisting(
        parent,
        [{ id: "id-x", name: "odoo.field.retirado", fnNumber: 1, defaultValue: "último valor" }],
        [],
        [contentObject("text", "«odoo.field.retirado»")],
      );

      expect(useLabelStore.getState().variables[0]?.defaultValue).toBe("último valor");
    });

    it("keeps variables that left the schema but are still on the canvas", () => {
      const parent = setup();
      initExisting(
        parent,
        [variable("odoo.field.retirado", 1)],
        [],
        [contentObject("text", "«odoo.field.retirado»")],
      );

      expect(useLabelStore.getState().variables.map((v) => v.name))
        .toContain("odoo.field.retirado");
    });

    // The merge used to be purely additive, so one visit to the designer
    // persisted the entire catalog for good: the Odoo schema shrank but the
    // designer kept offering the removed entries, and printing (which walks
    // the persisted list) failed on the first field no longer configured.
    it("drops variables that are neither in the schema nor on the canvas", () => {
      const parent = setup();
      initExisting(
        parent,
        [variable("odoo.field.nombre", 1), variable("odoo.field.fantasma", 2)],
        [{ name: "odoo.field.nombre", kind: "field", key: "nombre", defaultValue: "" }],
        [contentObject("text", "«odoo.field.nombre»")],
      );

      expect(useLabelStore.getState().variables.map((v) => v.name))
        .toEqual(["odoo.field.nombre"]);
    });

    it("does not mark the design dirty just for opening it", () => {
      const parent = setup();
      initExisting(
        parent,
        [variable("odoo.field.nombre", 1)],
        [
          { name: "odoo.field.nombre", kind: "field", key: "nombre", defaultValue: "" },
          { name: "odoo.field.nuevo", kind: "field", key: "nuevo", defaultValue: "" },
        ],
      );

      const dirtyCalls = (parent.postMessage as ReturnType<typeof vi.fn>).mock.calls
        .filter(([msg]) => (msg as { type?: string }).type === "ZPLAB_DIRTY_CHANGED");
      expect(dirtyCalls.length).toBeGreaterThan(0);
      expect(dirtyCalls.every(([msg]) => (msg as { dirty: boolean }).dirty === false)).toBe(true);
    });
  });
});
