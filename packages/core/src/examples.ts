/** Practice charts that ship with the app: generic progressions with original melodies, not specific tunes. */
export const EXAMPLE_CHARTS: { name: string; text: string }[] = [
  {
    name: "Jazz blues in F",
    text: `title: Jazz Blues in F
key: F
time: 4/4
pickup: 1
tempo: 140
feel: swing

[Chorus]
| N.C. |
m| A4:0.5 Bb4:0.5 |
| F7 | Bb7 | F7 | Cm7 F7 |
m| C5:0.5 A4:0.5 C5:0.5 D5:0.5 Eb5:1 C5:1 | D5:1.5 C5:0.5 Ab4:2 | A4 C5 F5:2 | Eb5:1.5 D5:0.5 C5 A4 |
| Bb7 | Bdim7 | F7 | Am7b5 D7b9 |
m| D5 F5 Ab5:2 | F5:1.5 D5:0.5 B4:2 | C5 A4 F4:2 | G4:1/3 A4:1/3 C5:1/3 Eb5 F#4 D5 |
| Gm7 | C7 | F7 D7 | Gm7 C7 |
m| D5:1.5 Bb4:0.5 G4:2 | E5 G5 Bb5:2 | A5:1.5 F5:0.5 F#5 C5 | Bb4 D5 E5 G4 |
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
m| F4 A4 C5 E5 | D5:1.5 B4:0.5 G4 F4 | E4:4~ | E4:4 |
[Minor]
| Dm7b5 | G7alt | Cm6 | Cm6 |
m| Ab4 C5 D5 F5 | Eb5:1.5 Db5:0.5 B4 Ab4 | G4:4~ | G4:4 |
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
