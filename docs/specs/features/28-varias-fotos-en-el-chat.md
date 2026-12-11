# F28 · Varias fotos en el Chat
**Estado**: implementada (2026-12-04, DECISIONS #107) · AC 1–5 y 8 validados por Alex en móvil (2026-12-12), cerrada · aprobada (Alex, 2026-12-04) · **Tamaño**: feature (pequeña; sin migración, sin tocar el prompt global)
**Fecha**: 2026-12-04 · **Origen**: uso real de Alex. **Excepción explícita a la congelación**
de esta app (memoria «rediseño v3»): Alex la quiere en la app actual porque la usa a diario hasta
el corte. En la app nueva entra como enmienda de I4 (`FuelBoard/docs/03-EQUIVALENCIAS.md`).

## Motivación (caso real)
Los días que come en el trabajo (~3 por semana), Alex tiene dos cosas a la vez: el **plato** y el
**menú del comedor, que declara los macros de cada plato**. Ahora solo puede mandar una foto por
turno (DECISIONS #74). Si manda solo el plato, el Chat *estima* rangos. Si manda solo el menú,
el Chat no sabe qué plato tiene delante. Con las dos fotos, el Chat identifica el plato y **lee**
los macros declarados en vez de estimarlos: pasa de estimar a leer, que es lo que pide el
principio 2 (la misma doctrina que la etiqueta en F-IA-11).

## Alcance
- El selector del Chat admite **hasta 4 fotos por turno**, tanto de golpe (selección múltiple
  nativa) como añadiéndolas una a una.
- Cada foto tiene su miniatura con **quitar** propio. «Cambiar» desaparece: equivale a quitar y
  volver a añadir.
- Se puede mandar las fotos solas o con una pregunta, igual que ahora.
- La instrucción privada del turno (`chatImageTurnText`) pasa a plural y añade **una regla de
  cruce**: si entre las imágenes hay un plato y una carta/menú/etiqueta con valores
  declarados, primero identifica el plato en el menú y usa los valores **leídos**, avisando de
  la correspondencia que asume y de si la ración parece distinta de la declarada. Solo estima
  rangos lo que no aparezca en el menú.
- Persistencia: «📷 2 fotos adjuntas» (singular con 1), más la pregunta y la respuesta.
  Las imágenes siguen siendo efímeras.
- El reintento exacto con el mismo `turnId` conserva **todas** las fotos en memoria.
- Servidor: `image` → `images: ChatImagePayload[]` (1–4), con un tope **total** del cuerpo por
  debajo del límite de 4,5 MB de Vercel. La compresión en cliente (1024 px, `src/lib/image.ts`)
  ya deja cada foto en unos cientos de KB. Durante la transición se sigue aceptando `image`
  suelto (clientes PWA en caché).

## NO-alcance
- **Sin registro.** Sigue siendo asesoramiento puro (#74): no hay CTA de «añadir comida» aunque
  haya macros leídos. El puente al registro es cosa de la app nueva (I4 + X3).
- **Sin guardar fotos** en BD, Blob, export ni logs.
- **No se toca `chatSystemPrompt`** (prompt global congelado). Solo cambia la instrucción del
  turno, igual que en #74.
- Ni Coach ni Visita ni estimadores (foto de Hoy F-IA-1). La foto de Hoy sigue siendo una.
- «Hablar de varias cosas» en un mismo turno no es objetivo de diseño. Funciona, pero
  no se optimiza para ello.

## Momento de uso
Comida en el trabajo (09 §1, momento de comer/decidir), unos 3 días por semana, desde el Chat.

## Datos
Sin schema ni migración. Sin impacto en export/restore ni en `migrate:poc` (no se persiste nada
nuevo, salvo el texto del marcador).

## Flujo
Chat (pestaña) → clip → selector nativo (sin `capture`, `multiple`) → fila de miniaturas con ✕
→ pregunta opcional → enviar. Si se intenta pasar de 4 fotos, aviso inline («Máximo 4 fotos»)
y se quedan las 4 primeras.

## IA
- Modelo y prompt global sin cambios (Chat · 3.1 Pro, `temperature: 0.3`).
- Cambia `chatImageTurnText(question, count)` en `src/server/ai/chat-turn.ts`, con su test.
  La redacción final de la regla de cruce va en la implementación y se valida con los casos
  canónicos de los AC (no se «mejora» después sin repetir esas pruebas).
- Las partes `file` van en orden, seguidas del texto, en el mismo turno multimodal.
- Coste: cada imagen de 1024 px suma unos pocos cientos de tokens de entrada; a 3 días por
  semana es despreciable (< 0,1 €/mes).

## Impacto en Coach/Chat/Visita
Solo el Chat. El historial del hilo ve el marcador con el número de fotos, nunca las imágenes
(igual que ahora).

## AC
1. Selección múltiple de 2–4 fotos en un solo gesto. Con 5, aviso y se quedan 4. 🖐
2. Quitar una foto concreta deja las demás intactas. 🖐
3. **Caso canónico · plato + menú con macros**: identifica el plato, cita los kcal/macros del
   menú como leídos (no como un rango inventado) y declara la correspondencia asumida. 🖐
4. **Caso canónico · plato que no está en el menú**: lo dice y estima rangos como hoy (#74). 🖐
5. **Caso canónico · una sola foto**: el comportamiento es idéntico al actual (regresión de AC
   8–13 de F05). 🖐
6. Sigue sin ofrecer registrar ni modificar comidas (nº 3 incluido).
7. Persiste «📷 N fotos adjuntas» más la pregunta. Ninguna imagen llega a BD, Blob, export ni
   logs (test).
8. Un reintento tras un error reenvía todas las fotos con el mismo `turnId`. Tras recargar hay
   que volver a adjuntarlas, sin reintento silencioso. 🖐
9. El servidor rechaza 0 o más de 4 imágenes y los cuerpos por encima del tope total, con un
   error visible (tests Zod).
10. `typecheck`, `test` y `build` en verde. El e2e del Chat, si existe, sigue en verde.

## Riesgos / decisiones discutibles
1. **Tope de 4.** Para tu caso bastan 2. Pongo 4 para cubrir un menú partido en dos fotos más
   el plato sin acercarnos al límite de 4,5 MB. Con más de 4, el Chat tiende a mezclar.
2. **La regla de cruce vive en la instrucción del turno**, no en el prompt global. Es la misma
   decisión que #74, ahora con más peso. Si en uso real falla, la siguiente palanca es el dato
   (p. ej., pedir que se marque cuál es el menú), no alargar el prompt.
3. **Excepción a la congelación.** Se justifica porque son ~3 usos por semana, sin migración y
   con superficie pequeña. No sienta precedente: lo siguiente vuelve a ir solo a la app nueva.
