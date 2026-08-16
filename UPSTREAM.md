# ZPLab (vendorizado)

- **URL:** https://github.com/u8array/ZPLab
- **Versión:** 0.3.2
- **Tag:** `v0.3.2`
- **Commit:** `5aaade14aee471b249ed11504f2bd489eb3b2249`
- **Fecha de incorporación:** 2026-08-13
- **Licencia:** MIT (ver `LICENSE` y `THIRD-PARTY-LICENSES.md`)

El árbol de `vendor/zplab/` parte del checkout de ese commit exacto,
excluyendo `.git`, y contiene únicamente los parches locales Odoo enumerados
abajo. No se copiaron `.npmrc`, tokens, cachés, `node_modules` ni credenciales.

## Verificar el punto de anclaje

```bash
git ls-remote --tags https://github.com/u8array/ZPLab v0.3.2
# 5aaade14aee471b249ed11504f2bd489eb3b2249	refs/tags/v0.3.2
```

## Toolchain upstream

- Node `>=24` (campo `engines` de `package.json`).
- pnpm `10.30.3` (campo `packageManager`, activable con Corepack).
- Workspace pnpm: raíz `vendor/zplab` + `packages/*` (`pnpm-workspace.yaml`).

## Parches locales Odoo

1. `vite.config.ts`: `base` condicional a `$ZPLAB_ODOO_BUILD`
   (`'./'` cuando vale `1`, `'/'` en caso contrario), para que el bundle
   funcione servido desde la acción web de Odoo bajo una ruta arbitraria.
2. `src/integrations/odooMode.ts`: modo Odoo con `postMessage`.
3. `src/integrations/odooBridgeProtocol.ts`: helpers puros del protocolo,
   origen, request IDs y clasificación de variables.
4. `src/integrations/odooBridge.tsx`: puente Odoo↔ZPLab.
5. `src/App.tsx` y `src/components/AppShell.tsx`: montaje y menú del bridge.
6. `packages/core/src/lib/odooStoredFormat.ts` y `zplGenerator.ts`: formato
   persistido con `^DFR:LBL.ZPL`.
7. `src/store/labelStore.ts`: `createJSONStorage` no-op para
   `localStorage` en modo Odoo.
8. `src/lib/menuModel.ts`: deshabilita New/Open en modo Odoo.
9. `src/hooks/useDesignFileActions.ts`: bloquea New/Open en modo Odoo.
10. Tests unitarios del bridge, formato persistido, menú y seam de `generateZPL`.
11. `src/integrations/odooBridge.tsx`: `mergeCatalogIntoVariables()`. Al reabrir
    un diseño ya guardado, el bridge cargaba sólo las variables persistidas y
    descartaba el catálogo que envía Odoo, de modo que un campo añadido al
    esquema después de dibujar la etiqueta no llegaba nunca al diseñador (el
    esquema sólo servía al crearla). Ahora el catálogo se fusiona: las
    variables existentes conservan identidad y `fnNumber` —el ZPL guardado ya
    referencia esos `^FN`— y sólo se añaden los nombres nuevos, tomando huecos
    libres con `nextFreeFnNumber`. Nunca se elimina ninguna: una variable ya
    colocada en el lienzo debe seguir resolviendo aunque salga del esquema.
    Abrir un diseño no lo marca como sucio.

    El `defaultValue`, en cambio, sí se refresca desde el catálogo. En modo
    Odoo es sólo la vista previa del diseñador: al imprimir, cada variable se
    resuelve por nombre contra el registro (`_zplab_resolve_values` en
    `label_template.py`) y el valor persistido no se lee jamás. Conservarlo
    congelaba los valores de muestra capturados al dibujar la etiqueta, así que
    una plantilla sin producto de muestra pintaba en blanco todos los objetos
    vinculados y el lienzo parecía tener sólo texto estático.

12. `src/integrations/odooBridge.tsx` y `odooBridgeProtocol.ts`: la fusión del
    parche 11 sólo añadía, nunca quitaba, así que bastaba abrir el diseñador
    una vez para dejar persistido el catálogo entero. Al pasar el catálogo a la
    ficha de la plantilla (18.0.6.0.0) eso se volvió un fallo visible: el
    esquema encogía pero el diseñador seguía ofreciendo las entradas
    retiradas, y la impresión —que recorre la lista persistida— reventaba en el
    primer campo ya no configurado. Ahora se descarta lo que no está ni en el
    catálogo ni dibujado en el lienzo; lo dibujado se conserva siempre, de modo
    que abrir una etiqueta existente nunca le quita un vínculo. El nuevo helper
    puro `variableNamesUsedByObjects()` calcula qué nombres usa el lienzo.
    El backend hace la misma poda contra las declaraciones `^FN` del formato
    (`zplab_payload._podar_variables_no_usadas`), que es la fuente honesta de
    lo que se imprime de verdad.

## Reconstruir el artefacto web

```bash
bash scripts/build_zplab_odoo.sh
```

El script fija `ZPLAB_ODOO_BUILD=1`, ejecuta `pnpm install --frozen-lockfile`,
`pnpm lint`, `pnpm test` y `pnpm build` dentro de `vendor/zplab`, y publica
`vendor/zplab/dist/` en `custom/myc_labels/static/lib/zplab/`.

## Actualizar a una versión posterior

1. Obtener el commit del nuevo tag con `git ls-remote --tags`.
2. Reemplazar el árbol conservando los parches locales de la lista anterior.
3. Actualizar versión, tag y commit completo en este documento.
4. Reconstruir con `scripts/build_zplab_odoo.sh` y versionar el artefacto.
