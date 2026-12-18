// Copyright (c) 2026 KOLAB. All rights reserved.
// Generation presets: the pilot album "Koliada" (Season 1 · Album 7). Lyrics are original KOLAB texts;
// "Shchedryk" uses the public-domain folk text and Leontovych's public-domain melody idea. No artist names in prompts.

export interface GenPreset {
  id: string
  title: string
  tags: string
  lyrics: string
  duration: number
}

const WINTER = 'ukrainian ethno, winter christmas mood, festive, warm analog, club mix'

export const KOLIADA: GenPreset[] = [
  {
    id: 'k01',
    title: 'Святвечір (інтро)',
    tags: `ambient intro, 100 bpm, A minor, sleigh bells, wordless female choir, snow footsteps, ${WINTER}`,
    lyrics: '[inst]',
    duration: 90,
  },
  {
    id: 'k02',
    title: 'Перша зірка',
    tags: `organic house, 118 bpm, A minor, sopilka lead, tsymbaly, warm female vocal in Ukrainian, ${WINTER}`,
    lyrics: `[verse]
Сніг лягає на поріг,
тихо дзвонить сніговий дзвінок,
в кожнім вікні по свічі,
серце чекає зорі вночі.

[chorus]
Перша зірка в небі сяє,
мама хату звеселяє,
всі до столу, всі до свята,
хай коляда йде від хати.

[verse]
Дід приносить дідуха,
пахне медом тепла хата,
ми співаєм, як колись,
щоб усі в цей вечір зійшлись.

[chorus]
Перша зірка в небі сяє,
мама хату звеселяє,
всі до столу, всі до свята,
хай коляда йде від хати.`,
    duration: 220,
  },
  {
    id: 'k03',
    title: 'Кутя і мед',
    tags: `afro house, 120 bpm, E minor, buben, tsymbaly, call and response choir in Ukrainian, ${WINTER}`,
    lyrics: `[verse]
Ложка в кутю, мак і мед,
дванадцять страв на білім столі,
двері навстіж — гості вперед,
пісня летить по всій землі.

[chorus]
Кутя і мед, кутя і мед,
хто колядує — той іде вперед.
Дванадцять страв і повен стіл,
танцюй, родино, до світла зір.

[bridge]
Гей, гей — коляда!
Гей, гей — молода!

[chorus]
Кутя і мед, кутя і мед,
хто колядує — той іде вперед.`,
    duration: 210,
  },
  {
    id: 'k04',
    title: 'Щедрик (KOLAB edit)',
    tags: `melodic house, 122 bpm, E minor, choir with ostinato four-note motif, strings, deep bass, ${WINTER}`,
    lyrics: `[intro]
[inst]

[verse]
Щедрик, щедрик, щедрівочка,
прилетіла ластівочка,
стала собі щебетати,
господаря викликати.

[drop]
[inst]

[verse]
Вийди, вийди, господарю,
подивися на кошару.

[outro]
[inst]`,
    duration: 250,
  },
  {
    id: 'k05',
    title: 'Вертеп',
    tags: `tech house, 124 bpm, B minor, playful male rap-chant in Ukrainian, folk fiddle stabs, crowd shouts, ${WINTER}`,
    lyrics: `[verse]
Йде вертеп через село,
Цар у короні, як і було,
Ангел співає, Чорт на хвості,
всі сміються — і ти прости.

[chorus]
Цар кричить, а Чорт регоче,
Коза танцює, як захоче.
Відчиняй, господарю, двері —
вертеп заходить до вечері!

[break]
[inst]

[chorus]
Цар кричить, а Чорт регоче,
Коза танцює, як захоче.`,
    duration: 200,
  },
  {
    id: 'k06',
    title: 'Колядники йдуть',
    tags: `melodic house, 122 bpm, D major, circle choir, trembita on the drop, snow crunch percussion, ${WINTER}`,
    lyrics: `[verse]
Зірку несуть на палиці,
ліхтарі горять у пітьмі,
від хати до хати, по вулиці,
співи луною в зимі.

[chorus]
Ой, колядники йдуть,
сніг рипить під ногами,
добру звістку несуть
від села до села з нами.

[drop]
[inst]

[chorus]
Ой, колядники йдуть,
сніг рипить під ногами.`,
    duration: 210,
  },
  {
    id: 'k07',
    title: 'Маланка',
    tags: `peak time melodic techno, 126 bpm, A major, fast fiddles, masquerade party, big chorus in Ukrainian, ${WINTER}`,
    lyrics: `[verse]
Маски, роги, кожухи,
сміх до стелі, ряджені в колі,
Маланка ходить на всі боки,
б'є у бубон до ранньої зорі.

[chorus]
Маланко, Маланко, гуляй до ранку,
старий рік проводжаємо на ґанку.
Перевдягайся, сміх по колу,
рік новий заходить в нашу хату знову.

[drop]
[inst]

[chorus]
Маланко, Маланко, гуляй до ранку!`,
    duration: 230,
  },
  {
    id: 'k08',
    title: 'Засівання',
    tags: `deep house, 124 bpm, F# minor, children voices in Ukrainian, grain shaker percussion, bright synth, ${WINTER}`,
    lyrics: `[chorus]
Сію, вію, засіваю,
з Новим роком вас вітаю!
Щоб жито родило,
щоб серце любило.

[verse]
Зерно на підлогу, сміх на порозі,
ранок січневий, сонце в морозі,
хай буде хліб і хай буде мир,
хай буде пісня на весь наш двір.

[chorus]
Сію, вію, засіваю,
з Новим роком вас вітаю!`,
    duration: 200,
  },
  {
    id: 'k09',
    title: 'З днем народження',
    tags: `soulful house, 120 bpm, C# minor, bandura, handclaps, warm duet vocals in Ukrainian, birthday celebration, ${WINTER}`,
    lyrics: `[verse]
Свічки на торті, сніг за вікном,
друзі співають за довгим столом,
свято у святі, двічі тепло —
все, що чекалось, до тебе прийшло.

[chorus]
У самі свята — твій день народження,
весь світ від сміху засвітився.
Многая літа, многая літа,
хай доля сяє, як зоря, теплом зігріта.

[bridge]
Многая літа!

[chorus]
У самі свята — твій день народження,
світ від сміху засвітився.`,
    duration: 220,
  },
  {
    id: 'k10',
    title: 'Різдвяна ніч (аутро)',
    tags: `downtempo, 105 bpm, E major, soft piano, sopilka, distant choir, intro motif returns, ${WINTER}`,
    lyrics: '[inst]',
    duration: 150,
  },
]

export const PRESET_GROUPS = [{ id: 'koliada', title: 'S1 · A7 «Коляда»', presets: KOLIADA }]
