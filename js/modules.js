// Alle Module des Hubs. Reihenfolge = Reihenfolge der Kacheln und der Navigation.
// stage: "v1" = gehört zu Version 1 (wird gerade gebaut), "later" = kommt später.
export const MODULES = [
  {
    key: "kalender", name: "Kalender", icon: "calendar", color: "tuerkis", stage: "v1",
    intro: "Deine Apple-Kalender in beide Richtungen abgeglichen. Neue Termine landen im Kalender „System“.",
  },
  {
    key: "todos", name: "To-dos", icon: "todos", color: "violett", stage: "v1",
    intro: "Eine Liste für Projekt-To-dos, Privates, Besorgungen und Erinnerungen – mit Tag, Termin oder frei.",
  },
  {
    key: "habits", name: "Habit Tracker", short: "Habits", icon: "habits", color: "rot", stage: "v1",
    intro: "Deine Monatsseite: Tageszeilen, bis zu 12 Habits, Monatsziele und Schlafscore.",
  },
  {
    key: "projekte", name: "Projekte", icon: "projects", color: "gelb", stage: "v1",
    intro: "Alle Projekte als Graph, Liste oder Board – mit Zielen, Logbuch und Notizen.",
  },
  {
    key: "notizen", name: "Notizen", icon: "notes", color: "beige", stage: "v1",
    intro: "Freie Notizen und Projekt-Notizen an einem Ort, aufgebaut wie Apple Notizen.",
  },
  {
    key: "fitness", name: "Fitness & Gesundheit", short: "Fitness", icon: "fitness", color: "hellgruen", stage: "later",
    intro: "Training, Schlaf, Ernährung und Körperdaten – teils automatisch aus Apple Health.",
  },
  {
    key: "finanzen", name: "Finanzen", icon: "finance", color: "dunkelblau", stage: "later",
    intro: "Kontostände, Budget und Depot im Überblick.",
  },
];

export const moduleByKey = (k) => MODULES.find((m) => m.key === k);

// Feste Farbauswahl. Orange ist das Marken-Orange (#FF6A1F); alle anderen Töne haben ungefähr dieselbe Kraft.
export const PALETTE = [
  { key: "orange", name: "Orange", hex: "#FF6A1F" },
  { key: "rot", name: "Rot", hex: "#F0524D" },
  { key: "pink", name: "Pink", hex: "#EE5B9F" },
  { key: "violett", name: "Violett", hex: "#9F6CF2" },
  { key: "dunkelblau", name: "Dunkelblau", hex: "#4D6FF2" },
  { key: "hellblau", name: "Hellblau", hex: "#4CB3F4" },
  { key: "tuerkis", name: "Türkis", hex: "#2CC6B4" },
  { key: "dunkelgruen", name: "Dunkelgrün", hex: "#33A85C" },
  { key: "hellgruen", name: "Hellgrün", hex: "#92D45A" },
  { key: "gelb", name: "Gelb", hex: "#F4C53A" },
  { key: "beige", name: "Beige", hex: "#D8C29C" },
  { key: "weiss", name: "Weiß", hex: "#F2F1EC" },
];

export const colorHex = (key) => (PALETTE.find((p) => p.key === key) || PALETTE[0]).hex;

export const DEFAULT_SETTINGS = {
  hubColor: "orange",
  moduleColors: Object.fromEntries(MODULES.map((m) => [m.key, m.color])),
  glass: 0, // 0 = dunkel, 100 = am hellsten
};
