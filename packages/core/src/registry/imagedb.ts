/** «Imagen DB» object: binds a marker to a product/record's binary field
 *  (or ir.attachment) and resolves it to a real bitmap at print time on the
 *  Odoo server, not in the browser. See docs/plan-imagen-db.md.
 *
 *  Design-time content is a marker only (`«odoo.image.key»`, same syntax
 *  as text/barcode bindings), never bitmap bytes: `image.ts` (the existing
 *  static `image` type) can't be reused because it stores pre-rasterized
 *  bytes at design time (^GF/^XG), whereas a DB-sourced image has to be
 *  fetched and rasterized per print (Bloqueo A in the plan: ZPL has no
 *  dynamic graphic field, unlike ^FN for text).
 *
 *  toZPL emits a `^FX` comment anchor plus an empty `^GFA` so the object's
 *  footprint survives even if server-side substitution fails or hasn't run
 *  yet; Odoo's `_zplab_merge_images` (paso 9, not yet implemented) locates
 *  this anchor via regex and replaces the whole block with the real ^GFA. */
import type { ObjectTypeCore } from '../types/ObjectType';
import { graphicFieldPos } from './zplHelpers';
import { type ZplRotation } from './rotation';

export interface ImageDbProps {
  /** Marker «odoo.image.<key>», same format as text/barcode bindings. */
  content: string;
  widthDots: number;
  heightDots: number;
  /** Luminance threshold for the server-side mono conversion (0-255). */
  threshold: number;
  rotation?: ZplRotation;
}

/** ^FN-style field number a bound imagedb marker resolves through, or null
 *  when unbound/not a single-marker binding. Odoo needs this to correlate
 *  the placeholder comment back to the catalog entry at print time. */
function singleMarkerBody(content: string): string | null {
  const m = /^«([^«»]+)»$/.exec(content.trim());
  return m ? (m[1] ?? null) : null;
}

/** Deterministic placeholder anchor: a `^FX` comment (ignored by the
 *  printer, robust regex target for Odoo's substitution) naming the marker
 *  key plus render params, followed by an empty `^GFA` so the object keeps
 *  its footprint even if the substitution never runs (unbound field, or
 *  step 9 not deployed yet). */
function imageDbPlaceholder(p: ImageDbProps): string {
  const key = singleMarkerBody(p.content) ?? '';
  const rotation = p.rotation ?? 'N';
  return `^FX IMGDB:${key}:${p.widthDots}:${p.heightDots}:${p.threshold}:${rotation}^FS`
    + `^GFA,0,0,0,`;
}

export const imagedb: ObjectTypeCore<ImageDbProps> = {
  label: 'Imagen DB',
  icon: 'imgdb',
  zplCmd: '^GF',
  group: 'shape',
  bindable: true,
  defaultProps: {
    content: '',
    widthDots: 200,
    heightDots: 200,
    threshold: 128,
    rotation: 'N',
  },
  defaultSize: { width: 200, height: 200 },

  // Free resize: unlike the cached `image` type there's no bitmap to derive
  // an aspect ratio from at design time (the real image lives in Odoo and
  // is unknown until print/preview), so width and height scale independently.
  commitTransform: (obj, ctx) => {
    const { sx, sy, snap } = ctx;
    return {
      widthDots: Math.max(8, snap(Math.round(obj.props.widthDots * sx))),
      heightDots: Math.max(8, snap(Math.round(obj.props.heightDots * sy))),
    };
  },

  preflight: (obj) => {
    const key = singleMarkerBody(obj.props.content);
    return key ? [] : [{ kind: 'imageDbUnbound' }];
  },

  toZPL: (obj) => {
    const p = obj.props;
    const anchor = graphicFieldPos(obj, p.widthDots, p.heightDots);
    return `${anchor}${imageDbPlaceholder(p)}^FS`;
  },
};
