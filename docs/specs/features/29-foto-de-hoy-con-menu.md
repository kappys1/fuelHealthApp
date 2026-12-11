# F29 · Foto de Hoy con el menú del comedor
**Estado**: implementada (2026-12-10, DECISIONS #110) · AC 1–5 validados por Alex en móvil (2026-12-11), cerrada · aprobada (Alex, 2026-12-10, DECISIONS #109) · **Tamaño**: feature (pequeña; sin migración; toca `photoPrompt`, congelado)
**Fecha**: 2026-12-10 · **Origen**: uso real de Alex, al validar F28. **Segunda excepción
explícita a la congelación** (memoria «rediseño v3»): Alex la quiere aquí porque al corte le
queda bastante. En la app nueva viaja como enmienda de I4/X3 (`FuelBoard/docs/03-EQUIVALENCIAS.md`).

## Motivación (caso real)
Unos 3 días por semana Alex come en el comedor del trabajo, cuyo menú **declara los kcal y macros
de cada plato**. Hoy registra así: Añadir → Foto del plato, y después **transcribe a mano la tabla
del menú** en «Aclaraciones». Funciona, porque la aclaración manda sobre lo que se ve en la foto
(`photoPrompt`) y lo que no teclea se estima de la imagen, pero copiar una tabla que ya tiene
delante en papel es fricción pura (principio 3). Si la foto del menú hace de aclaración, la IA
**lee** en lugar de estimar (principio 2), igual que con una etiqueta (F14·B) o en el Chat (F28).

## Alcance
- En la capa **Foto** del sheet de Añadir (F-IA-1), debajo de la foto del plato, un botón
  opcional **«+ Foto del menú»**. Un solo hueco: el menú cabe en una foto (Alex, 2026-12-10).
  Miniatura con quitar. Sin `capture`, mismo pipeline en cliente (`processImage`, 1024 px).
- Los huecos van **etiquetados**: la app sabe cuál es el plato y cuál el menú. La IA no tiene
  que deducirlo (jerarquía dato > prompt; es el riesgo que anotó F28).
- `photoPrompt` gana una cláusula que solo se añade si hay menú: la segunda imagen es el menú o
  carta del comedor y **actúa como aclaración**. Para cada alimento del plato que aparezca en el
  menú, usa los valores **declarados** (leídos, no estimados) y su ración declarada en
  `gramos`. Lo que no aparezca, o lo que el menú no cuantifique, se estima de la foto como hoy.
  En `comentario`, la correspondencia que asume (plato ↔ línea del menú) y si la ración servida
  parece distinta de la declarada.
- Precedencia: **Aclaraciones (texto) > menú > foto**. La aclaración sigue existiendo y manda
  sobre todo.
- La revisión no cambia: filas con gramos editables que reescalan desde la base inmutable
  (`scaleMacros`), y nada se añade sin confirmar.
- Servidor: `/api/ai/photo` acepta `menu` opcional (`{ base64, mediaType }`), que se normaliza
  con `normalizeImageForModel` (HEIC, #108). Tope total del cuerpo por debajo de 4,5 MB, con
  error visible y su status.

## NO-alcance
- **No se guarda la foto del menú**: ni BD, ni Blob, ni export, ni logs. Solo se persiste, como
  hoy, la foto del plato.
- No es «varias fotos» genérico: un plato y un menú. Sin menú, el flujo es byte a byte el actual.
- No se toca el Chat (F28) ni la puerta F-IA-11 (etiqueta → producto), ni el volcado del día.
- No se guarda el menú como plan, opción ni producto.
- Sin cambios de modelo (`AI_MODEL_VISION`, thinking medium, 4096 tokens).

## Momento de uso
Comer en el trabajo y registrar (09 §1), desde Hoy → Añadir → Foto. Unas 3 veces por semana.

## Datos
Sin schema ni migración. Sin impacto en export/restore ni en `migrate:poc`.

## Flujo
Hoy → Añadir → Foto → foto del plato → **«+ Foto del menú»** (opcional) → aclaración opcional →
Analizar → filas con valores leídos y estimados → ajustar gramos → Añadir.

## IA
- Cambia `photoPrompt` (`src/server/ai/prompts.ts`): una cláusula condicional que solo se
  interpola si hay menú. Sin menú, la salida es **idéntica byte a byte** a la actual (test).
- Las partes `file` van en orden (plato, menú), seguidas del texto.
- Esquema `photoResultZ` sin cambios. La procedencia (leído o estimado) va en `comentario`; si
  en uso real hace falta marcarla por fila, se abre aparte.
- Re-validación obligatoria por tocar un prompt congelado (DECISIONS #70): los AC de F-IA-1 con
  foto sola, la etiqueta (F14·B) y **café ×3** (#65), porque toca estimación.
- Coste: una imagen más de 1024 px, unos pocos cientos de tokens, ~3 veces por semana.
  Despreciable.

## Impacto en Coach/Chat/Visita
Ninguno directo: la comida registrada entra como cualquier otra.

## AC
1. «+ Foto del menú» aparece tras elegir la foto del plato; se puede quitar y cambiar. 🖐
2. **Caso canónico · plato + menú con macros**: las filas de los platos del menú traen los
   kcal y macros declarados (no un rango inventado) y la ración declarada en gramos, y el
   comentario dice qué línea del menú asume. 🖐
3. **Caso canónico · un componente fuera del menú** (p. ej. pan o fruta no listados): se
   estima de la foto y lo demás se lee. 🖐
4. **Aclaración que contradice al menú**: manda la aclaración. 🖐
5. **Sin menú**: el prompt es byte a byte el actual (test) y el comportamiento, el de hoy
   (regresión de F-IA-1, etiqueta incluida). 🖐
6. Café ×3 dentro de lo esperado (#65).
7. La foto del menú no llega a BD, Blob, export ni logs (test). Solo se guarda la del plato.
8. El servidor rechaza un menú inválido y los cuerpos por encima del tope con error visible
   (tests Zod). La HEIC se acepta (#108).
9. `typecheck`, `test` y `build` en verde. El e2e `photo` sigue en verde y se amplía con el
   menú (IA mockeada).

## Riesgos / decisiones discutibles
1. **Tocar `photoPrompt`.** Es el prompt de la superficie más usada. Se mitiga con la cláusula
   condicional y el test byte a byte sin menú: el riesgo queda acotado a los turnos con menú.
2. **Un menú puede listar platos parecidos.** Por eso se pide declarar la correspondencia: si se
   equivoca de línea, Alex lo ve en la revisión y lo corrige con la aclaración.
3. **La ración del comedor no siempre es la declarada.** Los gramos son la palanca: se ajustan
   en la fila y reescalan desde lo declarado.
4. **Segunda excepción a la congelación.** Se justifica por el uso semanal, la ausencia de
   migración y que reaprovecha F28 y #108. La app nueva la porta con I4/X3.
