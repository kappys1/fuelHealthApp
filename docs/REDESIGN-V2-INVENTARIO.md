# Rediseño v2 · Inventario funcional completo (happy path + wrong path)

> Levantado leyendo el código de `main` (2026-09-11) y contrastado con **65 días de uso real**
> en Neon (8-jul → 10-sep). Es la **lista de aceptación** del rediseño: nada de aquí puede
> desaparecer sin una decisión explícita. Cada entrada lleva `H:` (happy path) y `W:` (wrong
> paths / estados degradados) tal y como están implementados hoy.
>
> Fuente: `src/app/**`, `src/components/**`, `src/server/**`.

---

## 0 · Mapa de superficies

| Superficie | Ruta | Segmentos |
|---|---|---|
| Login | `/login` | — |
| Hoy | `/hoy?date=` | — (11 bloques apilados) |
| Plan | `/plan?tab=` | Dieta · Entrenamientos |
| Progreso | `/progreso?tab=` | Tendencia · MED · Historial |
| Chat | `/chat?thread=` | Lista · Hilo |
| Ajustes | `/ajustes` | Atleta · Preferencias · Salud y datos · Entrenamiento · Cuenta |
| Offline | `/offline` | — |

**56 API routes**, **13 endpoints de IA**, **19 tablas**, **22 migraciones**, **68 componentes**, **50 módulos de servidor**, **35 módulos de dominio**.

---

## A · Shell, sesión y plataforma

**A1 · Login (usuario único)**
`POST /api/auth/login` · iron-session + argon2.
- H: password → cookie httpOnly → redirect a `/hoy`.
- W: password incorrecta → error en formulario. Sin sesión, el proxy redirige todo a `/login` salvo `/api/auth/*` y `/api/health/ingest`.

**A2 · Logout** — server action en Ajustes → `session.destroy()` → `/login`.

**A3 · Navegación inferior fija** — 4 pestañas `Hoy · Plan · Progreso · Chat`, `safe-area-inset-bottom`, estado activo. Ajustes vive en el header (no en la nav).

**A4 · Tema claro/oscuro/sistema** — `next-themes`, persistente, contraste AA verificado en ambos (`pnpm audit:contrast` es gate de tests).

**A5 · PWA (Serwist)** — manifest + service worker + precache.
- H: instalable; shortcuts del manifest («Peso de hoy» → `/hoy?checkin=weight`, «Añadir» → `/hoy?add=1`).
- W: sin red → ruta `/offline` con orientación y reintento.

**A6 · Share target (iOS «Compartir → Fuelboard»)**
- H: la imagen aterriza en `caches['fuelboard-shared']` → `/hoy?share=1` abre el add-sheet en capa Foto con la imagen cargada.
- W: si la caché no tiene la imagen → abre el sheet igualmente + toast «No se encontró la imagen compartida. Puedes elegirla de nuevo.»; si `caches` falla → toast equivalente.

**A7 · Cola offline (IndexedDB `idb`)**
- H: toda mutación de Hoy se encola con `clientMutationId`+`index`; al volver la red se reproduce una sola vez (unique constraint hace el replay idempotente) → toast de resumen.
- W: estados reactivos visibles en Hoy — `Sin conexión · se enviarán automáticamente al volver`, `Sincronizando cambios`, `Sincronización pendiente`, `Procesando…`, con acciones **Reintentar** y **Descartar cambio**. Fallo parcial: «No se borró nada de la cola. Puedes reintentar ahora.»
- W: los botones de IA se deshabilitan sin conexión con copy explícito («Sin conexión: la estimación por IA no está disponible»).

**A8 · Título de documento dinámico** — en Hoy el `<title>` es `1.240 / 1.800 · Fuelboard`.

**A9 · Export / restore** (ver L5) y **A10 · endpoint de ingesta** (ver N1) son las dos puertas de datos.

---

## B · Hoy (`/hoy`)

Orden actual de arriba abajo: cabecera → Coach → cola offline → línea de estado → FuelGauge → (repostaje) → comidas → contexto del día → entrenamiento → baseline → reloj → FAB. **11 bloques.**

**B1 · Cabecera de día**
- H: `‹ Hoy · 11 sep ›`; tap en la fecha abre `<input type=date>`; racha (`N días 🔥`) a la derecha.
- W: el día siguiente se deshabilita al llegar a hoy; `max=today` en el picker. **El futuro no es navegable por diseño** (09 §6) — por eso F23 existe como pendiente.

**B2 · Tarjeta de saludo del Coach (`CoachGreetingCard`)**
- H: muestra la lectura **cacheada** (texto + timestamp). Tap → abre el `CoachSheet`. Icono de refrescar explícito.
- W: **nunca genera en el load de página** (regla dura). Sin lectura → estado vacío. Cacheada obsoleta → se marca. Offline → aviso.

**B3 · Línea de estado del día** — una sola acción contextual por franja horaria:
- `<12 h` y sin peso → «Falta el peso de hoy» → check-in matinal.
- `12–21 h` y sin `comida` → «Sin registro de la comida» → add-sheet.
- `≥21 h` y día sin cerrar → «Cierra el día: ¿hinchazón y notas?» → check-in de cierre.
- H: desaparece cuando el día está al día. W: solo se pinta viendo HOY (en días pasados no aparece).

**B4 · FuelGauge**
- H: anillos kcal/proteína/hidratos + barra de grasa, cada uno `consumido / objetivo`; barra segmentada de distribución por comida; línea «Faltan N kcal · N g prot · N g hidr · N g grasa» o «Objetivos cubiertos».
- W: sin dieta activa → «Configura una dieta en Plan para comparar el registro con una pauta.»
- W: fase especial (carga/competición/recuperación) → variante informativa azul: «Superar el objetivo es esperado en esta fase; no cuenta como desviación.»
- W: comida marcada flexible → tono neutro, «Incluye {momento} flexible · total estimado · ±N kcal»; flexible prevista (momento vacío marcado) → línea «Cena flexible prevista».

**B5 · Fila de repostaje de competición** — solo con `phase='competicion'`: chips de 1 toque (Plátano · Zumo 200 ml · Bebida deportiva 500 ml) sobre el timeline.

**B6 · Timeline de comidas**
- H: secciones Almuerzo/Comida/Merienda/Cena/Extra; cabecera expandible con subtotal kcal; dentro, cada entrada; pie `＋ Añadir a {Comida}`; CTA en momento vacío.
- H: chip `Flexible` / `Flexible prevista` en la fila colapsada; acción `Marcar como flexible` en el panel expandido.
- W: fase especial → no se puede crear marcador flexible y prevalece sobre uno existente.
- W: sin entradas → «Sin registros».

**B7 · Fila de entrada (`MealRow`)**
- H: miniatura de foto (tap → visor), nombre, cantidad con su unidad `g|ml|ud`, macros compactas.
- H: tap → sheet **Editar entrada**: descripción, momento (mover a otra comida), cantidad con stepper que reescala desde base, 4 macros.
- H: acciones por entrada — **Duplicar** (idéntico, conserva base/gramos/foto), **Duplicar a hoy** (desde un día pasado), **Guardar en Mis productos** (con toast → «Editar» abre el catálogo), **Borrar**.
- W: borrar es optimista con toast **Deshacer** (nunca diálogo de confirmación).
- W: entrada con gramos pero sin base → `effectiveBase` deriva la base de las macros actuales y la persiste al guardar («sanado»). Entrada sin gramos → no escalable (fuera de alcance por decisión).
- W: fallo de red → revert optimista + toast «No se pudo guardar / borrar».

**B8 · Menú «⋯» del timeline (`QuickAddMenu`)**
- H: **Copiar ayer** (n entradas), **Plantillas** (guardar el día como plantilla con nombre, aplicar, borrar).
- W: copiar ayer sin entradas ayer → mensaje; aplicar plantilla → toast «Añadidas N entradas de la plantilla».
- **Dato de uso: 0 plantillas creadas en 65 días.**

**B9 · Contexto del día (`DailyChecks`)**
- H: selector de **hinchazón** en 4 botones (Ninguna/Leve/Moderada/Alta) que edita el último marcador o crea uno con la hora actual; `＋` abre el sheet de marcador con hora editable.
- H: **Agua** con chips `+250 ml / +500 ml / + Botella (750)` y total en litros.
- H: fila «Peso, composición y notas» → sheet **Datos del día** (peso, % grasa, agua, notas).
- H: en HOY, botón «Revisar check-in».
- W: en un día pasado, elegir hinchazón sin marcador previo abre el sheet pidiendo la hora (no inventa timestamp).
- W: precedencia Health > manual en peso/agua/% grasa vía `effectiveHealthMetric`.

**B10 · Sheet de marcador de hinchazón** — severidad + hora (`time`, requerido) + guardar / eliminar. W: hora vacía deshabilita guardar; unique `(date, occurred_at)` impide duplicar hora.

**B11 · Entrenamiento del día**
- H: tarjeta con nombre de sesión, tipo · duración · fase, kcal activas del reloj. Tap → sheet: selector de **Sesión** (sesiones reales de la semana + genéricas + libre), selector de **Fase** con sugerencia encadenada (Carga→Competición→Recuperación→Normal), «Ver sesión», «Analizar WOD pegado».
- H: **Ficha de sesión** (`TrainingSessionDetail`) con bloques legibles, programa/etiqueta/origen.
- H: **Adaptar sesión** (F26): motivo prerrellenado con la zona de la lesión vigente → ✨ genera la adaptada (texto plano, editable) → guardar en `days.adapted_session`. La ficha muestra **adaptada arriba + planificada abajo marcada «DEL PLAN»**. «Reformatear con IA» disponible.
- W: pisar una adaptada existente → toast con **Deshacer** y guarda anti-pisotón. Guardar vacío la retira.
- W: sin `training_sessions.contenido` no se puede generar (`canGenerate=false`).
- W: analizar WOD → crea o **sustituye** la sesión canónica del día con undo.

**B12 · Baseline personal** — 4 tarjetas (HRV · FC reposo · Sueño · Pasos) con valor crudo y **Δ vs media 30 d**.
- W: sueño `<= 0` → «importación no fiable» con icono de aviso; sin dato actual → «sin dato actual»; sin histórico → «sin media 30d».

**B13 · Contexto del reloj** — «Balance del día · orientativo ±25 %», desglose de ingesta/basal/activo, y «Última sincronización hace X ✓/⚠».
- W: sin datos → «Sin datos suficientes de gasto»; nunca sincronizado → «Reloj nunca sincronizado»; >48 h → ⚠.
- **Deuda conocida**: `energyBalance` descarta el `sessionKcal` manual siempre que haya `activeKcal` (medido: 17/17 días).

**B14 · FAB «+»** — flotante, solo en Hoy, respeta safe-area y ancho máximo 560 px.

**B15 · Check-in matinal (sheet por pasos)**
1. **Peso de hoy** (stepper precargado con el último). 2. **¿Cómo amaneces?** (4 botones de hinchazón). 3. **Sesión de hoy** (precarga la canónica; si no, genéricas + «Otra sesión…»). 4. **Revisión de lesión** condicional (F26): a los 14 días pregunta si sigue vigente y permite escribir la **capacidad** («NO: nada por encima de cabeza. SÍ: tirón horizontal, pierna.»).
- H: cada paso guarda al avanzar; botones «Saltar / Siguiente / Guardar y seguir / Terminar / Volver / Ahora no».
- W: abandonar a medias no pierde lo ya guardado.

**B16 · Check-in de cierre**
1. **¿Falta alguna comida?** (atajo al add-sheet o «No, todo registrado»). 2. **Notas del día** con placeholder rotatorio y dictado. 3. Confirmación con resumen + racha.

**B17 · Peso exprés** — sheet con solo el campo de peso (teclado decimal) + hinchazón opcional. Es el destino del shortcut del manifest.

---

## C · Añadir comida (`AddSheet`) — 7 capas en un solo bottom-sheet

`Layer = home | plan | photo | describe | product | products | editor`

**C1 · Capa Home**
- H: selector de comida arriba (preseleccionado por sección tocada o por hora: <11 almuerzo, <16 comida, <20 merienda, resto cena); **buscador universal con autofocus** sobre productos + opciones del plan + últimos recientes; chips de **Mis productos fijados** (máx. 6, 2 columnas, icono de origen 📷/✨/✎, pulsación larga → catálogo); tres accesos grandes **Foto · Del plan · Describir**; botón **Nuevo producto**.
- H: resultado con `baseG` → stepper inline + macros en vivo + Añadir. Resultado fijo → tap añade.
- W: sin match local → **`EstimateFallback`**: «Sin coincidencias locales» + «Estimar «X» con IA» (F-IA-2) → 4 campos editables + aviso «Estimación de IA. Revisa y corrige antes de añadir.»
- W: sin productos fijados → «Aún no tienes productos fijados · Ver catálogo →».
- W: offline → el botón de estimar se deshabilita con explicación.

**C2 · Capa Del plan**
- H: opciones de la comida agrupadas por `Verdura / Hidratos / Proteína / Grasa / Otros / Opción única`, con gramos en vivo y **selector de variantes** (F08: «Carne magra (pollo/pavo/ternera/cerdo)» es un solo hueco con fuentes intercambiables).
- W: comida sin opciones → «Esta comida no tiene opciones en el plan vigente.»

**C3 · Capa Foto (F-IA-1)**
- H: cámara o galería → campo **Aclaraciones** → analizar → lista editable de items con gramos → **añadir junto / separado** → total y veredicto.
- H: **detección de etiqueta** (F14·B): si la foto es una tabla nutricional, se lee la ración (items) *y* el por-100 g (bloque `producto`) en **una sola llamada**; afordance «Guardar producto» abre el editor prerrellenado sin re-llamar a la IA.
- W: fallo al cargar la foto → toast; fallo al analizar → toast con el mensaje del proveedor; **fallo al guardar la miniatura → `toast.warning` y añade la comida sin foto** (nunca pierde el registro).
- W: **Reanalizar** disponible tras cambiar las aclaraciones.

**C4 · Capa Describir (F-IA-4 / day-dump)**
- H: textarea libre para una comida o el día entero; la IA asigna comida por item, devuelve `gramos` nullable y **reconoce «Mis productos» por nombre exacto** (F18: el servidor recalcula con `applyProductMatches` desde la base guardada, no con la estimación). Items editables con stepper, opción «separado / como una».
- W: fallo → toast «No se pudo interpretar.»

**C5 · Capa Mis productos (catálogo)**
- H: lista completa, búsqueda, tap en la fila **añade**, fijar/desfijar, editar, borrar con undo inline.

**C6 · Capa Editor de producto**
- H: métodos **Foto de etiqueta (F-IA-11) · Describir + ✨ (F-IA-3) · Manual**; campos nombre, base (`baseG`) con unidad `g|ml|ud`, 4 macros, grupo, origen (`etiqueta|manual|estimado|legacy`), fijado.
- W: «Escribe primero el nombre o la descripción.» si se pulsa ✨ en vacío; errores de lectura de etiqueta y de estimación con toast; dedup por nombre único.

**C7 · Capa Stepper de producto** — al tocar un chip escalable: stepper + macros en vivo + añadir.

**C8 · Confirmación al añadir** — el sheet muestra el nuevo total del día ~1,5 s con «Añadir otra»; el gauge se ve actualizar detrás.

---

## D · Plan · Dieta

**D1 · Importar dieta (foto/PDF) — F-IA-9 + F27**
- H: elegir foto o PDF (PDF va nativo a Gemini) → vista previa **editable fila a fila** que declara el **origen de cada valor**: `Etiqueta · Dieta anterior · Mis productos · Estimación IA · Editado`, con precedencia conservadora `Etiqueta → Dieta anterior → IA` y fuentes alternativas conservadas.
- H: por fila se puede cambiar unidad/origen/valores, **leer una etiqueta** (F-IA-11) para corregir la fila y, con consentimiento visible, crear/actualizar «Mis productos».
- H: guardar → **nueva versión de dieta** con `effective_from`.
- W: «Elige una foto o PDF de tu pauta.» · «No se detectaron opciones. Prueba con una foto más nítida.» · «La versión necesita al menos una opción con nombre.» · «Revisa las kcal y la proteína totales.»

**D2 · Objetivos del día**
- H: tarjeta con kcal grandes, «Vigente desde {fecha}», tres macros (marcando `· derivados` cuando lo son) y el panel «Día pautado medio N kcal · rango real de opciones N–N kcal».
- H: lápiz → edición con steppers + **«Derivar hidratos y grasa del plan»** + guardar (crea nueva versión).
- W: sin dieta → «Todavía no hay una dieta activa. Importa tu pauta…».

**D3 · Estructura del día**
- H: una sección por comida; abrir gestiona sus opciones; crear / editar / borrar opción.
- H: **Editor de opción**: nombre, grupo, base + unidad, 4 macros, **✨ estimar (F-IA-3, consulta Mis productos)**, **copiar desde Mis productos** (copia, no vínculo).
- H: **`VariantsEditor`**: variantes con nombre + macros propias y **✨ por variante**.
- W: «La opción necesita un nombre.» · «Escribe primero el nombre del alimento.» · «Escribe primero el nombre de la variante.» · borrar opción → toast.

---

## E · Plan · Entrenamientos

**E1 · Selector de semana** — navegación anterior/siguiente, resuelta honestamente por URL. W: **una semana vacía se queda vacía**; nunca sustituye por el último plan.

**E2 · Semana en 7 días** — cada día con su sesión (nombre, tipo, duración, franja) y ficha desplegable por bloques. La **sesión adaptada** del día también aparece aquí, en solo lectura, con «Ver en Hoy».
- W: día vacío → `Añadir sesión`.

**E3 · Importar semana (F-IA-10)** — PDF, foto o **texto pegado**; agnóstico de deporte; conserva bloques completos; asignación día + franja `mañana|tarde` precargada con el patrón habitual.
- W: «Elige un PDF o una foto de tu programación.» · «Pega o escribe la programación de la semana.» · «No se detectaron sesiones…» · «Al menos una sesión necesita nombre.» · «Pon el programa y la etiqueta (ej. «Week 29»).» · «Asigna como máximo una sesión a cada día.» · «Elige mañana o tarde en todas las sesiones asignadas.» · comando canónico **transaccional** con fallback a semana manual, sustitución + undo.

**E4 · CRUD de sesión** — crear (Manual o **Pegar WOD · IA**), editar (nombre, contenido, tipo, día, franja), reasignar, borrar. **«Reformatear con IA» (F25)** para dejar la ficha legible.
- W: «La sesión necesita nombre.» · «Elige mañana o tarde para esta sesión.» · «Elige mañana o tarde para terminar la asignación.» · «La IA no ha visto grupos que marcar en esta sesión.» · borrar semana con confirmación.

**E5 · Marcas (F03/F04/F11)** — bloque en Plan · Entrenos.
- H: buscador en vivo, `+ Marca`, familia opcional con **chips tocables** (`FamilyPicker`), tipo de medida `weight|time|reps|distance` que fija la dirección de «mejor».
- H: **Sheet de detalle**: gráfica de evolución, histórico, **calculadora doble** (% sobre la última y sobre el récord), edición inline de nombre + familia, editar/borrar registro.
- W: «Escribe el nombre de la marca.» · «Indica la unidad de la marca.» · **no se puede editar tipo/unidad** (invalidaría entradas — decisión firme). Para tiempo, menos es mejor y los % se invierten.
- **Dato de uso: 14 marcas / 18 registros → 11 marcas con un único punto. La gráfica está vacía en el 79 % de los casos.**

---

## F · Progreso · Tendencia

**F1 · Selector de rango** `14 / 30 / 90 / todo` — URL-addressable; **afecta solo a los gráficos** (la cifra que manda tiene ventana canónica fija).

**F2 · TrendCard «BALANCE REAL · DESDE EL PESO · 30 d»** — única tarjeta invertida de la app.
- H: déficit real kcal/día, kg/semana con 2 decimales y signo tipográfico, TDEE real.
- W: **<8 pesajes** → «Necesito ≥8 pesajes para mostrar una tendencia fiable · llevas N/8». Sin muestra en 30 d se amplía a 90 d **declarándolo**.

**F3 · Resumen (semanal 7 d / mensual 30 d)** — ventanas inclusivas y explícitas.

**F4 · Consistencia** — `Adherencia · 14 d` con detalle honesto («N de M días juzgados · N/M proteína · N flexibles fuera de kcal · N fases especiales») y `Racha de registro`.

**F5 · Impacto flexible · 28 d** — aparece solo tras la primera flexible real: nº de momentos/días, kcal medias flexibles vs regulares, siempre con `≈` y tamaños de muestra. W: hasta ≥3 días flexibles + ≥7 regulares muestra conteos pero **no comparación**.

**F6 · Gráfico Peso y media móvil** — línea fina de peso crudo que **se corta en los días sin pesaje** + ma7 gruesa continua. Popover **«Cómo se calcula»** con qué/fórmula/qué mirar.

**F7 · Gráfico Ingesta diaria** — barras apiladas por macro (`P×4 · C×4 · F×9`) con línea de objetivo por día; leyenda de macros; **la discrepancia entre kcal registradas y suma de macros se informa aparte**, nunca se mezcla.

**F8 · Trayectoria por meses** (F22) y **cobertura declarada**.

---

## G · Progreso · MED

**G1 · Composición corporal** — última medición + gráfico de doble eje (grasa kg / músculo kg) con toda la serie.
**G2 · CRUD retroactivo** — nueva medición (fecha, grasa kg, músculo kg, peso kg), editar, borrar con confirmación. Difs `actual − anterior` con color semántico.
**G3 · Historial MED** — filas que abren detalle.
**G4 · Preparar visita (F-IA-7)** — «Preparar mi visita» genera el guion para Regenera. W: «No se pudo preparar la visita.»
**G5 · Guardarraíl** — «Compara siempre mediciones del mismo método» (principio 5: MED vs MED, báscula vs báscula).
- **Pendiente crítico con fecha (16-sep): `med_measurements` no tiene columna de nota/contexto.**

---

## H · Progreso · Historial

**H1 · Timeline inmutable** que mezcla **Objetivos · Dietas · Entrenos · MEDs · Lesiones** con rango (`3m / 6m / año / todo / personalizado` con Desde–Hasta) y filtro por tipo. Todo URL-addressable.
**H2 · Detalle** — MED y Objetivo expanden inline; Dieta y Entreno abren sheet con «ir al actual».
**H3 · Marcas recientes** con «ver todas →».
**H4 · Últimos días** — «Peso, ingesta y contexto real» con chip `Flexible`.

---

## I · Chat (`/chat`)

**I1 · Lista de hilos** — tarjeta de bienvenida invertida, **«Continuar última conversación»**, 4 **preguntas rápidas** (`¿Cómo voy hoy?` · `Cierra mi día` · `Reparte lo que me falta` · `¿Qué meriendo o ceno para llegar?`), lista de conversaciones con fecha relativa, nº de mensajes y título generado por IA (Flash-Lite, 1 por hilo, fallback determinista), modo «gestionar» para borrar.
- W: offline → las preguntas rápidas se deshabilitan.

**I2 · Hilo** — streaming, multilínea (Enter = salto de línea, se envía con el botón), copiar mensaje, `turn_id` para recuperar una respuesta si se pierde el stream sin duplicar.
- W: «Mensaje demasiado largo (máx. N caracteres).» · «La IA no devolvió una respuesta. Reinténtalo.» · error del proveedor visible con reintento exacto · «No se pudo copiar.» · «No se pudo borrar.»

**I3 · Contexto que recibe el Chat** — plan vigente, **detalle por item de los últimos 7 días**, peso/tendencia, MED, baseline de salud, entreno de la semana, lesión vigente con capacidad, agua, hinchazón, notas, marcas, flexibles, sesión adaptada.

**I4 · Foto en el chat (F05 Fase 2)** — carta, plato o etiqueta + pregunta opcional. Imagen **efímera** (sin BD/Blob/export/logs); solo persisten «📷 Foto adjunta», la pregunta y la respuesta. Retry exacto en memoria con el mismo `turnId`. Es asesoramiento: **no registra ni modifica comidas**.

**I5 · Grounding web (F05 Fase 1)** — tool `googleSearch` con **interruptor global en Ajustes** (default ON) que gobierna a la vez la tool y el párrafo del prompt. Cita en el texto. **Solo en el Chat** (frontera dura: nunca en coach/visita/estimador).

**I6 · Adaptación de entreno desde el Chat (F21 + F26 Fase 3)** — bajo intención detectada, inyecta el contenido real de la semana del plan; botón **«Adaptar la sesión de hoy»** bajo la última respuesta que abre el editor con el motivo en palabras de Alex.

**I7 · Guardado de producto confirmado (F12)** — única escritura del chat, determinista en servidor, con dedup del doble envío.

**I8 · Guardarraíles compartidos** — anti-invención (no se inventa un «día pautado estándar»), integridad del registro (modo hipotético, nunca «borro tu cena»), outlier del reloj = probable artefacto, asesor de solo lectura.

---

## J · Coach (F-IA-6)

**J1 · Sheet con dos modos** — `hoy` y `ayer`. Lectura cacheada por `(fecha, modo)` con `contextHash` de frescura.
- H: abrir muestra la cacheada sin llamar a la IA; refrescar es explícito; copiar; **«Seguir en el chat»** crea el hilo con el contexto.
- W: **cero llamadas en el load de página**; error del proveedor visible con reintento; offline con icono `WifiOff`; «No se pudo copiar.»
- **Dato de uso: 13 lecturas en 65 días, la última el 22-ago. Efectivamente abandonado.**

---

## K · Ajustes

**K1 · Atleta** — perfil del atleta (deporte, nivel, altura, datos, suplementos como chips, **lesiones como episodios** con zona + capacidad + `desde` + revisión/cierre fechado, objetivo vigente + historial fechado). Es la fuente del `ATHLETE_CONTEXT` de toda la IA (principio 9).
**K2 · Preferencias** — tema; **búsqueda web en Chat** (toggle).
**K3 · Salud y datos** — estado de sincronización («Última sincronización hace X», fuente, nº de días, aviso >48 h); **importar CSV de Apple Health** con vista previa; **copia de seguridad**.
**K4 · Entrenamiento** — patrón semanal `mañana|tarde|descanso` por día (`SessionMapEditor`), con aviso de revisión hasta guardar una vez.
**K5 · Cuenta** — cerrar sesión.

**K6 · Import CSV** — H: vista previa con filas detectadas → aplicar. W: «No se detectaron filas con fecha en el CSV.» · «No se pudo leer el CSV.» · «No se pudo importar.»
**K7 · Export / Restore** — H: export completo en 1 clic; restore con vista previa y **copia previa automática**. W: «Archivo inválido.» · **«No se pudo crear el backup previo. Restore cancelado.»** · confirmación explícita «Restaurar y reemplazar» · «Restaurado: N registros».

---

## L · Ingesta de salud

**L1 · `POST /api/health/ingest`** (Bearer, fuera del proxy de sesión) — parsers HAE CSV + JSON, tabla EXACTA de mapeo, kJ→kcal, mL→L, colisión peso/paso resuelta, **upsert por fecha**, tolerante a campos desconocidos (van a `extra` jsonb).
**L2 · Precedencia** — si Health trae valor para una fecha, machaca el manual; si no viene, se conserva el manual (principio 6).
**L3 · `workouts`** — la tabla existe y está **vacía**: HAE exporta los entrenos y hoy no se ingieren.

---

## M · Endpoints de IA (13)

| Endpoint | Feature | Notas |
|---|---|---|
| `/api/ai/photo` | F-IA-1 | foto de comida + etiqueta (una lectura, dos destinos) |
| `/api/ai/estimate` | F-IA-2 | estimar macros desde texto |
| `/api/ai/plan-option` | F-IA-3 | estimar opción/variante del plan |
| `/api/ai/day-dump` | F-IA-4 | volcado del día, conoce «Mis productos» |
| `/api/ai/wod` | F-IA-5 | analizar WOD pegado |
| `/api/ai/coach` | F-IA-6 | lectura diaria hoy/ayer |
| `/api/ai/prepare-visit` | F-IA-7 | guion para el nutricionista |
| `/api/ai/chat` | F-IA-8 | chat con streaming + web + foto |
| `/api/ai/diet-import` | F-IA-9 | importar pauta foto/PDF |
| `/api/ai/training-import` | F-IA-10 | importar semana de entreno |
| `/api/ai/label-read` | F-IA-11 | leer etiqueta nutricional |
| `/api/ai/adapt-session` | F-IA-12 | generar sesión adaptada |
| `/api/ai/training-format` | F25 | reformatear ficha de entreno |

**Reglas transversales**: `temperature: 0` (excepto chat `0.3`); Zod en todos los boundaries con **1 reintento** si el JSON no parsea; **errores siempre visibles** con el mensaje del proveedor + HTTP status; la API key nunca llega al cliente; prompts congelados en `server/ai/prompts.ts`.

---

## N · Lo que los datos dicen del uso real (8-jul → 10-sep, 65 días)

| Señal | Dato |
|---|---|
| Días registrados | **65/65, sin un solo hueco** |
| Entradas | 961 (**14,8/día**) |
| Origen | plan 41 % · foto 31 % · favorito 15 % · IA 12 % · **manual 0,5 % (5 en 2 meses)** |
| Tendencia del favorito | jul 77 → ago 59 → **sep 7** |
| Filas por comida | comida 4,8 · cena 4,4 · merienda 3,6 · almuerzo 1,8 |
| Registro retroactivo | **117 entradas (12 %) al día siguiente o después**; 92 entradas entre 00:00 y 03:00 |
| Hora punta | 14 h (208 entradas), 22 h (138), 17 h (82) |
| Fotos | 286 entradas con foto (30 %) |
| Escalado por gramos | **355 de 686 entradas escalables se reescalaron (52 %)** |
| Nombres | **376 nombres distintos** para 961 entradas |
| El café | **123 entradas bajo 22 nombres distintos** (el alimento nº1 no tiene identidad) |
| Chat | 107 hilos / 705 mensajes. **10 hilos/día en julio → 1/día en septiembre** |
| Forma del hilo | 74/107 hilos tienen ≤3 mensajes del usuario (pregunta única) |
| Coach | **13 lecturas cacheadas en 65 días; la última, 22-ago** |
| Peso | 59/65 días (vía báscula/Health). 91,6 kg (6-ago) → 88,5 kg (10-sep) |
| Agua | 63/65 días, manual |
| Hinchazón | 42 eventos, 52 % «leve»; los «alta» se concentran en domingo |
| Notas | 13/65 · Fase: 5/65 · `session_label`: 36/65 y **null los últimos 6 días** |
| Flexibles | 29, **86 % sábado/domingo** |
| Plantillas | **0** |
| Marcas | 14 marcas / 18 registros → 11 con un único punto |
| kcal vs objetivo | 22 días por encima · 36 en rango · 7 por debajo |
| Versiones de dieta | 7 (1.800 → 2.000 el 28-ago → 2.200 el 10-sep), con duplicados de importación |
| Semanas de entreno | 8, con huecos (10-16 ago, y nada después del 6-sep) y duplicados |

### Los cinco trabajos reales que el Chat revela

1. **«Repárteme los macros del día»** — ~30 hilos. Alex **teclea su día entero en prosa** («No he desayunado… para comer va a ser macarrones con ternera y gazpacho, merendar sandía con pan Bimbo y mermelada, cenar aún no lo sé»). Se repite casi literal el 31-ago, 1-sep y 2-sep. Existe el chip «Reparte lo que me falta» y **no le basta**: necesita declarar *qué va a comer*.
2. **«📷 ¿Qué me cojo?»** — foto de carta/menú/máquina + pregunta corta. **5 de los 14 últimos hilos.**
3. **Equivalencias y sustituciones** — arroz↔macarrones↔ñoquis↔patata, «¿cuánto arroz para la cena?».
4. **Macros de un producto de marca** — «Macros del gazpacho del Lidl» preguntado **4 veces** pese a estar en el catálogo.
5. **Adaptar el entreno por el hombro** — 6 hilos.

---

## O · Deuda funcional conocida (de `HANDOFF-features.md`)

- 🔴 **Nota de contexto en la MED** — fecha límite 16-sep, migración aditiva.
- 📋 **F23 · Plan mira al futuro** — spec aprobada, sin implementar.
- 📋 **F24 · Hinchazón: captura y descriptivo** — spec aprobada. Hoy el dato se recoge a diario y **no se analiza en ningún sitio**.
- 🖐 **F26 AC15** — equilibrio entre días en el Chat, sin verificar.
- 🔵 Gasto manual de sesión descartado · hora actual al contexto del Chat · workouts de HAE · informe compartible para la visita.

---

## P · Decisiones del rediseño v2 (2026-09-11, con Alex)

**Dirección visual**
1. Piel canónica **D · Arena**: papel marfil cálido, héroe en carbón cálido, cifras en **Fraunces**, UI en **Instrument Sans**, acciones en índigo `#3B37BF`.
2. El héroe es **monocromo** (progreso en crema sobre carbón); el único color son las tres barras de macro — así el lenguaje verde/ámbar/rojo no compite con el acento.
3. **La piel sustituye al modo claro/oscuro**: un solo eje de tema (`skin`), 4 pieles (A Papel · B Salvia · C Contraste · D Arena), alguna oscura en el futuro. Contraste AA se audita una vez por piel.
4. **Ningún componente lleva un hex literal.** Es la condición para que el selector de pieles en Ajustes salga gratis.
5. Móvil ahora; escritorio en fase 2 sobre los mismos tokens.

**Producto**
6. **Planificador como modo de Hoy**, no pantalla nueva: comidas pendientes rellenables + acción única «Cuadrar el resto del día» con diff aplicable (`Aplicar · Ajustar · Descartar`). Reutiliza `meal_entries`; sin etiqueta «previsto». Resuelve el trabajo nº1 del Chat (~30 hilos en 2 meses).
7. **Plantillas rehechas como combos autodetectados**, no «guardar el día entero». Evidencia: la merienda es el mismo cuarteto (café + sandía + pan de molde Lidl + mermelada 0%) en **18 días**, partido en 3 grupos solo porque el café se llama de 3 maneras. Y la comida/cena tiene esqueleto: `Arroz+Verdura` 31 · `Gazpacho+Verdura` 23 · `Arroz+Gazpacho` 20 · `Pollo+Verdura` 15 · `Salmón+Verdura` 13.
8. **Identidad de alimento entra en el rediseño**: al registrar algo parecido a lo de siempre, la app propone unificarlo con el producto existente. Componente de fusión/sugerencia.
9. **«Favorito» desaparece como concepto**: un solo vocabulario, «Mis productos», con los fijados como acceso rápido. Las entradas históricas conservan su `source='fav'`.
10. **Manual deja de ser puerta de primer nivel** (0,5 % de uso): sobrevive como campos editables tras cualquier estimación y como «Introducir a mano» al pie del editor.
11. **El Coach se replantea**: deja de resumir cifras que ya están en pantalla. Pasa a **una decisión accionable al día** (con botón que la aplica) que **sube de tono cuando hay una anomalía** (HRV, hinchazón repetida, peso vs ma7, semanas sin importar entreno). Un solo componente, dos niveles. El `CoachSheet` desaparece; el destino conversacional es el Chat.
12. **Baseline y contexto del reloj**: los dos se reducen a un estado compacto en Hoy (sincronización); los valores completos, a un toque. Siguen viajando enteros al Coach/Chat.
13. **Gráfica de marca solo con ≥3 registros**; con 1-2, lista y calculadora.

**No se tocan** (el número engaña): fase, notas, MED e hinchazón. La hinchazón no sobra — el problema es que **no se analiza en ningún sitio** (F24).

**Averías detectadas, no retiradas**: el café bajo 22 nombres; `session_label` nulo los últimos 6 días con la última semana importada el 6-sep; `energyBalance` descartando el gasto manual 17 de 17 veces.

---

# SEGUNDA PASADA · Completar el inventario (nada fuera)

Repaso exhaustivo fichero a fichero. Lo que sigue son entradas que **faltaban** en la primera
pasada, más el mapa de cobertura de todo el repo.

## A (cont.) · Shell y plataforma

**A11 · Página raíz** — `/` hace `redirect("/hoy")`; el proxy decide si hay que pasar por `/login`.

**A12 · Pantalla de error de la app** (`(app)/error.tsx`) — «No hemos podido cargar esta pantalla · **Tus datos no se han modificado.** Comprueba la conexión y vuelve a intentarlo» + **Reintentar** (`reset()`). Es la red de seguridad de las 5 rutas.

**A13 · Carga por ruta** — `loading.tsx` propio en **Hoy, Plan, Progreso, Chat y Ajustes**, con skeletons que reservan la altura final (auditoría de F5: loadings sin CLS).

**A14 · Diálogo de confirmación (`ConfirmDialog`)** — la **excepción** al patrón «optimista + deshacer». Seis consumidores, todos destructivos e irreversibles: borrar hilo de Chat · borrar marca o registro de marca · borrar medición MED · borrar semana o sesión de entreno · borrar opción del plan · **restaurar copia de seguridad**. Todo lo demás borra con toast «Deshacer».

**A15 · Renderizado Markdown (`ui/markdown.tsx`)** — las salidas de IA se pintan como markdown en **Chat**, **Coach** y **Preparar visita** (negritas, listas, saltos). Tiene test propio.

**A16 · Primitivas shadcn tematizadas** — `Dialog · Sheet · Select · Popover · Tabs · Switch · Sonner · Skeleton · Badge · Button · Input · Textarea · Label · Separator · Stepper`. El `Stepper` es custom y es el control por defecto de toda cantidad.

**A17 · Hooks de plataforma** — `use-online` (estado de red que gobierna los botones de IA), `use-offline-queue` (contador reactivo de la cola), `use-keyboard-open` (teclado iOS abierto → el composer no queda tapado).

## C (cont.) · Fotos

**C9 · Ciclo de vida de la foto** — pieza que faltaba y que es una decisión de arquitectura, no un detalle:
- H: `POST /api/photos` sube a **Vercel Blob con `access: "private"`** y `addRandomSuffix` (pathname no adivinable). **Solo se sube al añadir la entrada**: si descartas el análisis, no se crea ningún blob.
- H: HEIC se convierte a JPEG antes (`normalizeImage`, sharp); se generan miniaturas.
- H: `photo_url` guarda **una ruta propia autenticada** (`/api/photos/view?p=…`), nunca la URL cruda del blob. `GET /api/photos/view` exige sesión y transmite el stream con `Cache-Control: private`.
- W: imagen inválida → 400 con motivo. Blob no encontrado → 404. Fallo al guardar la miniatura → la comida se añade **sin foto** con aviso (nunca se pierde el registro).
- W: la foto del **Chat** es efímera: no pasa por Blob, ni por BD, ni por export, ni por logs.

## I (cont.) · Chat

**I9 · Resumen cacheado del hilo** — `chat_threads.summary` + `summary_msg_count`. Los mensajes anteriores a los **últimos 12** se resumen una vez y se cachean; el resumen se invalida por lotes cuando el hilo crece. Es lo que mantiene el coste plano en hilos largos.

**I10 · Recuperación de turno (`turn_id`)** — si se pierde el stream, el mismo `turnId` recupera la respuesta ya generada en vez de repetir la pregunta. Unique `(turn_id, role)`.

## P · Analítica pura (`server/analytics/`) — 13 módulos + `types`, todos testeados

Ni una fórmula vive en un componente. Cada módulo es la **única** fuente de verdad de su cifra.

| Módulo | Responsabilidad |
|---|---|
| `dayTotals` | Suma del día desde las entradas. |
| `gaugeVerdict` | **Única** fuente de verdad de «¿está cubierto el día?». Nació de un bug del 14-jul: el gauge decía «cubierto ✓» y el Coach lo llamaba «fallo» el mismo día. Ahora el gauge lo renderiza y el Coach lo **recibe como dato**; el prompt solo gobierna el tono. `MACRO_NOTABLE_OVER = 25 %`. |
| `dayClosure` | Cierre del día para el Coach, determinista y en servidor. Tres capas puras: `classifyClosure` (clase del cierre), `objectiveStance` (doctrina techo/banda/suelo **derivada del texto del objetivo del perfil**, principio 9) y `trainingTiming` (relación de la hora con la franja de entreno). Nació de la «compulsión de cuadrar» del Coach (sugería salmón por 10 kcal). |
| `ma7` | Media móvil de 7 días del peso. |
| `deficit` | Déficit real y TDEE desde la pendiente del peso. Gate: ≥8 pesajes y span ≥7 d. |
| `trajectory` | Trayectoria por **meses naturales cerrados** (no bloques rodantes). Gate por mes; con <2 meses válidos la línea se omite entera. |
| `progressSummary` | Resumen 7/30 d con **tramos de objetivo** (`TargetSpan`) dentro de la ventana. |
| `adherence` | Adherencia con `KCAL_TOLERANCE` y `PROT_MIN_RATIO`; excluye fases especiales y días flexibles del denominador de kcal. |
| `flexibleImpact` | Impacto de las comidas flexibles a 28 d, con tamaños de muestra. |
| `energyBalance` | Balance orientativo ±25 % con la regla anti-doble-conteo. **Tiene la avería conocida.** |
| `healthBaseline` | Media 30 d y delta por métrica; excluye nulos y sueño `<=0`. |
| `medDeltas` | Difs `actual − anterior` de la MED con color semántico. |
| `planDerived` | Día pautado medio y rango real de opciones (`kmin`–`kmax`). |

## Q · Dominio puro (`lib/`) — lo que sostiene los flujos

`macros` (escalado por gramos, `effectiveBase`, redondeo) · `dates` (día = Europe/Madrid; prohibido `toISOString().slice(0,10)`) · `training` + `training-slot` + `training-assignment` + `training-persistence` + `training-format-client` (sesiones, franja mañana/tarde, comando canónico transaccional, reformateo) · `profile` (perfil, objetivo fechado, **lesión como episodio** con capacidad/vigencia/+14 d) · `marks` (dirección de «mejor» por tipo de medida, calculadora doble) · `flexible-meals` (derivación `prevista|real`) · `entry-actions` (duplicar, promover a producto) · `diet-import-reconciliation` (precedencia `Etiqueta → Dieta anterior → IA`) · `label-nutrition` (lectura de etiqueta) · `plan-option-product` (copia catálogo→opción) · `effective-health` (precedencia Health > manual) · `chat-title`, `chat-turn`, `chat-adapt-action` · `offline-queue` (IndexedDB) · `uuid` (con fallback para contexto no seguro — arregló un crash real por LAN) · `retry`, `request-errors` (1 reintento, errores visibles) · `relative-time` · `contrast` (auditoría WCAG) · `schemas` + `schemas-plan` + `schemas-training` (Zod en todos los boundaries).

## R · Infraestructura de IA (`server/ai/`)

`prompts` (**fuente de verdad de la redacción**, congelados, cubiertos por `prompts.test.ts` con 2.258 líneas) · `context` (constructor de contexto compartido) · `athlete` (`ATHLETE_CONTEXT` dinámico) · `client` + `provider` + `env` (agnóstico por `AI_PROVIDER`; hoy Gemini) · `schemas` (Zod de salida) · `errors` (mensaje del proveedor + status visibles) · `image` (normalización, HEIC→JPEG) · `chat-intent` (detección de intención de adaptación de entreno) · `chat-turn` + `persisted-text-stream` (streaming persistido con `turnId`) · `product-match` + `product-save` + `product-write` (reconocer «Mis productos» por nombre exacto y recalcular **en servidor** desde la base guardada) · `coach-reading` (caché por `contextHash`) · `training-format`.

**Modelos por env**: `AI_MODEL_COACH` (coach/chat/visita/adaptar) · `AI_MODEL_VISION` (foto, day-dump, imports) · `AI_MODEL_TITLE` (títulos de hilo, Flash-Lite).

## S · Acceso a datos (`server/db/queries/`)

`today` (payload completo de Hoy en una consulta) · `day` · `mutations` · `plan` · `training` · `marks` · `med` · `chat` · `bloat` · `health` · `history` · `trend` · `lookups` (settings clave/valor jsonb: perfil, patrón semanal, búsqueda web, caché del Coach, `lastExport`, `healthSync`) · `coach-reading` · `backup` + `backup-map` (**18 tablas / roundtrip verificado**).

## T · Scripts y calidad

`db:generate/migrate/push/seed` · `migrate:poc` (importar el export del PoC) · `migrate:products` (favoritos→productos, 0 pérdidas) · `backfill:grams` · `backfill:chat-titles` · `hash-password` · `audit:contrast` (**gate de tests**) · `verify:data-safety` (roundtrip de export/restore + atomicidad de entrenos) · `ai-consistency` y `validate-f17-ai` (consistencia ×3 de las llamadas de IA) · `gen-icons` · **Vitest** (fórmulas, parsers, prompts, contraste) · **Playwright** (11 escenarios móviles contra rama aislada de Neon).

---

## U · Mapa de cobertura — todo el repo, mapeado

**Rutas de página (6/6)**: `/` A11 · `/login` A1 · `/hoy` B · `/plan` D+E · `/progreso` F+G+H · `/chat` I · `/ajustes` K · `/offline` A5. Loadings A13, error A12.

**API routes (56/56)**: `ai/*` (13) → M · `auth/*` (2) → A1/A2 · `bloat-events` (2) → B9/B10 · `chat/threads` (2) → I · `day` + `day/adapted-session` (2) → B9/B11 · `entries` (3) → B7/B8 · `export` + `import` (2) → K7 · `flexible-meals` (1) → B6 · `health/import` + `health/ingest` (2) → K6/L1 · `marks` (4) → E5 · `med` (2) → G · `photos` (2) → **C9** · `plan/*` (4) → D · `products` (2) → C5/C6 · `settings/*` (4) → K1/K2/K4/B15 · `templates` (3) → B8 · `training/*` (4) → E.

**Componentes (68/68)**: `hoy/*` (13) → B+C · `chat/*` (1) → I · `plan/*` (6) → D+E · `progreso/*` (5) → F+G+H · `marks/*` (5) → E5 · `training/*` (4) → B11+E4 · `ajustes/*` (5) → K · `charts/*` (5) → F6/F7/G1/E5 · `fuel-gauge` → B4 · `bottom-nav` → A3 · `offline-sync` → A7 · `pwa-register` → A5 · `theme-toggle` → K2 · `section-placeholder` → A13 · `ui/*` (17) → **A14/A15/A16**.

**Server (50/50)**: `analytics/*` (13 + `types`) → **P** · `ingest/*` (3) → L1 · `ai/*` (17) → **R** · `db/queries/*` (16) → **S**.

**Lib (35/35)** → **Q** y **A17**.

### Lo único que quedó sin cubrir a propósito
- `workouts` (tabla vacía: HAE exporta entrenos y no se ingieren — backlog 🔵).
- `favorites` (7 filas legacy, se unifica en «Mis productos» por decisión P9).
- `health_metrics.vo2max` y el jsonb `extra` (se guardan y viajan a la IA, no se muestran).

---

# TERCERA PASADA · El diseño construido (`design-v2.pen`)

> Cierra el bucle: cada pieza del inventario tiene ya un sitio dibujado, sobre la **piel D · Arena**
> y con **cero hex literales** en ningún componente. Verificación: `Export` a `html-css` +
> captura en Chrome DevTools (el render del canvas es intermitente en este entorno).
> Los HTML viven en `exports/dv2/`.

## V · Los siete tableros del `.pen`

| Tablero | Contenido | Cubre |
|---|---|---|
| `Piel A · Papel` / `B · Salvia` / `C · Contraste` / `D · Arena` | La misma pantalla Hoy en las 4 pieles | K2 |
| `DS · Fundamentos` | Color, tipografía, espacio, radios, iconos | 05-DISEÑO §2 |
| `DS · Controles y feedback` | Botones, chips, segmentos, inputs, toasts, vacío/carga/offline, shell del bottom-sheet | A13, A14, A16 |
| `DS · Componentes Fuelboard` | Presupuesto (5 estados), fila de comida (6), fila de alimento (3), línea del Coach (3), banda de contexto (3), fila de diff aplicable, combo autodetectado, identidad de alimento | B4–B8, J, P9–P12 |
| `Pantalla · Hoy` | 8 estados: A día en curso · B primera hora · C planificador · D fase especial · E comida abierta (+ Coach en silencio) · F anomalía · G cargando · H sin conexión | B (todo), A7, A13 |
| `Pantalla · Añadir comida` | 8 capas: 1 cómo añadir · 2 del plan · 3 foto · 4 describir · 5 mis productos · 6 un producto · 7 revisar y guardar · **8 cuando la IA falla** | C1–C9, M |
| `Pantalla · Plan` | 6: dieta · entrenos · una comida (variantes) · pegar y reformatear (F25) · sesión adaptada (F26) · importar dieta (F-IA-9 + F27) | D, E |
| `Pantalla · Progreso` | 4: tendencia · MED · historial · preparar visita | F, G, H, F-IA-7 |
| `Pantalla · Coach` | 4: el hilo · una respuesta que se aplica · hilos · los límites (+ error 429 inline) | I, J |
| `Pantalla · Ajustes` | 3: ajustes · la piel · salud y datos | K, L |

## W · Decisiones tomadas al componer (añaden a P)

- **P13 · La cuarta pestaña se llama «Coach», no «Chat».** Hay un solo coach: en Hoy dice una cosa,
  en su pestaña se le puede preguntar. «Chat» nombraba el mecanismo, no el trabajo. (El `CoachSheet`
  desaparece; la línea de Hoy navega aquí con contexto.)
- **P14 · El planificador es un panel dentro de Hoy, no un modal.** Mientras está abierto, el CTA
  inferior *se convierte* en su acción primaria («Aplicar a merienda y cena») y el panel solo conserva
  Ajustar/Descartar. Nunca hay dos botones primarios compitiendo.
- **P15 · El Coach no reserva altura.** Si no hay decisión ni anomalía, el bloque no se pinta. El
  esqueleto de carga tampoco lo reserva: abrir un hueco que luego se cierra es CLS.
- **P16 · El CTA de registrar nunca depende de la red ni de la IA.** En `G · cargando` y en
  `H · sin conexión` sigue vivo y en color. Es la única acción que no puede esperar.
- **P17 · El error de la IA es una pantalla de primera clase, no un toast.** Muestra proveedor,
  código HTTP y mensaje literal, garantiza que no se ha perdido nada y ofrece **al menos una salida
  que no pasa por la IA** (describirlo a mano / guardar solo la foto).
- **P18 · Un hueco de datos se dibuja como hueco.** En el gráfico de peso la serie diaria se corta y
  la banda del día sin dato se pinta detrás. La media de 7 días sí cruza, porque promedia lo que hay.
- **P19 · Las diferencias siempre se leen `antes → después` con el delta al final**, y las filas que
  no cambian se listan igualmente marcadas «igual». Vale para el planificador, para importar dieta y
  para la sesión adaptada: un solo patrón, tres features.
- **P20 · «Preparar la visita» no propone cambios.** Junta evidencia con fechas y redacta preguntas.
  Cuando al Coach se le pide una pauta, responde «eso no lo decido yo» y ofrece llevar la pregunta
  aquí. (Principio 8 del PRD, hecho interfaz.)
- **P21 · La nota de contexto de la MED se dibuja en la propia tarjeta**, con fecha y con la frase
  que explica la consecuencia: la medición sigue en la serie, pero queda fuera de la comparación.
  (Es la pieza con fecha límite del 16-sep.)
- **P22 · Aritmética canónica del mock: objetivo 2.000 kcal** (pauta Regenera del 21-ago) repartido en
  almuerzo 312 · comida 828 · merienda 264 · cena 596. Todas las pantallas del `.pen` cuadran contra
  esos números; si se cambian, hay que recalcular el tablero entero.

## X · Deuda del propio diseño (lo que falta dibujar)

- Desktop (decisión: fase 2).
- Login y pantalla `/offline` — triviales, no se han dibujado.
- Estados de foco/teclado y el detalle de la cola offline en Ajustes.
- Movimiento: el `.pen` no expresa transiciones; las reglas de animación siguen en `05-DISENO`.
