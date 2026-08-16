import { generateZPL } from './zplGenerator';
import type { LabelObject } from '../types/Group';
import type { PageLabel } from '../types/LabelConfig';
import type { Variable } from '../types/Variable';

/** R: is volatile RAM. Odoo recalls the same run-scoped path from the
 *  server-generated recall block (report/zpl.py), so the literal string must
 *  stay byte-identical on both sides of the integration; do not rename
 *  without updating the Odoo report generator too. */
export const ODOO_STORED_TEMPLATE_PATH = 'R:LBL.ZPL';

/** Store-only half of the batch pipeline: emit the model as a `^DF`-stored
 *  template with no `^XF` recall blocks. The Odoo bridge saves this string as
 *  `zplab_format_zpl`; Odoo's own report generator appends the `^XFR:LBL.ZPL`
 *  recall (with resolved field values) at print time.
 *
 *  Single source for the `^DF` inject: {@link generateBatchZpl} in
 *  `zplGenerator.ts` calls this instead of duplicating the header rewrite, so
 *  the two paths can never diverge on how the template is stored. */
export function generateOdooStoredFormat(
  label: PageLabel,
  objects: LabelObject[],
  variables: readonly Variable[],
): string {
  const baseZpl = generateZPL(label, objects, variables);
  // Inject after the first ^XA (not at string start) because ~DY/~SD
  // preambles emit before ^XA and a start-anchored match would skip them.
  return baseZpl.replace(/\^XA\r?\n/, `^XA\n^DF${ODOO_STORED_TEMPLATE_PATH}\n`);
}
