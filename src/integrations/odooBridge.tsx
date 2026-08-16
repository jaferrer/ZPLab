import { useEffect, useRef } from "react";
import {
  CURRENT_DESIGN_SCHEMA_VERSION,
  parseDesignFile,
  serializeDesign,
} from "@zplab/core/lib/designFile";
import { generateOdooStoredFormat } from "@zplab/core/lib/odooStoredFormat";
import { nextFreeFnNumber, type Variable } from "@zplab/core/types/Variable";
import { currentObjects, currentPageLabel, useLabelStore, type LabelState } from "../store/labelStore";
import {
  isOdooMode,
  isOdooChannelMessage,
  ODOO_CHANNEL,
  ODOO_PROTOCOL,
  type OdooChannelMessage,
  type OdooInitMessage,
  type OdooVariableCatalogEntry,
  type OdooSaveOkMessage,
  type OdooSaveErrorMessage,
  type OdooBlankDesign,
  type ZplabSaveRequestMessage,
} from "./odooMode";
import {
  getOdooParentOrigin,
  newOdooRequestId,
  variableNamesUsedByObjects,
  variableUsageForObjects,
} from "./odooBridgeProtocol";

const SAVE_DEBOUNCE_MS = 250;

declare const __APP_VERSION__: string;
const ODOO_APP_VERSION = typeof __APP_VERSION__ === "undefined" ? "0.3.2" : __APP_VERSION__;

function variablesFromCatalog(catalog: readonly OdooVariableCatalogEntry[]): Variable[] {
  const usedNames = new Set<string>();
  const usedIds = new Set<string>();
  const result: Variable[] = [];
  for (const [index, entry] of catalog.slice(0, 99).entries()) {
    if (!entry.name || usedNames.has(entry.name)) continue;
    const idBase = `odoo:${entry.kind}:${entry.key}`;
    let id = idBase;
    let suffix = 2;
    while (usedIds.has(id)) id = `${idBase}:${suffix++}`;
    usedNames.add(entry.name);
    usedIds.add(id);
    result.push({
      id,
      name: entry.name,
      fnNumber: index + 1,
      defaultValue: entry.defaultValue,
    });
  }
  return result;
}

/** Merge the Odoo catalog into the variables of a design that already exists.
 *
 *  Odoo is the data source in embedded mode, and its schema keeps growing after
 *  the label was first drawn. Loading only the stored variables froze the
 *  catalog at the moment of creation: a field added later never reached the
 *  designer, so the schema was only usable while creating a label.
 *
 *  Existing variables keep their identity and `fnNumber` because the stored
 *  `^FN` slots are already referenced by the saved ZPL.
 *
 *  Variables that are neither offered by the catalog nor placed on the canvas
 *  are dropped. The merge used to be purely additive, so one visit to the
 *  designer persisted the whole catalog for good: the schema shrank but the
 *  designer kept offering the old entries, and printing (which walks the
 *  persisted list) failed on the first field no longer configured. What is on
 *  the canvas is always kept, even if it left the schema, so an existing label
 *  never loses a binding just by being opened.
 *
 *  `defaultValue`, in contrast, IS refreshed from the catalog. In embedded mode
 *  it is only the designer's preview: printing resolves every variable by name
 *  against the Odoo record (`_zplab_resolve_values`) and never reads the stored
 *  value. Keeping the persisted copy froze the sample values captured when the
 *  label was drawn — with no sample product back then, every bound object drew
 *  blank and the canvas looked like it had only static text. */
function mergeCatalogIntoVariables(
  stored: readonly Variable[],
  catalog: readonly OdooVariableCatalogEntry[],
  usedOnCanvas: ReadonlySet<string>,
): Variable[] {
  const fromCatalog = new Map(catalog.map((entry) => [entry.name, entry]));
  const kept = stored.filter(
    (variable) => fromCatalog.has(variable.name) || usedOnCanvas.has(variable.name),
  );
  const merged = kept.map((variable) => {
    const entry = fromCatalog.get(variable.name);
    return entry ? { ...variable, defaultValue: entry.defaultValue } : variable;
  });
  const usedNames = new Set(kept.map((variable) => variable.name));
  const usedIds = new Set(kept.map((variable) => variable.id));
  const usedFnNumbers = kept.map((variable) => variable.fnNumber);

  for (const entry of catalog) {
    if (!entry.name || usedNames.has(entry.name)) continue;
    const fnNumber = nextFreeFnNumber(usedFnNumbers);
    if (fnNumber === null) break; // all 99 ^FN slots taken
    const idBase = `odoo:${entry.kind}:${entry.key}`;
    let id = idBase;
    let suffix = 2;
    while (usedIds.has(id)) id = `${idBase}:${suffix++}`;
    usedNames.add(entry.name);
    usedIds.add(id);
    usedFnNumbers.push(fnNumber);
    merged.push({ id, name: entry.name, fnNumber, defaultValue: entry.defaultValue });
  }
  return merged;
}

function validBlankDesign(blank: OdooBlankDesign): boolean {
  return Number.isFinite(blank.widthMm) && blank.widthMm > 0
    && Number.isFinite(blank.heightMm) && blank.heightMm > 0
    && blank.dpmm === 8;
}

function designSnapshot(state: LabelState, templateId: number, revision: number): ZplabSaveRequestMessage {
  const objects = currentObjects(state);
  const page = currentPageLabel(state);
  const designJson = serializeDesign(state.label, state.pages, state.variables, state.columnMapping, state.dataSourceRef);
  return {
    channel: ODOO_CHANNEL,
    protocol: ODOO_PROTOCOL,
    type: "ZPLAB_SAVE_REQUEST",
    requestId: newOdooRequestId(),
    templateId,
    expectedRevision: revision,
    designJson,
    formatZpl: generateOdooStoredFormat(page, objects, state.variables),
    variables: variableUsageForObjects(objects, state.variables),
    schemaVersion: CURRENT_DESIGN_SCHEMA_VERSION,
    appVersion: ODOO_APP_VERSION,
    widthMm: page.widthMm,
    heightMm: page.heightMm,
    dpmm: page.dpmm,
  };
}

function OdooBridgeRuntime(): null {
  const templateIdRef = useRef(0);
  const revisionRef = useRef(0);
  const initializedRef = useRef(false);
  const lastSavedDesignJsonRef = useRef("");
  const lastDirtyRef = useRef<boolean | null>(null);
  const dirtyTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{
    requestId: string;
    resolve: (revision: number) => void;
    reject: (error: Error) => void;
  } | null>(null);
  const savePromiseRef = useRef<Promise<number> | null>(null);

  useEffect(() => {
    const parent = window.parent;
    const parentOrigin = getOdooParentOrigin();
    const post = (message: OdooChannelMessage): void => {
      parent.postMessage(message, parentOrigin);
    };
    const postError = (message: string, requestId = newOdooRequestId()): void => {
      post({ channel: ODOO_CHANNEL, protocol: ODOO_PROTOCOL, type: "ZPLAB_ERROR", requestId, message });
    };
    const postReady = (): void => {
      post({ channel: ODOO_CHANNEL, protocol: ODOO_PROTOCOL, type: "ZPLAB_READY", requestId: newOdooRequestId() });
    };
    const postDirty = (): void => {
      if (!initializedRef.current) return;
      const state = useLabelStore.getState();
      const serialized = serializeDesign(state.label, state.pages, state.variables, state.columnMapping, state.dataSourceRef);
      const dirty = serialized !== lastSavedDesignJsonRef.current;
      if (dirty === lastDirtyRef.current) return;
      lastDirtyRef.current = dirty;
      post({ channel: ODOO_CHANNEL, protocol: ODOO_PROTOCOL, type: "ZPLAB_DIRTY_CHANGED", requestId: newOdooRequestId(), dirty });
    };
    const scheduleDirty = (): void => {
      if (dirtyTimerRef.current !== null) window.clearTimeout(dirtyTimerRef.current);
      // Publish the dirty transition synchronously. Odoo can call its
      // beforeLeave hook immediately after an editor mutation, before a
      // debounce timer gets a chance to run. The delayed pass still catches
      // the transition back to clean after a save or undo.
      postDirty();
      dirtyTimerRef.current = window.setTimeout(() => {
        dirtyTimerRef.current = null;
        postDirty();
      }, SAVE_DEBOUNCE_MS);
    };
    const requestSave = (): Promise<number> => {
      if (savePromiseRef.current) return savePromiseRef.current;
      if (!initializedRef.current) {
        const error = new Error("ZPLab is not initialized by Odoo");
        postError(error.message);
        return Promise.reject(error);
      }
      const snapshot = designSnapshot(useLabelStore.getState(), templateIdRef.current, revisionRef.current);
      const promise = new Promise<number>((resolve, reject) => {
        pendingSaveRef.current = { requestId: snapshot.requestId, resolve, reject };
        post(snapshot);
      });
      savePromiseRef.current = promise;
      return promise;
    };
    const onMessage = (event: MessageEvent<unknown>): void => {
      if (event.source !== parent || event.origin !== parentOrigin || !isOdooChannelMessage(event.data)) return;
      const message = event.data;
      switch (message.type) {
        case "ODOO_INIT": {
          const init = message as OdooInitMessage;
          if (!Number.isInteger(init.templateId) || !Number.isInteger(init.revision) || !validBlankDesign(init.blankDesign)) {
            postError("Invalid ODOO_INIT payload", init.requestId);
            return;
          }
          try {
            const parsed = init.designJson === null ? null : parseDesignFile(init.designJson);
            if (parsed && !parsed.ok) throw new Error("Stored design JSON is invalid");
            const state = useLabelStore.getState();
            if (parsed) {
              state.loadDesign(
                parsed.value.label,
                parsed.value.pages,
                mergeCatalogIntoVariables(
                  parsed.value.variables,
                  init.variableCatalog,
                  variableNamesUsedByObjects(
                    parsed.value.pages.flatMap((page) => page.objects),
                  ),
                ),
                parsed.value.columnMapping,
                parsed.value.dataSource,
              );
            } else {
              state.loadDesign(
                { widthMm: init.blankDesign.widthMm, heightMm: init.blankDesign.heightMm, dpmm: init.blankDesign.dpmm },
                [{ objects: [] }],
                variablesFromCatalog(init.variableCatalog),
              );
            }
            const loaded = useLabelStore.getState();
            templateIdRef.current = init.templateId;
            revisionRef.current = init.revision;
            initializedRef.current = true;
            lastSavedDesignJsonRef.current = serializeDesign(loaded.label, loaded.pages, loaded.variables, loaded.columnMapping, loaded.dataSourceRef);
            lastDirtyRef.current = null;
            postDirty();
          } catch (error) {
            initializedRef.current = false;
            postError(error instanceof Error ? error.message : "Could not load ODOO_INIT", init.requestId);
          }
          return;
        }
        case "ODOO_REQUEST_SAVE":
          void requestSave().catch(() => undefined);
          return;
        case "ODOO_SAVE_OK": {
          const ok = message as OdooSaveOkMessage;
          const pending = pendingSaveRef.current;
          if (!pending || pending.requestId !== ok.requestId) return;
          revisionRef.current = ok.revision;
          lastSavedDesignJsonRef.current = ok.designJson;
          lastDirtyRef.current = null;
          pendingSaveRef.current = null;
          savePromiseRef.current = null;
          pending.resolve(ok.revision);
          postDirty();
          return;
        }
        case "ODOO_SAVE_ERROR": {
          const failure = message as OdooSaveErrorMessage;
          const pending = pendingSaveRef.current;
          if (!pending || pending.requestId !== failure.requestId) return;
          pendingSaveRef.current = null;
          savePromiseRef.current = null;
          const error = new Error(failure.message);
          pending.reject(error);
          postError(error.message, failure.requestId);
          return;
        }
        case "ODOO_RELOAD":
          initializedRef.current = false;
          lastSavedDesignJsonRef.current = "";
          lastDirtyRef.current = null;
          postReady();
          return;
        default:
          return;
      }
    };

    const unsubscribe = useLabelStore.subscribe(() => scheduleDirty());
    window.addEventListener("message", onMessage);
    postReady();
    return () => {
      unsubscribe();
      window.removeEventListener("message", onMessage);
      if (dirtyTimerRef.current !== null) window.clearTimeout(dirtyTimerRef.current);
      const pending = pendingSaveRef.current;
      if (pending) pending.reject(new Error("ZPLab bridge unmounted"));
      pendingSaveRef.current = null;
      savePromiseRef.current = null;
    };
  }, []);

  return null;
}

/** Mounts only inside an iframe explicitly opened by the Odoo action. */
export function OdooBridge() {
  if (!isOdooMode() || typeof window === "undefined" || window.parent === window) return null;
  return <OdooBridgeRuntime />;
}
