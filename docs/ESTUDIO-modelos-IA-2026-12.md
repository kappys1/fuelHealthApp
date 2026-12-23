# Estudio · Modelos de IA: coste, calidad y escala (13-dic-2026)

> Investigación, no decisión. Ningún modelo se cambia sin pasar por la batería de fotos
> propia (§6). Precios verificados contra páginas oficiales y los catálogos con API de
> OpenRouter (`openrouter.ai/api/v1/models`) y Vercel AI Gateway (`ai-gateway.vercel.sh/v1/models`)
> el 13-dic-2026. La privacidad/residencia de datos **no** es criterio de descarte (Alex,
> 13-dic); se anota solo como dato.

## 1 · Resumen ejecutivo

1. **Para la foto, Gemini Flash es la familia con más evidencia de ir en cabeza** (3 estudios
   independientes de 2026). Pero **la diferencia entre modelos es pequeña comparada con el
   error que cometen todos** en fotos reales (40–90 % de error en raciones). Elegir modelo
   importa menos que **corregir el sesgo con datos propios**.
2. **Hay modelos ~10–20× más baratos que vale la pena probar**: Claude Haiku 5.5, GPT-6 Luna,
   Qwen3.8 Flash, GLM-5.3-Flash, DeepSeek V4.1 Flash, Gemma 4 y Gemini Flash-Lite. Para la
   foto, ninguno tiene pruebas publicadas con comida salvo Flash-Lite, que se queda casi en
   el nivel de Flash, y GLM-5.3-Flash/Gemma 4, que son competitivos con GPT-5.4-mini.
3. **A escala, lo que más cuesta es el Chat** (3.1 Pro), no la foto. La caché de contexto
   lo divide ~3×.
4. **La palanca de calidad más fuerte es tuya: comidas pesadas con báscula.** Con 20–50
   sirven de ejemplos personales y para corregir el sesgo; con más de 300 se puede ajustar
   un modelo Flash en Vertex (~15 $).
5. **Apple Intelligence**: imposible desde la PWA. Con Capacitor es viable, pero para
   estimar gramos será peor que Gemini. Ir a nativo tiene sentido por HealthKit, el escáner
   de códigos y la lectura de etiquetas, no por la IA.

## 2 · Uso y coste real hoy

Datos de la BD (12-dic-2026):

| Feature | Uso | Nota |
|---|---|---|
| Foto (F-IA-1) | 53–79 fotos guardadas/mes (jul–nov), ~100 llamadas con reanálisis | la feature más usada |
| Chat (F-IA-8) | 41–57 respuestas/mes | 3.1 Pro |
| Estimar por texto | ~35 entradas/mes | marginal |

Coste real hoy ≈ 1 €/mes (DECISIONS #105). **El 1-ene-2027 Gemini 3.8 Flash duplica su
precio** ($0,75/$3,75 → $1,50/$7,50), y la caché también.

> **Falta un dato:** no se registran los tokens por llamada. El AI SDK devuelve `usage`
> en cada respuesta. Guardarlo (feature, modelo, tokens de entrada/salida/razonamiento,
> latencia) convertiría todas las proyecciones de abajo de suposición en dato. Es
> requisito antes de escalar.

## 3 · Catálogo (modelos con visión, dic-2026)

Coste por foto = prompt de 2.500 tokens + imagen de 1024 px + 400 de JSON; con razonamiento,
+1.000 tokens de salida (supuesto).

| Modelo | $ entrada/salida por 1M | Tokens por imagen | $ por foto (sin / con razonamiento) | Evidencia con comida |
|---|---|---|---|---|
| **Gemini 3.8 Flash** (actual, desde ene) | 1,50 / 7,50 | 1120 (high) | 0,0107 / 0,0159 | indirecta (3.0/3.5 Flash, los mejores) |
| Gemini 4 Hydrogen | 1,50 / 7,50 | 1120 | 0,0107 / 0,0159 | ninguna; razona en `high` por defecto |
| Gemini 3.5 Flash-Lite | 0,30 / 2,50 | 1120 | 0,0021 / 0,0046 | ninguna |
| Gemini 3.1 Flash-Lite (cierra 7-may-2027) | 0,25 / 1,50 | 1120 | 0,0015 / 0,0030 | **casi igual que 3.0 Flash** (CCC 0,754 vs 0,767) |
| Gemini 3.1 Pro (Chat hoy) | 2 / 12 | 1120 | 0,016 / 0,024 | 2.º en gramos (25,8 g) |
| **Claude Haiku 5.5** | 0,10 / 0,50 | 1036 | 0,00055 / 0,0011 | ninguna (Haiku 4.5 no destacó) |
| Claude Sonnet 5.5 | 2 / 10 | 1036 | 0,011 / 0,021 | Claude va por detrás en gramos (~36 g) |
| **GPT-6 Luna** | 0,10 / 0,50 | ~920 (sin verificar) | 0,00054 / 0,0010 | ninguna |
| GPT-6.1 Terra | 1 / 5 | ~920 | 0,0054 / 0,0104 | ninguna |
| **DeepSeek V4.1 Flash** | 0,15/0,60 valle · 0,30/1,20 punta | sin publicar | 0,0008 / 0,0014 | ninguna |
| **Qwen3.8 Flash** | 0,15 / 0,47 | ~770 | 0,0007 / 0,0011 | ninguna (Qwen3-VL, a media tabla: 37 %) |
| Qwen4 Max | 1,50 / 4,50 | ~770 | 0,0067 / 0,011 | ninguna (6.º en visión de LMArena) |
| **GLM-5.3-Flash** | 0,15 / 0,50 | sin publicar | 0,0007 / 0,0012 | **competitivo**; el menor error en SNAPMe (NutriVisRAG) |
| MiniMax M3.1 Flash | 0,15 / 0,60 | sin publicar | 0,0008 / 0,0014 | ninguna |
| ByteDance Seed 2.0 Mini | 0,10 / 0,40 | sin publicar | 0,0005 / 0,0009 | ninguna |
| Kimi K3.1 Pro | 2 / 10 | sin publicar | 0,011 / 0,021 | ninguna |
| **Gemma 4 26B/31B** (pesos abiertos) | 0,07 / 0,20 (OpenRouter) | sin publicar | 0,0003 / 0,0005 | **competitivo** (NutriVisRAG) |
| Mistral Small 2603 | 0,15 / 0,60 | sin publicar | 0,0008 / — | empeora con ejemplos (NutriVisRAG) |

Todos están en OpenRouter y en Vercel AI Gateway, con salida estructurada (salvo matices
en Qwen3.7 Flash y GLM-5V-Turbo).

Trampas:
- **DeepSeek** cobra el doble en hora punta: 02–05 y 07–11 h en Madrid, que cubre las fotos
  del desayuno. Vercel Gateway le cobra siempre el precio punta.
- **Gemini 4** razona en `high` por defecto: hay que fijar el nivel explícitamente.
- **OpenRouter** cobra ~10 % más que Google por 3.8 Flash. Vercel Gateway no añade recargo.

## 4 · Proyección a escala

Por usuario/mes: 100 fotos, 60 estimaciones de texto, 30 coach y 50 de chat. **Es un
techo**: supone 1.000 tokens de razonamiento por foto y chat sin caché; Alex paga hoy
≈ 1 €.

| Escenario | 1 usuario | 1.000 | 10.000 |
|---|---|---|---|
| Actual con precios de 2027 | 6,1 $ | 6.100 $ | 61 k$ |
| Actual + caché en el chat | 3,7 $ | 3.700 $ | 37 k$ |
| Google ajustado (Flash-Lite en foto/texto, 3.8 Flash en coach/chat) | 3,5 $ | 3.450 $ | 34,5 k$ |
| **Router** (modelo barato primero; 20 % escala a 3.8 Flash; chat en Sonnet 5.5 con caché) | 1,2 $ | 1.210 $ | 12 k$ |
| Router con chat también barato | 0,6 $ | 590 $ | 5,9 k$ |
| Haiku 5.5 / Luna para todo | 0,3 $ | 320 $ | 3,2 k$ |
| Qwen3.8 Flash en foto + DeepSeek en coach/chat | 0,7 $ | 720 $ | 7,2 k$ |

- En el escenario actual, **el chat es 3,6 $ de los 6,1 $**.
- El coach nocturno y otros trabajos que no son en vivo pueden ir por lotes: −50 % en
  Gemini/Anthropic/Alibaba.

## 5 · Lo que dice la evidencia sobre la calidad de la foto

| Estudio | Comida | Resultado clave |
|---|---|---|
| Nutrition5k, 10 modelos (bioRxiv, jul-26) | comedor EE. UU., pesada | Gemini 3.0 Flash el mejor (MAE 81 kcal); 3.1 Flash-Lite casi igual |
| DiningBench (arXiv 2604.10425, abr-26) | 1.650 platos, china | Gemini 3 Pro/Flash ~25 %; GPT-5 32 %; Qwen3-VL 37 %; Claude Sonnet 4.5 43 %. Una 2.ª foto es la mayor mejora; razonar paso a paso empeora. *Parte de la verdad de referencia la generó Gemini (sesgo a su favor).* |
| Gramos por geometría (2607.16514, jul-26) | Nutrition5k | Gramos por alimento: Gemini 3.5 Flash 24 g · 3.1 Pro 26 g · GPT-5.5 27 g · Claude ~36 g. Una pequeña capa entrenada encima reduce el error un 33–41 % |
| NutriVisRAG (2611.08054, nov-26) | 4 datasets | Mostrar comidas parecidas ya etiquetadas reduce el error hasta un 36 % (depende del modelo) |
| Open-KNEAD (2607.12911, jul-26) | EE. UU., Australia, china | Separar por alimentos mejora los gramos (254 → 167 g); una «receta previa» para el aceite oculto baja el error; repetir 5 veces y hacer la mediana **no** ayuda |
| SeeFood (medRxiv, oct-26) | fotos reales EE. UU. | 52–90 % de error para todos; un marcador de tamaño no ayuda; un modelo más grande no siempre gana |
| Plato (2612.05792, dic-26) | 12 k comidas reales | Hacer preguntas de seguimiento mejora el reconocimiento y el error en kcal |
| Transferencia de masa (2610.29025, oct-26) | varios | Entrenar con fotos **del mismo entorno** reduce el error externo un 38–65 % |

Conclusiones:
- **No hay ningún estudio con comida española.** El fallo dominante en cocinas con mucho
  aceite (aceite, sofritos y salsas que no se ven) es justo el riesgo de la comida de Alex.
- **Todos los modelos infravaloran las raciones grandes.** Cada modelo tiene su sesgo
  propio (unos sobreestiman y otros infraestiman), así que **el sesgo se puede corregir**.
- **No está probado en comida**: Gemini 3.7/3.8, Gemini 4, Qwen3.8, Kimi K3, Seed y
  MiniMax M3/M4.

**Técnicas, ordenadas por ganancia/coste:**
1. **Pistas del usuario y preguntas de seguimiento**: evidencia fuerte y casi gratis. Ya
   existen las aclaraciones y el menú (F29).
2. **Ejemplos personales**: las comidas pesadas de Alex que más se parecen a la foto nueva,
   enviadas como ejemplos.
3. **Corrección del sesgo personal**: una regresión entre lo que predijo la IA y lo que
   marcó la báscula, en el servidor (dato > prompt).
4. **Separar por alimentos y añadir una regla de aceite oculto.**
5. Una 2.ª foto desde otro ángulo.
6. Ajustar (fine-tuning) Gemini Flash en Vertex: $10 por 1M de tokens de entrenamiento
   (~15 $ con 300 comidas); el modelo ajustado cuesta lo mismo que el base. **Solo con más
   de 300 comidas pesadas y si supera a los ejemplos personales en un conjunto aparte.**
   (El ajuste con visión de OpenAI muere en ene-2027; Alibaba pide más de 1.000 muestras.)
7. ❌ Marcadores de tamaño, razonar paso a paso o la mediana de N llamadas: no ayudan.

## 6 · Plan propuesto (por pasos; cada uno se decide al terminar el anterior)

**Paso 0 · Datos (ya):**
- **Check «pesado en báscula»** (ver §8).
- **Registro de `usage` por llamada** (§2).

**Paso 1 · Batería de fotos y prueba A/B:**
- Proveedor `gateway` en `server/ai/provider.ts` (Vercel AI Gateway: sin recargo, fallback
  entre proveedores). Los prompts no se tocan.
- Script en `scripts/` que repite las fotos ya guardadas (Blob) con cada modelo, ×3.
  Métricas: error en gramos contra la báscula (o contra la corrección de Alex mientras no
  haya báscula), error en kcal, sesgo con su signo, consistencia ×3, latencia y $.
- Candidatos:
  - Base: 3.8 Flash `medium`.
  - Variantes de Google: 3.8 `low` · 3.5 Flash-Lite · Gemini 4 Hydrogen.
  - Baratos: Haiku 5.5 · GPT-6 Luna · Qwen3.8 Flash · GLM-5.3-Flash · DeepSeek V4.1 Flash · Gemma 4.
- Coste de la prueba: céntimos a pocos euros.

**Paso 2 · Calidad con datos propios:** ejemplos personales y corrección del sesgo,
medidos con la misma batería.

**Paso 3 · Escala:**
- Router: modelo barato primero; escala al fuerte si la confianza es baja o hay muchos
  alimentos.
- Caché en el chat.
- Lotes para el coach.
- Fine-tuning solo si los números lo justifican.

**Chat:** es la superficie más dependiente de inteligencia (skill ai-tuner §5). Candidatos:
Sonnet 5.5 (2/10, caché 0,10), GPT-6.1 Terra (1/5) y DeepSeek; se evalúa con la batería de
casos canónicos del Chat, no con la de fotos.

## 7 · Apple Intelligence (iPhone)

- **Qué hay en iOS 27**: Foundation Models **acepta imágenes** y devuelve salida
  estructurada (`@Generable`) y herramientas. El iPhone 17 Pro, el 18 Pro y otros
  llevan un modelo en el dispositivo de 20.000 millones de parámetros con 8K de
  contexto; los modelos inferiores, uno de 3.000 millones. El modelo en la nube
  privada de Apple (PCC) tiene 32K, con cuota diaria y un permiso especial de Apple.
  El iPhone 18 normal no aparece en la tabla de Apple: hay que comprobar cuál te toca.
- **Límites**: Apple desaconseja usarlo para cálculos y conocimiento del mundo, y no
  permite `temperature: 0`. No hay benchmarks de comida.

| Vía | ¿Se puede? | Esfuerzo | Para qué |
|---|---|---|---|
| PWA | ❌ Safari no expone APIs de IA y WebKit se opone a la Prompt API | — | — |
| Atajos («Usar modelo» + POST a la API) | ✅ | ~1 h | experimentar |
| Capacitor + plugin Swift propio | ✅ | 2–4 días, 99 $/año, TestFlight | **HealthKit directo** (`@capgo/capacitor-health`), escáner de códigos, leer etiquetas; Apple como respaldo sin conexión |
| App nativa | ✅ | semanas | no compensa para un usuario |

En FuelBoard v3 (nativa y multiusuario), el modelo del iPhone sí podría hacer una primera
pasada gratis para listar los alimentos o leer etiquetas, dejando los gramos a la nube.

## 8 · Check «pesado en báscula» (idea de Alex, 13-dic)

Objetivo: separar las correcciones **a ojo** de las **medidas**, para tener datos fiables
con los que medir y, más adelante, ajustar el modelo.

- **Dato**: `meal_entries` gana algo como `grams_source: 'ia' | 'ojo' | 'bascula'`
  (migración aditiva). Se conserva la estimación original de la IA (los campos `base*`
  actuales; hay que verificar que guardan los gramos de la IA y no los editados) y la foto
  (`photoUrl`).
- **UI**: un toque junto al stepper de gramos (en el resultado de la foto y al editar en
  Hoy). Por defecto, «a ojo» si se tocan los gramos, «IA» si no. Debe costar un toque como
  mucho (principio 3).
- **Matiz**: «añadir como 1 entrada» une los alimentos y pierde los gramos de cada uno.
  Para el dataset solo sirven las entradas por separado, o habría que guardar el desglose.
- **Export/restore**: entra en el backup.
- **Proceso**: pasa por `fuelboard-product-partner` → spec → rama `feat/` → PR (#115).

## 9 · Sin verificar

- Tokens por imagen de Luna, DeepSeek, GLM, MiniMax y Seed.
- Si Vertex permite ajustar 3.8 Flash con imágenes.
- Precios de BytePlus, Baidu, Together y Fireworks.
- El estudio de Nutrition5k con 10 modelos solo se leyó en su resumen.
- Si AFM 3 ya se basa en Gemini.
- Las proyecciones de §4 son un techo, a calibrar con el `usage` real.
