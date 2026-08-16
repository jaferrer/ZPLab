import { markerRe } from "@zplab/core/types/Variable";
import { walkObjects, type LabelObject } from "@zplab/core/types/Group";
import type { Variable } from "@zplab/core/types/Variable";
import type { ZplabSaveRequestVariable } from "./odooMode";

type OdooUsage = ZplabSaveRequestVariable["usage"];

/** The parent origin is stable for an Odoo iframe. Referrer is preferred when
 * the action is mounted below a reverse proxy; same-origin is the safe local
 * fallback for direct embeds and tests. */
export function getOdooParentOrigin(): string {
  if (typeof window === "undefined") return "";
  try {
    if (document.referrer) return new URL(document.referrer).origin;
  } catch {
    // Fall back to the current origin below.
  }
  return window.location.origin;
}

export function newOdooRequestId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function isContentObject(obj: LabelObject): obj is Exclude<LabelObject, { type: "group" }> {
  return obj.type !== "group" && typeof obj.props === "object" && obj.props !== null;
}

/** Names of the variables referenced by at least one object on the canvas. */
export function variableNamesUsedByObjects(
  objects: readonly LabelObject[],
): Set<string> {
  const used = new Set<string>();
  for (const obj of walkObjects(objects)) {
    if (!isContentObject(obj)) continue;
    const content = (obj.props as { content?: unknown }).content;
    if (typeof content !== "string") continue;
    for (const match of content.matchAll(markerRe())) {
      if (match[1]) used.add(match[1]);
    }
  }
  return used;
}

/** Map editor markers to the narrow dynamic usages accepted by the Odoo ORM.
 * A marker used in incompatible contexts is deliberately classified as text so
 * the backend validator rejects it instead of silently changing its semantics. */
export function variableUsageForObjects(
  objects: readonly LabelObject[],
  variables: readonly Variable[],
): ZplabSaveRequestVariable[] {
  const usage = new Map<string, OdooUsage>(variables.map((v) => [v.name, "text"]));
  for (const obj of walkObjects(objects)) {
    if (!isContentObject(obj)) continue;
    const content = (obj.props as { content?: unknown }).content;
    if (typeof content !== "string") continue;
    const nextUsage: OdooUsage =
      obj.type === "ean13" ? "ean13"
      : obj.type === "code128" ? "code128"
      : obj.type === "imagedb" ? "image"
      : "text";
    for (const match of content.matchAll(markerRe())) {
      const name = match[1];
      if (!name || !usage.has(name)) continue;
      const previous = usage.get(name) ?? "text";
      usage.set(name, previous === "text" ? nextUsage : previous === nextUsage ? previous : "text");
    }
  }
  return variables.map((variable) => ({
    name: variable.name,
    fnNumber: variable.fnNumber,
    defaultValue: variable.defaultValue,
    usage: usage.get(variable.name) ?? "text",
  }));
}
