/** Practice charts that ship with the app (generic progressions, not specific tunes). */
export const EXAMPLE_CHARTS: { name: string; text: string }[] = [
  {
    name: "Jazz blues in F",
    text: `title: Jazz Blues in F
key: F
time: 4/4
tempo: 140
feel: swing

[Chorus]
| F7 | Bb7 | F7 | Cm7 F7 |
| Bb7 | Bdim7 | F7 | Am7b5 D7b9 |
| Gm7 | C7 | F7 D7 | Gm7 C7 |
`,
  },
  {
    name: "Major & minor ii-V-I",
    text: `title: ii-V-I Workout
key: C
time: 4/4
tempo: 120
feel: swing

[Major]
| Dm7 | G7 | Cmaj7 | Cmaj7 |
[Minor]
| Dm7b5 | G7alt | Cm6 | Cm6 |
`,
  },
  {
    name: "Bossa practice",
    text: `title: Bossa Practice
key: D
time: 4/4
tempo: 132
feel: bossa

[A]
| Dmaj7 | % | E7#11 | % |
| Em7 | A7 | Dmaj7 | A7sus4 |
`,
  },
  {
    name: "Jazz waltz",
    text: `title: Waltz Practice
key: Bb
time: 3/4
tempo: 150
feel: swing

[A]
| Bbmaj7 | Gm7 | Cm7 | F7 |
| Dm7 | G7b9 | Cm7 | F7sus4 F7 |
`,
  },
];
