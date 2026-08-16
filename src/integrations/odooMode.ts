/**
 * Odoo embed detection + postMessage protocol constants. Isolated in its own
 * module (no store/component imports) so both the bridge component and the
 * message-type definitions can depend on it without a cycle.
 */

/** Shared postMessage channel name; every ZPLab<->Odoo message carries this. */
export const ODOO_CHANNEL = "myc_labels.zplab";

/** Bumped only on a breaking wire-format change. */
export const ODOO_PROTOCOL = 1;

/** True only when the app is loaded as `?embed=odoo` (the Odoo OWL iframe).
 *  Guards every Odoo-only code path (bridge mount, localStorage no-op, file
 *  menu gating) so the standalone app is unaffected outside this query param. */
export function isOdooMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("embed") === "odoo";
}

/** Common envelope every message on the channel carries, regardless of
 *  direction. `requestId` correlates a save request with its ok/error
 *  response; other message types set it to a fresh id for traceability. */
export interface OdooMessageEnvelope {
  channel: typeof ODOO_CHANNEL;
  protocol: typeof ODOO_PROTOCOL;
  requestId: string;
}

/** A product-field or prompt variable the Odoo side offers for binding.
 *  `key` is the raw catalog/prompt key (without the `odoo.field.`/`odoo.prompt.`
 *  prefix); `name` is the full canonical variable name ZPLab stores. */
export interface OdooVariableCatalogEntry {
  name: string;
  label: string;
  defaultValue: string;
  kind: "field" | "prompt" | "image";
  key: string;
}

/** Minimal blank-design seed: single page, fixed 8 dpmm per plan 3.4. */
export interface OdooBlankDesign {
  widthMm: number;
  heightMm: number;
  dpmm: number;
}

// ── Hijo ZPLab -> padre Odoo ────────────────────────────────────────────────

export interface ZplabReadyMessage extends OdooMessageEnvelope {
  type: "ZPLAB_READY";
}

/** One entry per Odoo variable actually referenced by an exported object;
 *  `usage` narrows to the symbologies the Odoo backend accepts dynamic
 *  binding for (plan 3.4: text, EAN-13, plain Code 128). */
export interface ZplabSaveRequestVariable {
  name: string;
  fnNumber: number;
  defaultValue: string;
  usage: "text" | "ean13" | "code128" | "image";
}

export interface ZplabSaveRequestMessage extends OdooMessageEnvelope {
  type: "ZPLAB_SAVE_REQUEST";
  templateId: number;
  expectedRevision: number;
  designJson: string;
  formatZpl: string;
  variables: ZplabSaveRequestVariable[];
  schemaVersion: number;
  appVersion: string;
  widthMm: number;
  heightMm: number;
  dpmm: number;
}

export interface ZplabDirtyChangedMessage extends OdooMessageEnvelope {
  type: "ZPLAB_DIRTY_CHANGED";
  dirty: boolean;
}

export interface ZplabErrorMessage extends OdooMessageEnvelope {
  type: "ZPLAB_ERROR";
  message: string;
}

export type ZplabToOdooMessage =
  | ZplabReadyMessage
  | ZplabSaveRequestMessage
  | ZplabDirtyChangedMessage
  | ZplabErrorMessage;

// ── Padre Odoo -> hijo ZPLab ────────────────────────────────────────────────

export interface OdooInitMessage extends OdooMessageEnvelope {
  type: "ODOO_INIT";
  templateId: number;
  revision: number;
  designJson: string | null;
  blankDesign: OdooBlankDesign;
  variableCatalog: OdooVariableCatalogEntry[];
}

export interface OdooRequestSaveMessage extends OdooMessageEnvelope {
  type: "ODOO_REQUEST_SAVE";
}

export interface OdooSaveOkMessage extends OdooMessageEnvelope {
  type: "ODOO_SAVE_OK";
  revision: number;
  designJson: string;
}

export interface OdooSaveErrorMessage extends OdooMessageEnvelope {
  type: "ODOO_SAVE_ERROR";
  message: string;
}

export interface OdooReloadMessage extends OdooMessageEnvelope {
  type: "ODOO_RELOAD";
}

export type OdooToZplabMessage =
  | OdooInitMessage
  | OdooRequestSaveMessage
  | OdooSaveOkMessage
  | OdooSaveErrorMessage
  | OdooReloadMessage;

export type OdooChannelMessage = ZplabToOdooMessage | OdooToZplabMessage;

/** Structural validation of the shared envelope on an unknown postMessage
 *  payload. Origin/window checks are the caller's responsibility (they need
 *  the MessageEvent, not just `data`); this only confirms the payload speaks
 *  our channel/protocol/type grammar before a caller narrows further. */
export function isOdooChannelMessage(data: unknown): data is OdooChannelMessage {
  if (typeof data !== "object" || data === null) return false;
  const m = data as Record<string, unknown>;
  return (
    m.channel === ODOO_CHANNEL &&
    m.protocol === ODOO_PROTOCOL &&
    typeof m.type === "string" &&
    typeof m.requestId === "string"
  );
}
