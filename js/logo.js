// Vorläufiges Zeichen: facettierter Kohlebrocken, Orange nur leicht von einer Seite.
// Wird durch das endgültige Logo aus dem Brandbook ersetzt.
export function logo(size = 34) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <polygon points="14,22 30,9 50,16 56,36 44,54 22,55 8,40" fill="#2A2A2A"/>
    <polygon points="14,22 30,9 33,28" fill="#4A4A4A"/>
    <polygon points="30,9 50,16 33,28" fill="#3A3A3A"/>
    <polygon points="50,16 56,36 33,28" fill="#5C4030"/>
    <polygon points="56,36 44,54 33,28" fill="#F5782A"/>
    <polygon points="44,54 22,55 33,28" fill="#333333"/>
    <polygon points="22,55 8,40 33,28" fill="#262626"/>
    <polygon points="8,40 14,22 33,28" fill="#3F3F3F"/>
  </svg>`;
}
