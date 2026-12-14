import type { AvatarShapeId, AvatarState, FaceSize, HarmonyScheme } from 'mind-faces/core';
import type { AvatarAccessoryId } from 'mind-faces/core';

/*
 * The page's two languages: which one to show, and every text in both. No library: a dictionary per
 * language with the same keys (a test holds them equal), picked once by the page and handed down by
 * React context (language.tsx).
 *
 * Texts are plain strings with two marks the page renders (ui.tsx `Rich`): `code` in backticks, and a
 * `{slot}` the page fills with a node (a glyph). Code samples stay English in both languages. The
 * library's own data stays as it is: expression names and families, and the Spanish words of its
 * speech gestures, which the Spanish text examples show.
 */

export type Language = 'en' | 'es';
export const LANGUAGES: readonly Language[] = ['en', 'es'];
export const DEFAULT_LANGUAGE: Language = 'en';
/** Where the header's switch keeps the visitor's choice. */
export const LANGUAGE_STORAGE_KEY = 'mind-faces:language';

export const isLanguage = (value: unknown): value is Language => (LANGUAGES as readonly unknown[]).includes(value);

/**
 * The page's language: a stored choice wins; otherwise the first preferred language that is Spanish or
 * English decides (`fr, es-MX` is Spanish); otherwise English.
 */
export function detectLanguage(preferred: readonly string[], stored: string | null): Language {
  if (isLanguage(stored)) return stored;
  for (const tag of preferred) {
    const primary = tag.trim().toLowerCase().split('-')[0];
    if (isLanguage(primary)) return primary;
  }
  return DEFAULT_LANGUAGE;
}

type StateTexts = Readonly<Record<AvatarState, string>>;

const en = {
  meta: {
    title: 'mind-faces · Mind\'s face, as a library',
    description: 'mind-faces: Mind\'s animated face as a library. Eyes, a mouth and 79 expressions on 14 soft 3D bodies, for the web and, in C, for a watch. With a demo to try it.',
  },
  header: {
    skip: 'Skip to the demo',
    menu: 'menu',
    sections: 'Page sections',
    lightTheme: 'Light theme',
    toDark: 'Switch to the dark theme',
    toLight: 'Switch to the light theme',
    language: 'Language',
  },
  nav: { demo: 'Demo', how: 'How it works', pieces: 'Pieces', use: 'Use it' },
  hero: {
    kicker: 'Mind\'s face, as a library',
    title: 'A face that listens, thinks and speaks.',
    lead: (expressions: number) => `Eyes, a mouth and ${expressions} expressions on a soft 3D body. For the web, and in C for a watch.`,
    tryIt: 'Try it',
    useIt: 'Use it on your page',
    bodies: (shapes: number) => `${shapes} bodies`,
    backends: 'WebGPU, WebGL2 or a silhouette',
    watch: 'C99 for the ESP32-S3',
  },
  footer: {
    createdBy: 'created by',
    licence: 'Apache 2.0 licence: whoever distributes it includes the notice of its NOTICE file. The fonts (Inter, Fira Sans and JetBrains Mono) ship with the page, under the SIL Open Font License 1.1.',
  },
  /** The voice's default phrase, said word by word until someone writes another. */
  speech: 'Hi, I\'m Mind. This face is drawn with the library alone, nothing from the app.',
  states: {
    idle: 'idle', listening: 'listening', thinking: 'thinking', speaking: 'speaking', sleeping: 'asleep', error: 'error',
  } satisfies StateTexts,
  /** What the stage says Mind is doing. */
  stateNow: {
    idle: 'idle', listening: 'listening', thinking: 'thinking', speaking: 'speaking', sleeping: 'asleep', error: 'with an error',
  } satisfies StateTexts,
  schemes: { likeMind: 'like Mind', neighbours: 'neighbours', opposites: 'opposites' } satisfies Readonly<Record<HarmonyScheme, string>>,
  shapeNames: {
    cubo: 'Cube', bola: 'Ball', cojin: 'Cushion', malvavisco: 'Marshmallow', gominola: 'Gummy', gota: 'Drop', nube: 'Cloud',
    konpeito: 'Konpeito', tetra: 'Tetrahedron', piramide: 'Pyramid', prismatri: 'Triangular prism', prismahex: 'Hexagonal prism',
    octaedro: 'Octahedron', tetrakonpeito: 'Tetra konpeito',
  } satisfies Readonly<Record<AvatarShapeId, string>>,
  /** The accessories the playground offers. */
  accessoryNames: {
    copa: 'Top hat', gorro: 'Wool hat', boina: 'Beret', corona: 'Crown', lazo: 'Bow', brote: 'Sprout',
    gafas: 'Glasses', gafasdesol: 'Sunglasses', monoculo: 'Monocle', manillar: 'Handlebar', morsa: 'Walrus', bigotito: 'Pencil',
    pajarita: 'Bow tie', bufanda: 'Scarf',
  } satisfies Readonly<Record<AvatarAccessoryId, string>>,
  more: 'more detail',
  code: { copy: 'copy', copied: 'copied' },
  stage: {
    demoMode: 'demo mode',
    playing: 'It moves on its own: touching any control stops it',
    paused: 'Let it move on its own again',
  },
  playground: {
    title: 'Try it',
    lead: 'Everything a page can ask of the face. What you touch shows at once.',
    tabs: { estado: 'State', forma: 'Shape', color: 'Colour', expresion: 'Expression', tamano: 'Size' },
    tabsLabel: 'Demo controls',
    hints: {
      estado: 'What Mind is doing. Each state has its own colour and its own way of moving.',
      forma: 'Fourteen soft bodies; the face is the same on all of them. Each can wear a hat, glasses, a moustache and something at the neck.',
      color: 'Pick the idle colour. The other states, the canvases and the accents come from it.',
      expresion: (faces: number) => `${faces} named faces. The one you pick stays until you go back to the state's own.`,
      tamano: 'The three sizes, as a page gets them with nothing configured.',
    },
    stateLegend: 'Mind\'s state',
    sayLabel: 'What it says',
    say: 'say',
    shapeLegend: 'Body shape',
    randomEntity: 'random new entity',
    slotLegends: { head: 'On the head', eyes: 'On the eyes', face: 'On the face', neck: 'At the neck' } satisfies Readonly<Record<'head' | 'eyes' | 'face' | 'neck', string>>,
    noAccessory: 'nothing',
    tint: 'In the state\'s colour',
    tintHint: 'Every accessory takes the body\'s colour, deeper, instead of its own',
    colourLegend: (pastels: number) => `Idle colour: the ${pastels} tested pastels`,
    pastel: (index: number, count: number, hex: string) => `Pastel ${index} of ${count}, ${hex}`,
    harmonise: 'harmonise',
    newEntity: 'new entity',
    backToMind: 'back to Mind',
    derivedLabel: 'Each state\'s colours',
    pickTitle: 'Pick this colour',
    colourOf: (state: string) => `${state} colour`,
    fromIdle: 'comes from idle',
    alwaysRed: 'always red',
    faint: 'barely shows in the dark',
    accentTitle: 'The interface accent on its canvas',
    allPass: 'All six states pass AA contrast, light and dark.',
    someFail: 'A state falls short of AA contrast.',
    blurLabel: 'Motion blur: how long each frame of a turn is exposed',
    blurValue: (ms: number) => (ms === 0 ? 'off' : `${ms} ms · 1/${Math.round(1000 / ms)} s`),
    turnAndSpin: 'turn and spin',
    stateFace: 'the state\'s own',
    otherFamily: 'Others',
    sizes: { md: 'a header · 20 px text', lg: 'a list · 32 px text', xl: 'a call · --face-xl-size' } satisfies Readonly<Record<FaceSize, string>>,
  },
  everything: {
    title: 'All at once',
    lead: (shapes: number, states: number, faces: number) =>
      `The ${shapes} shapes in the ${states} states, in your colours: ${faces} faces in one GPU context. When still, each is drawn once and kept.`,
    animate: 'Animate them',
  },
  how: {
    title: 'How it works',
    lead: 'A face painted on a body. The page says what state Mind is in and what it feels; the library does the rest.',
    states: {
      title: 'Six states, one colour each',
      lead: 'Idle, listening, thinking, speaking, asleep and error. The page writes the state on `<html data-state>` and the face turns to its colour.',
      more: [
        'The state belongs to the page, not to the library: you write it and call `notifyFaceState()`.',
        'Each change is a springy turn of its own: it lasts as long as it needs, wobbles and bounces as it lands. While thinking, it spins slowly on itself.',
        'When it stops speaking it waits 800 ms before changing, so a pause between sentences does not make it jump. On an error it stays still, knocked out.',
      ],
    },
    motion: {
      title: 'It moves like something alive',
      lead: 'It blinks, breathes, looks around and follows you with its eyes. The page asks for none of that: it only has to say the face is live.',
      more: [
        'Single and double blinks, darting glances, breathing, a head that moves and corrects itself. Each face keeps its own rhythm.',
        'The blur of a turn, and of the thinking spin, comes from accumulating exposures of the same frame over 1/20 s: 8 to 32 depending on how fast it turns, 16 at most on a phone.',
        'It only moves while it is in view, with the tab visible and no preference for reduced motion. With that preference, the body keeps its pose and the colour changes with a fade.',
      ],
      turn: 'take a turn',
      think: 'think',
    },
    mouth: {
      title: 'The mouth follows the words',
      lead: 'It does not listen to the audio: it is given words and says them letter by letter, each letter with its own length.',
      more: [
        '`faceLoop().mouthWord(\'hello\')` moves the mouth of every live face; `mouthWord(null)` shuts it.',
        '`speechBoundary()` passes each word to the head, which adds a gesture to some: "very", "never", "but" (in Spanish, «muy», «nunca», «pero»).',
        'When only text arrives, `babble(true)` makes it babble while the text is written.',
      ],
      rhythm: (vowel: number, consonant: number, pause: number) =>
        `vowel ${vowel} ms · consonant ${consonant} ms · comma or full stop ${pause} ms`,
      talk: 'talk',
      hush: 'stop talking',
    },
    emotions: {
      title: (expressions: number) => `${expressions} named expressions`,
      lead: (families: number) => `Each is a name and a glyph: «calma» (calm) is {glyph}. The face draws it with a soft stroke. They come in ${families} families, named in Spanish like the library's catalogue.`,
      more: [
        '`emotionStore.show(\'alegria\', \'voice\')` puts one on show and `clear()` brings back the state\'s face. On a change, the body turns and the face swaps halfway through the turn.',
        'The catalogue is a text, `EXPRESSIONS.md`, which each entity can rewrite; `parseExpressions()` reads it.',
        '`findEmotions()` and `EmotionScanner` find the glyphs in a reply while it arrives, skipping the ones in code or in links.',
      ],
      putOn: 'Put it on the big face',
    },
    colours: {
      title: 'Colours from a few',
      lead: 'Four colours are picked, or just one and "harmonise" proposes the rest. Each gives the canvas, the accent and the glows, always with AA contrast.',
      more: [
        'The picked colour is the body\'s, exactly. The accent is that colour with its lightness moved until it reaches 4.5:1 on every surface it is drawn on; borders reach 3:1.',
        'Everything is computed in OKLCH, in `derivePalette()`. Asleep comes from idle, less saturated; error is Mind\'s tomato and never stops being red.',
        (pastels: number) => `There are ${pastels} tested pastels and three harmonies: like Mind, neighbours and opposites. A new entity is born with a random shape and pastel (\`rollNewEntityAvatar()\`).`,
      ],
      pickedFor: (state: string) => `from a colour picked for "${state}"`,
      body: 'body',
      dark: 'dark',
      light: 'light',
      accent: 'accent',
      canvas: 'canvas',
    },
    gpu: {
      title: 'One drawing, three paths',
      lead: 'The body is drawn with WebGPU; without it, with WebGL2; and without that, the shape\'s flat silhouette remains, with the face just as alive.',
      more: [
        'One GPU per page (`avatarGpu()`): every face shares it and each mesh is uploaded once. Meshes load when needed, about 20 KB per shape.',
        'A still face is drawn once and kept. If nothing moves, there is no GPU frame.',
        'The silhouette is also the first frame, before the GPU is ready, and what shows with reduced motion or forced colours.',
      ],
      steps: { webgpu: 'if the browser gives a device', webgl2: 'one shared context', none: 'the shape\'s flat silhouette' },
      noGpu: 'No GPU',
      current: 'this browser, now',
      legend: 'What this page may use',
      choices: { auto: 'the whole chain', webgl2: 'WebGL2 only', none: 'no GPU' },
    },
    watch: {
      title: 'The same face on a watch',
      lead: '`mind_cubo` is the same engine in C99, with no dependencies and no dynamic memory. It draws the same shapes in software on an ESP32-S3 watch.',
      more: [
        'The numbers (timings, sizes, colours, expressions) go from the web library into a generated header, `mind_faces.h`. A test fails if it falls behind.',
        'The watch\'s meshes are baked with less detail than the web\'s. On the watch the mouth can also follow the audio level.',
        'It is also a desktop library, `mind_face`, which hands out RGBA frames for Metal, Vulkan or OpenGL.',
      ],
    },
  },
  pieces: {
    title: 'Pieces',
    lead: 'Six entries in layers, each knowing only the ones before it, and a C engine apart. It imports nothing from the app that hosts it.',
    catalogue: { what: 'The expression catalogue, its reader and the glyph finder for a text.', needs: 'Needs nothing: it also runs on a server.' },
    core: { what: 'The pure logic: the states, which emotion is due, the motion, the mouth and the colours.', needs: 'Needs nothing: no DOM.' },
    cube: { what: 'The animation loop every face shares and the reader of the page\'s state.', needs: 'Needs the DOM.' },
    avatar: { what: (shapes: number) => `The ${shapes} bodies: shapes, silhouettes, meshes and the GPU renderer.`, needs: 'Needs the DOM, to draw.' },
    react: { what: 'The face as a component, <Face>.', needs: 'Needs React 19.' },
    css: { what: 'The face\'s box and its layers.', needs: 'Needs to be imported once.' },
    c: { what: 'The C engine for microcontrollers and for desktops.', needs: 'Needs a C99 compiler.' },
  },
  usage: {
    title: 'Use it',
    lead: 'Apache 2.0 licence: use it for anything, closed or paid products included.',
    bring: {
      title: 'Bring it in',
      lead: 'The library is not on npm yet. If you have access to the repository, add it as a submodule and link its ts/ folder. The entries are uncompiled TypeScript: your bundler compiles them.',
      code: 'with access to the repository',
    },
    react: { title: 'With React', lead: 'One component, `<Face>`. Given a shape and a palette, it draws the avatar.', props: 'the props of <Face>' },
    vanilla: { title: 'Without React', lead: 'The view that draws the body and the loop that moves it, by hand. It is what the component does inside.' },
    tell: { title: 'Tell it what is happening', lead: 'Three things move the face: the page\'s state, the expression on show and the words it says.' },
    page: { title: 'What the page provides', lead: 'Two variables: the font and the state\'s colour. Without them the face still draws, with whatever it inherits.' },
    result: 'what that code draws',
    props: {
      emotion: 'The name of the expression drawn: «calma», «alegria»… (the catalogue\'s names are Spanish).',
      size: 'md, lg or xl. md by default.',
      live: 'The face is alive: it blinks, breathes and moves its mouth. Without it, it is a still drawing.',
      shape: 'The body: one of the 14.',
      palette: 'The colours per state, from derivePalette().',
      cubeState: 'The state that gives the colour: the page\'s five, plus sleeping.',
      knocked: 'Knocked out: it stays still.',
      spin: 'It spins slowly, as when it thinks or loads.',
      follow: 'It follows the pointer with its eyes and head.',
      entries: 'An entity\'s own catalogue, instead of the stock one.',
    },
  },
  perf: { label: 'performance', bench: 'bench 60 s', benching: 'bench: 60 s…', close: 'close' },
};

export type Messages = typeof en;

const es: Messages = {
  meta: {
    title: 'mind-faces · la cara de Mind, como librería',
    description: 'mind-faces: la cara animada de Mind como librería. Ojos, boca y 79 expresiones sobre 14 cuerpos 3D blandos, para la web y, en C, para un reloj. Con una demo para probarla.',
  },
  header: {
    skip: 'Saltar a la demo',
    menu: 'menú',
    sections: 'Partes de la página',
    lightTheme: 'Tema claro',
    toDark: 'Pasar al tema oscuro',
    toLight: 'Pasar al tema claro',
    language: 'Idioma',
  },
  nav: { demo: 'Demo', how: 'Cómo funciona', pieces: 'Piezas', use: 'Úsalo' },
  hero: {
    kicker: 'La cara de Mind, como librería',
    title: 'Una cara que escucha, piensa y habla.',
    lead: (expressions: number) => `Ojos, boca y ${expressions} expresiones sobre un cuerpo 3D blando. Para la web, y en C para un reloj.`,
    tryIt: 'Pruébala',
    useIt: 'Úsala en tu página',
    bodies: (shapes: number) => `${shapes} cuerpos`,
    backends: 'WebGPU, WebGL2 o silueta',
    watch: 'C99 para ESP32-S3',
  },
  footer: {
    createdBy: 'creada por',
    licence: 'Licencia Apache 2.0: quien la distribuya incluye el aviso de su archivo NOTICE. Las fuentes (Inter, Fira Sans y JetBrains Mono) van con la página, bajo la SIL Open Font License 1.1.',
  },
  speech: 'Hola, soy Mind. Esta cara se dibuja solo con la librería, sin nada de la app.',
  states: {
    idle: 'reposo', listening: 'escucha', thinking: 'piensa', speaking: 'habla', sleeping: 'duerme', error: 'error',
  },
  stateNow: {
    idle: 'en reposo', listening: 'escuchando', thinking: 'pensando', speaking: 'hablando', sleeping: 'dormida', error: 'con un error',
  },
  schemes: { likeMind: 'como Mind', neighbours: 'vecinos', opposites: 'opuestos' },
  shapeNames: {
    cubo: 'Cubo', bola: 'Bola', cojin: 'Cojín', malvavisco: 'Malvavisco', gominola: 'Gominola', gota: 'Gota', nube: 'Nube',
    konpeito: 'Konpeito', tetra: 'Tetraedro', piramide: 'Pirámide', prismatri: 'Prisma triangular', prismahex: 'Prisma hexagonal',
    octaedro: 'Octaedro', tetrakonpeito: 'Tetra konpeito',
  },
  accessoryNames: {
    copa: 'Sombrero de copa', gorro: 'Gorro de lana', boina: 'Boina', corona: 'Corona', lazo: 'Lazo', brote: 'Brote',
    gafas: 'Gafas', gafasdesol: 'Gafas de sol', monoculo: 'Monóculo', manillar: 'Manillar', morsa: 'Morsa', bigotito: 'Bigotito',
    pajarita: 'Pajarita', bufanda: 'Bufanda',
  },
  more: 'más detalle',
  code: { copy: 'copiar', copied: 'copiado' },
  stage: {
    demoMode: 'modo demo',
    playing: 'Se mueve sola: tocar cualquier control la para',
    paused: 'Que vuelva a moverse sola',
  },
  playground: {
    title: 'Pruébala',
    lead: 'Todo lo que una página puede pedirle a la cara. Lo que toques se ve al momento.',
    tabs: { estado: 'Estado', forma: 'Forma', color: 'Color', expresion: 'Expresión', tamano: 'Tamaño' },
    tabsLabel: 'Controles de la demo',
    hints: {
      estado: 'Lo que Mind está haciendo. Cada estado tiene su color y su manera de moverse.',
      forma: 'Catorce cuerpos blandos; la cara es la misma en todos. Cada uno puede llevar sombrero, gafas, bigote y algo al cuello.',
      color: 'Elige el color del reposo. Los demás estados, los fondos y los acentos salen de él.',
      expresion: (faces: number) => `${faces} caras con nombre. La que elijas se queda hasta que vuelvas a la del estado.`,
      tamano: 'Los tres tamaños, tal como los recibe una página sin configurar nada.',
    },
    stateLegend: 'Estado de Mind',
    sayLabel: 'Qué dice',
    say: 'decir',
    shapeLegend: 'Forma del cuerpo',
    randomEntity: 'nueva entidad al azar',
    slotLegends: { head: 'En la cabeza', eyes: 'En los ojos', face: 'En la cara', neck: 'Al cuello' },
    noAccessory: 'nada',
    tint: 'Del color del estado',
    tintHint: 'Todos los accesorios toman el color del cuerpo, más oscuro, en vez del suyo',
    colourLegend: (pastels: number) => `Color en reposo: los ${pastels} pasteles probados`,
    pastel: (index: number, count: number, hex: string) => `Pastel ${index} de ${count}, ${hex}`,
    harmonise: 'armonizar',
    newEntity: 'nueva entidad',
    backToMind: 'volver a Mind',
    derivedLabel: 'Los colores de cada estado',
    pickTitle: 'Elegir este color',
    colourOf: (state: string) => `Color de ${state}`,
    fromIdle: 'sale del reposo',
    alwaysRed: 'siempre rojo',
    faint: 'apenas se ve en oscuro',
    accentTitle: 'El acento de la interfaz sobre su fondo',
    allPass: 'Los seis estados cumplen el contraste AA, en claro y en oscuro.',
    someFail: 'Algún estado no llega al contraste AA.',
    blurLabel: 'Desenfoque de movimiento: cuánto se expone cada fotograma de un giro',
    blurValue: (ms: number) => (ms === 0 ? 'sin desenfoque' : `${ms} ms · 1/${Math.round(1000 / ms)} s`),
    turnAndSpin: 'girar y dar vueltas',
    stateFace: 'la del estado',
    otherFamily: 'Otras',
    sizes: { md: 'una cabecera · letra de 20 px', lg: 'una lista · letra de 32 px', xl: 'una llamada · --face-xl-size' },
  },
  everything: {
    title: 'Todas a la vez',
    lead: (shapes: number, states: number, faces: number) =>
      `Las ${shapes} formas en los ${states} estados, con tus colores: ${faces} caras en un mismo contexto de GPU. Quietas se dibujan una vez y se guardan.`,
    animate: 'Animarlas',
  },
  how: {
    title: 'Cómo funciona',
    lead: 'Una cara pintada sobre un cuerpo. La página dice en qué estado está Mind y qué siente; la librería hace lo demás.',
    states: {
      title: 'Seis estados, un color cada uno',
      lead: 'Reposo, escucha, piensa, habla, duerme y error. La página escribe el estado en `<html data-state>` y la cara gira hasta su color.',
      more: [
        'El estado es de la página, no de la librería: lo escribes y llamas a `notifyFaceState()`.',
        'Cada cambio es un giro elástico y distinto: dura lo que le toca, se bambolea y rebota al llegar. Pensando, da vueltas despacio sobre sí misma.',
        'Al dejar de hablar espera 800 ms antes de cambiar, así una pausa entre frases no la hace saltar. Con un error se queda quieta, noqueada.',
      ],
    },
    motion: {
      title: 'Se mueve como algo vivo',
      lead: 'Parpadea, respira, mira alrededor y te sigue con la mirada. La página no pide nada de eso: le basta con decir que la cara está viva.',
      more: [
        'Parpadeos simples y dobles, saltos de la mirada, la respiración, la cabeza que se mueve y se corrige. Cada cara lleva su propio ritmo.',
        'El desenfoque de los giros, y de las vueltas mientras piensa, se hace acumulando exposiciones del mismo fotograma durante 1/20 s: de 8 a 32 según lo rápido que gire, 16 como mucho en un móvil.',
        'Solo se mueve si está a la vista, con la pestaña visible y sin preferencia de movimiento reducido. Con ella, el cuerpo se queda en su postura y el color cambia con un fundido.',
      ],
      turn: 'dar un giro',
      think: 'pensar',
    },
    mouth: {
      title: 'La boca sigue las palabras',
      lead: 'No escucha el audio: se le dan palabras y las pronuncia letra a letra, cada letra con su duración.',
      more: [
        '`faceLoop().mouthWord(\'hello\')` mueve la boca de todas las caras vivas; `mouthWord(null)` la cierra.',
        '`speechBoundary()` le pasa cada palabra a la cabeza, que acompaña con gestos a algunas: «muy», «nunca», «pero».',
        'Cuando solo llega texto, `babble(true)` la hace balbucear mientras se escribe.',
      ],
      rhythm: (vowel: number, consonant: number, pause: number) =>
        `vocal ${vowel} ms · consonante ${consonant} ms · coma o punto ${pause} ms`,
      talk: 'hablar',
      hush: 'callar',
    },
    emotions: {
      title: (expressions: number) => `${expressions} expresiones con nombre`,
      lead: (families: number) => `Cada una es un nombre y un glifo: «calma» es {glyph}. La cara lo dibuja con trazo suave. Vienen en ${families} familias.`,
      more: [
        '`emotionStore.show(\'alegria\', \'voice\')` la enseña y `clear()` devuelve la del estado. Al cambiar, el cuerpo gira y la cara se cambia a mitad de giro.',
        'El catálogo es un texto, `EXPRESSIONS.md`, que cada entidad puede reescribir; `parseExpressions()` lo lee.',
        '`findEmotions()` y `EmotionScanner` encuentran los glifos dentro de una respuesta mientras llega, sin contar los que van en código o en enlaces.',
      ],
      putOn: 'Ponérsela a la cara grande',
    },
    colours: {
      title: 'Colores que salen de unos pocos',
      lead: 'Se eligen cuatro colores, o uno solo y «armonizar» propone los demás. De cada uno salen el fondo, el acento y los brillos, siempre con contraste AA.',
      more: [
        'El color elegido es el del cuerpo, exacto. El acento es ese color con la luminosidad movida hasta llegar a 4,5:1 sobre cada superficie donde se pinta; los bordes llegan a 3:1.',
        'Todo se calcula en OKLCH, en `derivePalette()`. Dormida sale del reposo, con menos saturación; el error es el tomate de Mind y nunca deja de ser rojo.',
        (pastels: number) => `Hay ${pastels} pasteles probados y tres armonías: como Mind, vecinos y opuestos. Una entidad nueva nace con una forma y un pastel al azar (\`rollNewEntityAvatar()\`).`,
      ],
      pickedFor: (state: string) => `de un color elegido para «${state}»`,
      body: 'cuerpo',
      dark: 'oscuro',
      light: 'claro',
      accent: 'acento',
      canvas: 'fondo',
    },
    gpu: {
      title: 'Un dibujo, tres caminos',
      lead: 'El cuerpo se dibuja con WebGPU; si no hay, con WebGL2; y si tampoco, queda la silueta plana de la forma, con la cara igual de viva.',
      more: [
        'Una GPU por página (`avatarGpu()`): todas las caras la comparten y cada malla se sube una vez. Las mallas se cargan cuando hacen falta, unos 20 KB por forma.',
        'Una cara quieta se dibuja una vez y se guarda. Si nada se mueve, no hay fotograma de GPU.',
        'La silueta es también el primer fotograma, antes de que la GPU esté lista, y lo que se ve con movimiento reducido o colores forzados.',
      ],
      steps: { webgpu: 'si el navegador da un dispositivo', webgl2: 'un contexto compartido', none: 'la silueta plana de la forma' },
      noGpu: 'Sin GPU',
      current: 'este navegador, ahora',
      legend: 'Qué puede usar esta página',
      choices: { auto: 'la cadena entera', webgl2: 'solo WebGL2', none: 'sin GPU' },
    },
    watch: {
      title: 'La misma cara en un reloj',
      lead: '`mind_cubo` es el mismo motor en C99, sin dependencias ni memoria dinámica. Dibuja las mismas formas por software en un reloj con ESP32-S3.',
      more: [
        'Los números (tiempos, tamaños, colores, expresiones) salen de la librería web a una cabecera generada, `mind_faces.h`. Un test falla si se queda atrás.',
        'Las mallas del reloj se hornean con menos detalle que las de la web. En el reloj la boca puede seguir también el nivel del audio.',
        'Es además una librería de escritorio, `mind_face`, que entrega fotogramas RGBA para Metal, Vulkan u OpenGL.',
      ],
    },
  },
  pieces: {
    title: 'Piezas',
    lead: 'Seis entradas en capas, cada una solo conoce a las de antes, y un motor en C aparte. No importa nada de la app que la aloja.',
    catalogue: { what: 'El catálogo de expresiones, su lector y el buscador de glifos en un texto.', needs: 'No necesita nada: corre también en un servidor.' },
    core: { what: 'La lógica pura: los estados, qué emoción toca, el movimiento, la boca y los colores.', needs: 'No necesita nada: sin DOM.' },
    cube: { what: 'El bucle de animación que comparten todas las caras y el lector del estado de la página.', needs: 'Necesita el DOM.' },
    avatar: { what: (shapes: number) => `Los ${shapes} cuerpos: formas, siluetas, mallas y el renderer de GPU.`, needs: 'Necesita el DOM, para dibujar.' },
    react: { what: 'La cara como componente, <Face>.', needs: 'Necesita React 19.' },
    css: { what: 'La caja de la cara y sus capas.', needs: 'Necesita importarla una vez.' },
    c: { what: 'El motor en C para microcontroladores y para escritorio.', needs: 'Necesita un compilador de C99.' },
  },
  usage: {
    title: 'Úsalo',
    lead: 'Licencia Apache 2.0: sirve para lo que quieras, también en productos cerrados o de pago.',
    bring: {
      title: 'Tráela',
      lead: 'La librería aún no se publica en npm. Si tienes acceso al repositorio, se añade como submódulo y se enlaza su carpeta ts/. Las entradas son TypeScript sin compilar: las compila tu bundler.',
      code: 'con acceso al repositorio',
    },
    react: { title: 'Con React', lead: 'Un componente, `<Face>`. Con una forma y una paleta dibuja el avatar.', props: 'las props de <Face>' },
    vanilla: { title: 'Sin React', lead: 'La vista que dibuja el cuerpo y el bucle que lo mueve, a mano. Es lo que hace el componente por dentro.' },
    tell: { title: 'Dile qué pasa', lead: 'Tres cosas mueven la cara: el estado de la página, la expresión que se enseña y las palabras que dice.' },
    page: { title: 'Lo que pone la página', lead: 'Dos variables: la fuente y el color del estado. Sin ellas la cara se dibuja igual, con lo que herede.' },
    result: 'lo que dibuja ese código',
    props: {
      emotion: 'El nombre de la expresión que se dibuja: «calma», «alegria»…',
      size: 'md, lg o xl. Por defecto, md.',
      live: 'La cara está viva: parpadea, respira y mueve la boca. Sin ella es un dibujo quieto.',
      shape: 'El cuerpo: uno de los 14.',
      palette: 'Los colores por estado, de derivePalette().',
      cubeState: 'El estado que da el color: los cinco de la página, más sleeping.',
      knocked: 'Noqueada: se queda quieta.',
      spin: 'Da vueltas despacio, como cuando piensa o carga.',
      follow: 'Sigue el puntero con los ojos y la cabeza.',
      entries: 'El catálogo propio de una entidad, en lugar del de serie.',
    },
  },
  perf: { label: 'rendimiento', bench: 'banco 60 s', benching: 'banco: 60 s…', close: 'cerrar' },
};

export const MESSAGES: Readonly<Record<Language, Messages>> = { en, es };
