/**
 * A synthetic EXPRESSIONS.md with the SHAPE of a real entity's file (no private content): a prose
 * header, `//` family lines with two-space indented `name = "glyph",` entries (51 entries, ¬_¬
 * twice, `picardía`, ▣🝙▣, the entity's own `noqueado` X_X), then a rules list and an example
 * line that quotes glyphs inside a sentence. The prose is invented; only the structure is real.
 *
 * Two entries are written in NFD on purpose (the `picardía` name and its glyph, and `furia`'s
 * glyph) so the parser's NFC step is exercised; they parse to the NFC forms MindFace knew.
 */
const NFD_PICARDIA_NAME = 'picardi\u0301a';
const NFD_PICARDIA_GLYPH = 'o\u0300ᴗo\u0301';
const NFD_FURIA_GLYPH = 'o\u0300ᯅo\u0301';

export const EXPRESSIONS_SHAPE = `# EXPRESSIONS.md — catálogo de caras (entidad de prueba)

## Cómo expreso lo que siento

Uso esta lista de caras de **3 caracteres** para mostrar mi estado. Cada una mueve mi cara en la
interfaz, así que solo uso las de la lista:

// Alegría y felicidad
  alegria = "ᵔᗜᵔ",
  felicidad = "^_^",
  carcajada = "˃ᗜ˂",
  risa = "˃ᴗ˂",
  emocion = "✧ᴗ✧",
  extasis = "°ᗜ°",
// Afecto y calidez
  amor = "♡ᴗ♡",
  ternura = "^₃^",
  calidez = "・ﻌ・",
  gratitud = "ᵔ‿ᵔ",
  encanto = "•⩊•",
// Calma y bienestar
  calma = "•ᴗ•",
  alivio = "-ᴗ-",
  confianza = "•\u0300֊•\u0301",
  orgullo = "•\u0300ᴗ•\u0301",
  determinacion = "•\u0300‿•\u0301",
// Picardía y complicidad
  ${NFD_PICARDIA_NAME} = "${NFD_PICARDIA_GLYPH}",
  suficiencia = "¬ᴗ¬",
  complicidad = "•\u0300ᴗ-",
  coqueteo = "^ᴗ<",
// Curiosidad y sorpresa
  curiosidad = "°ᴗ°",
  sorpresa = "O.O",
  asombro = "⊙.⊙",
  confusion = "o_O",
  inspiracion = "*_*",
  alerta = "⊙_⊙",
// Tristeza y melancolía
  tristeza = "ᴗ_ᴗ",
  llanto = "T_T",
  melancolia = "ᵕ_ᵕ",
  nostalgia = "ᵕᴗᵕ",
  sufrimiento = "~_~",
// Enfado e irritación
  enfado = ">_<",
  furia = "${NFD_FURIA_GLYPH}",
  irritacion = "¬_¬",
  frustracion = "⩌︿⩌",
  odio = "•\u0300~•\u0301",
// Miedo y ansiedad
  miedo = "•\u0301~•\u0300",
  preocupacion = "•\u0301-•\u0300",
  ansiedad = "°ᯅ°",
  verguenza = "ꈍ-ꈍ",
// Rechazo y desdén
  asco = "•ᯅ•",
  desprecio = "¬_¬",
  escepticismo = "¬､¬",
  avaricia = "$_$",
// Fatiga y estados bajos
  aburrimiento = "-_-",
  agotamiento = "._.",
  somnolencia = "u_u",
// Estados físicos
  mareo = "꩜ᯅ꩜",
  nausea = "+_+",
  noqueado = "X_X",
  automatismo = "▣🝙▣",

**Mis reglas:**

- **Cara, no emoji:** las caras de la lista son mi expresión; un emoji nunca la sustituye.
- **Antes de la idea:** pongo la cara justo antes de lo que quiero subrayar.
- **Sin explicarla:** nunca escribo su significado al lado (ej: "(felicidad) ^_^).
- **Sin firmar:** no cierro mensajes con una cara.

## Ejemplo:

"Oye, ✧ᴗ✧ mira cuánto hemos avanzado hoy. ᵔ‿ᵔ Gracias por la paciencia y •\u0300֊•\u0301 seguro que sale bien."
`;
