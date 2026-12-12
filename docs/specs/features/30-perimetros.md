# F30 · Perímetros corporales (configurables, por fuente)

**Estado**: **aprobada** (Alex, 2026-12-12, conversación del perfil personal) · **Tamaño**: feature pequeña (2 fases)
**Fecha**: 2026-12-12 · **Origen**: estudio del perfil personal (`analysis/perfil/`). Va **antes** del
primer superávit: sin perímetros no hay forma barata de ver si se gana músculo o grasa.
**Portar a FuelBoard**: sí — fila nueva en `FuelBoard/docs/03-EQUIVALENCIAS.md` al cerrar
(memoria: «myHealthPlanner acepta features nuevas», 2026-12-12).

## Motivación (caso real)

- **El hueco que salió del estudio (12-dic):** la única medida de composición es la MED de
  Regenera, **un punto al mes con margen de error**. Con ella se ve un goteo de músculo de
  −0,22 kg/mes que **no se puede confirmar ni descartar**. La báscula no sirve para esto: la
  Xiaomi marcaba 30 % de grasa cuando la MED decía 9,8 %.
- **El volumen está en camino** (Regenera lo decidirá). Alex, 12-dic: *«para saber si en
  superávit estamos haciéndolo bien y no estamos engordando de grasa, medirme el perímetro de
  la cintura y ver que no estamos subiendo más de la cuenta»*. Peso que sube con la cintura
  quieta = buena señal. La cintura es la alarma.
- **No todo el mundo mide igual.** Alex: *«hay otros que cada vez que van con su dietista les
  mide los perímetros… que la persona añada los perímetros que quiera»*. La lista de medidas
  no puede ir fija en el código.

## Alcance

### Fase 1 · Registrar y ver

- **Medidas configurables**: una lista de puntos de medida (nombre + orden + activo). Se
  **siembra** con **Cintura (ombligo) · Brazo (relajado, punto medio) · Muslo (punto medio)**,
  la propuesta del estudio. Se pueden añadir (p. ej. cadera, pecho, gemelo), renombrar,
  reordenar y desactivar. **Nunca se borra un punto con mediciones**: se desactiva, y su
  historial se queda.
- **Una sesión de medida** = `(fecha, fuente)` + un valor en cm por punto (con 1 decimal). Los
  puntos vacíos se quedan vacíos: no hace falta medirlo todo cada vez.
- **Fuente** ∈ {`propia`, `nutricionista`}. **Principio 5**: cada fuente se compara **solo
  consigo misma**. Nunca hay una diferencia «propia vs nutricionista».
- **Vive en Progreso → MED** (09 §2: MED es el sitio de la composición), como bloque
  «Perímetros» bajo las MED. Alta y edición en **bottom-sheet** (09 §6), con fecha libre
  (retroactiva, como la MED). Por defecto: fecha = hoy, fuente = la última usada.
- **Lectura**: para cada punto, el último valor y la diferencia con la **anterior de la misma
  fuente** (`actual − anterior`, mismo patrón que `analytics/medDeltas`). Una mini-serie por
  punto (Recharts, una línea por fuente, **sin doble eje**).
- **Color neutro** en las diferencias: que la cintura suba es mala señal en un déficit y
  esperable en un volumen. La app **no juzga** el signo: lo pone en contexto la F32.
- **Protocolo a la vista** (un texto bajo el formulario, una vez): por la mañana, en ayunas,
  después de pesarte, cada dos semanas, siempre en el mismo punto, dos tomas y la media.

### Fase 2 · Que el sistema lo conozca

- **Preparar visita (F-IA-7)**: los perímetros desde la visita anterior entran en el dato
  que se precalcula (diferencias por punto y fuente). Es una **línea de contexto**, no un
  cambio de prompt.
- **Chat**: último valor y diferencia por punto, **solo** cuando hay medición en los
  últimos 60 días (patrón *gated*: sin datos, el contexto queda byte-idéntico).
- **Export / restore** transportan las dos tablas.

## NO-alcance

- **% de grasa estimado a partir de perímetros** (fórmula de la Marina, etc.). Es otra fuente
  con su propio error, y competiría con la MED. Principio 1: una sola cifra manda.
- **Juicio automático** («estás engordando de grasa»). Eso es la F32, con el umbral que
  acuerde Regenera, no con uno inventado por nosotros.
- **Recordatorio cada 14 días**. Va en el Repaso de ayer (F31) como paso condicional, no
  como notificación nueva.
- **Fotos de progreso**. Se habló, pero Blob + privacidad + comparación es otra feature.
  Queda en HANDOFF §B3.

## Momento de uso

**Cada dos semanas**, por la mañana tras pesarse (09 §1). Y **el día de la visita** a
Regenera, si el nutricionista mide (fuente `nutricionista`). Es poco frecuente: cero
presencia en Hoy.

## Datos

**Migración aditiva** (0022), sin tocar tablas existentes:

- `body_measure_sites(id, name text, sort int, active boolean default true, created_at)`.
- `body_measurements(id, date date, source text check in ('propia','nutricionista'),
  site_id → body_measure_sites, value_cm real, note text null, created_at)`, único por
  `(date, source, site_id)`.
- Semilla idempotente de los tres puntos por defecto.
- **Export/restore** (`src/server/db/queries/backup.ts` + `backup.test.ts`): las dos tablas
  entran en el export y en el restore. **`migrate:poc`**: no aplica (el PoC no tenía
  perímetros).

## Flujo

Progreso → MED → bloque «Perímetros» → «Añadir medición» → sheet: fecha · fuente (dos
chips) · un stepper en cm por punto activo (precargado con el último valor de esa fuente) →
Guardar. Editar = tocar una sesión del historial → mismo sheet. Gestionar puntos = enlace
«Editar medidas» dentro del sheet (lista con renombrar/reordenar/desactivar/añadir).
Borrar una sesión pide confirmación (como la MED: los datos de composición son sagrados).

## IA

Sin prompt nuevo. La Fase 2 añade **líneas de contexto** precalculadas en servidor
(`server/ai/context.ts`), no redacción en `prompts.ts`. Jerarquía «dato > prompt».

## Impacto en Coach / Chat / Visita

- **Coach**: no (los perímetros no cambian el día).
- **Chat**: sí, con *gate* de 60 días (Fase 2).
- **Visita**: sí, diferencias por punto desde la visita anterior, por fuente (Fase 2).

## AC

1. 🖐 En Progreso → MED aparece «Perímetros» con Cintura, Brazo y Muslo ya creados.
2. 🖐 Añadir una medición propia de hoy cuesta < 30 s (tres steppers precargados con el último valor).
3. 🖐 Se puede añadir un punto nuevo (p. ej. «Cadera») y aparece en la siguiente medición.
4. Desactivar un punto con mediciones lo oculta del formulario pero conserva su historial (test).
5. Las diferencias se calculan **solo contra la anterior de la misma fuente**; nunca entre fuentes (test de la función pura).
6. 🖐 Las diferencias se muestran con color neutro, sin juzgar el signo.
7. Export → restore deja las dos tablas idénticas (test en `backup.test.ts`).
8. (Fase 2) Sin mediciones en los últimos 60 días, el contexto del Chat queda byte-idéntico al de antes de F30 (test).
9. (Fase 2) 🖐 «Preparar visita» menciona los cambios de perímetro desde la visita anterior.
10. Regresión: `pnpm typecheck && pnpm test` en verde; migración aplicada sin pérdidas.

## Riesgos / decisiones discutibles

- **Ubicación en MED y no en Tendencia**: los perímetros son composición, no tendencia de
  peso. Si se usan mucho, puede que merezcan su propio segmento. Se decide con uso real.
- **Tres puntos y no más**: cada punto extra es fricción cada dos semanas (principio 3). Los
  tres por defecto cubren la pregunta del volumen; el resto, si el usuario los añade.

## Fases

1. Registrar y ver (migración + sheet + bloque + función pura de diferencias + export/restore).
2. Contexto de IA (Visita + Chat *gated*).
