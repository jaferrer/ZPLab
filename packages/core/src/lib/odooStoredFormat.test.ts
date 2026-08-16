import { describe, it, expect } from 'vitest';
import { generateOdooStoredFormat, ODOO_STORED_TEMPLATE_PATH } from './odooStoredFormat';
import { generateBatchZpl } from './zplGenerator';
import type { PageLabel } from '../types/LabelConfig';
import type { LabelObject } from '../types/Group';

const baseLabel = { widthMm: 50, heightMm: 30, dpmm: 8 } as PageLabel;

const textObj = (markerName: string): LabelObject =>
  ({
    id: `obj-${markerName}`,
    type: 'text',
    x: 10,
    y: 10,
    rotation: 0,
    props: { content: `«${markerName}»`, fontHeight: 30, fontWidth: 0, rotation: 'N' },
  }) as unknown as LabelObject;

describe('generateOdooStoredFormat', () => {
  it('stores the template with ^DFR:LBL.ZPL and no recall block', () => {
    const variables = [{ id: 'v1', name: 'sku', fnNumber: 1, defaultValue: 'DEF' }];
    const objects = [textObj('sku')];

    const result = generateOdooStoredFormat(baseLabel, objects, variables);

    expect(ODOO_STORED_TEMPLATE_PATH).toBe('R:LBL.ZPL');
    expect((result.match(/\^DFR:LBL\.ZPL/g) ?? []).length).toBe(1);
    expect(result).not.toContain('^XFR:LBL.ZPL');
    expect(result).toContain('^XA');
    expect(result).toContain('^XZ');
  });

  it('injects ^DF even when a ~SD preamble precedes ^XA', () => {
    const variables = [{ id: 'v1', name: 'sku', fnNumber: 1, defaultValue: '' }];
    const objects = [textObj('sku')];
    const labelWithPreamble: PageLabel = { ...baseLabel, instantDarkness: 5 };

    const result = generateOdooStoredFormat(labelWithPreamble, objects, variables);

    expect(result).toContain('~SD05');
    expect(result).toContain('^DFR:LBL.ZPL');
  });

  it('matches the stored-template half of generateBatchZpl output', () => {
    const variables = [{ id: 'v1', name: 'sku', fnNumber: 1, defaultValue: 'DEF' }];
    const objects = [textObj('sku')];
    const dataset = { headers: ['sku'], rows: [['A1']] };
    const mapping = { bindings: { v1: 'sku' } };

    const stored = generateOdooStoredFormat(baseLabel, objects, variables);
    const batch = generateBatchZpl(baseLabel, objects, variables, dataset, mapping);

    // The batch output is the stored template followed by one recall block;
    // it must start with exactly the stored-only output (the two code paths
    // sharing one implementation, not duplicating the ^DF inject logic).
    expect(batch.startsWith(stored)).toBe(true);
  });
});
