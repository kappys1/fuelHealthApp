# F32 · Seguimiento del objetivo («antes y después» de cada fase)

**Estado**: **aprobada** (Alex, 2026-12-12, conversación del perfil personal) · **Tamaño**: feature (1 fase + umbral opcional)
**Fecha**: 2026-12-12 · **Origen**: estudio del perfil personal (`analysis/perfil/`, 12-dic).
**Depende de**: F30 (perímetros). Se implementa **después** de F30.
**Portar a FuelBoard**: sí — fila nueva en `FuelBoard/docs/03-EQUIVALENCIAS.md` al cerrar.

## Motivación (caso real)

- **El primer superávit se hará «poco a poco»** (Alex, 12-dic), siguiendo a Regenera. La
  pregunta será *«¿lo estamos haciendo bien o empezamos a engordar de grasa?»*, y Alex quiere
  **«poder cortar antes de empezar a hacerlo mal»**.
- **Hoy no hay un punto cero.** Los datos existen (MED, peso, marcas y pronto perímetros),
  pero nada los compara **desde el día en que empezó la fase**. El estudio del 12-dic tuvo que
  elegir el punto de partida a mano («desde el 8 de julio»).
- **El punto cero ya existe en los datos.** `athleteProfile.objetivos[]` guarda cada objetivo
  con su fecha `desde` (principio 9: el objetivo es un estado con fecha y su historial es dato).
  Hoy hay uno: *recomposición… definición para verano*, desde el 2026-05-01. Cuando empiece el
  volumen habrá uno nuevo, y esa fecha **es** el «antes».

## Alcance

- **Bloque «Desde que empezó tu objetivo»** en **Progreso → Tendencia**, para el objetivo
  vigente. Para cada medida, **punto de partida vs ahora** y su ritmo:

  | Medida | Partida | Ahora |
  |---|---|---|
  | Peso | media de 7 días en `desde` | media de 7 días hoy |
  | Cintura / brazo / muslo (F30) | medición propia más cercana a `desde` (±10 días) | la última |
  | Grasa y músculo (MED) | MED más cercana a `desde` (±21 días) | la última |
  | Marcas | valor de cada marca más cercano a `desde` | el último, **solo** para las marcas con registro en ambos lados |

- **Ritmos** en lenguaje claro: kg/semana de peso y **cm de cintura por kg ganado o perdido**.
  Es la cifra del volumen: si sube el peso y la cintura casi no, se gana sobre todo masa magra.
- **Honestidad del punto de partida**: si una medida no tiene valor cerca de `desde`, el bloque
  lo dice («sin medición de partida») en vez de usar la más antigua disponible. El punto cero
  bien tomado es el sentido de la feature.
- **Aviso «toma tu foto de partida»**: al crear un objetivo nuevo, el sheet de confirmación
  recuerda medir perímetros y pedir MED en los próximos días. Una vez, no persistente.
- **Umbral acordado con el nutricionista (opcional)**: en el objetivo se puede guardar **un**
  límite, p. ej. «cintura +2 cm». Si se supera, el bloque lo muestra con la frase fija
  **«Has superado el límite que acordaste: coméntalo con Regenera»**. Sin umbral, la app no
  juzga. **El umbral nunca lo propone la app** (principio 8).
- Funciones puras y testeadas en `server/analytics/` (`objectiveProgress`). Ni una fórmula en
  componentes.

## NO-alcance

- **Umbrales por defecto** («más de X cm es malo»). No hay una cifra universal y no la vamos a
  inventar. El límite es una conversación con Regenera, y la app solo la recuerda.
- **Recomendaciones** («baja 200 kcal»). Principio 8.
- **Comparar objetivos anteriores entre sí** (histórico de fases). Primero que exista una fase
  medida de principio a fin; después se ve si merece una vista.
- **El perfil semanal/mensual dentro de la app.** Es otra feature (HANDOFF §B3), con más datos.

## Momento de uso

**Semanal o tras cada medición** (09 §1, «revisión de tendencia»). Cero presencia en Hoy.

## Datos

- **Sin migración.** `athleteProfile` es un `setting` JSON. Se añade a cada objetivo un campo
  opcional `limite: { medida: string, delta: number, unidad: 'cm' | 'kg' } | null`, validado
  con Zod y retrocompatible (los objetivos sin el campo siguen siendo válidos).
- Lee: `days`/`health_metrics` (peso), `body_measurements` (F30), `med_measurements`,
  `mark_entries`.
- **Export/restore**: el `setting` ya viaja entero; test de que el campo nuevo sobrevive.

## Flujo

Progreso → Tendencia → bloque «Desde que empezó tu objetivo» (debajo del gráfico principal).
Editar el umbral = desde el editor de objetivos del perfil (Ajustes), un campo opcional.

## IA

Sin prompt nuevo. **Visita**: el bloque precalculado entra como dato (es exactamente lo que se
lleva a la consulta). **Chat**: una línea con partida → ahora del objetivo vigente, *gated* a que
exista al menos una medida con partida.

## Impacto en Coach / Chat / Visita

- Coach: no.
- Chat: línea *gated* (arriba).
- Visita: sí, es su caso de uso principal.

## AC

1. 🖐 Con el objetivo vigente (desde 2026-05-01), Tendencia muestra peso de partida vs ahora y MED de partida vs la última.
2. Una medida sin valor a menos de ±10 días (perímetros) o ±21 días (MED) de `desde` se muestra como «sin medición de partida» (test).
3. «cm de cintura por kg» se calcula solo con partida y final de la **misma fuente** (test).
4. Las marcas solo se comparan si tienen registro en ambos lados (test).
5. 🖐 Crear un objetivo nuevo muestra una vez el recordatorio de tomar la foto de partida.
6. Con umbral guardado y superado, aparece la frase fija; sin umbral no aparece ningún juicio (test).
7. Objetivos antiguos sin `limite` siguen validando (test de Zod).
8. Regresión: `pnpm typecheck && pnpm test` en verde.

## Riesgos / decisiones discutibles

- **El objetivo como ancla depende de que Alex cree un objetivo nuevo al cambiar de fase.** Si
  se olvida, el «antes» es el objetivo viejo. Mitigación: el recordatorio del Coach/Visita
  cuando cambie la pauta de kcal y el objetivo siga siendo el anterior. Si molesta, se quita.
- **Ventanas de ±10 y ±21 días**: elegidas por la frecuencia real (perímetros cada 14 días, MED
  cada ~30). Son discutibles, pero tienen que ser fijas y declaradas (lección de F22:
  «auditoría de relojes»).
