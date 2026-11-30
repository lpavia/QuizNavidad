/**
 * Genera el icono de la app y la imagen para compartir (Open Graph / X / WhatsApp / LinkedIn).
 *
 *   npx tsx apps/game/scripts/make-share-images.ts             # escribe en apps/game/public/
 *   npx tsx apps/game/scripts/make-share-images.ts --preview D # además, SVG con fuentes incrustadas en D/
 *
 * Salida en public/:
 *   favicon.svg            icono con esquinas redondeadas (pestaña del navegador)
 *   apple-touch-icon.png   180×180, cuadrado (iOS redondea las esquinas)
 *   icon-192.png, icon-512.png  para site.webmanifest (contenido dentro de la zona segura "maskable")
 *   og-image.png           1200×630, la vista previa al compartir el enlace
 *
 * Rasteriza con @resvg/resvg-js (devDependency del juego). Las fuentes salen de @fontsource
 * (Fredoka y Nunito, las mismas del juego): se convierten de WOFF a TTF en memoria.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { seededRng } from "@quiz/shared";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, "../public");
const require = createRequire(import.meta.url);

const C = {
  night: "#0F1B2D",
  night2: "#16283F",
  red: "#D7263D",
  pine: "#1B7F4B",
  pineLight: "#2FA86A",
  gold: "#F4C152",
  snow: "#F8F9FB",
  text2: "#B8C4D6",
  trunk: "#8B5A2B",
};

// ---------- Piezas de dibujo (coordenadas del icono: 512×512) ----------

function star(cx: number, cy: number, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(" ")}" fill="${C.gold}" stroke="${C.gold}" stroke-width="8" stroke-linejoin="round"/>`;
}

function tier(apexY: number, baseY: number, half: number): string {
  return `<path d="M256 ${apexY} L${256 + half} ${baseY} H${256 - half} Z" fill="url(#pine)" stroke="url(#pine)" stroke-width="22" stroke-linejoin="round"/>`;
}

/** Árbol con estrella y adornos; ocupa aprox. x 118–394, y 62–431. */
const TREE = `
  <rect x="232" y="390" width="48" height="41" rx="7" fill="${C.trunk}"/>
  ${tier(250, 392, 128)}
  ${tier(190, 312, 100)}
  ${tier(140, 228, 70)}
  <path d="M168 356 Q256 392 344 340" fill="none" stroke="${C.snow}" stroke-width="7" stroke-linecap="round" opacity="0.85"/>
  <path d="M196 284 Q256 312 318 270" fill="none" stroke="${C.snow}" stroke-width="7" stroke-linecap="round" opacity="0.85"/>
  <circle cx="190" cy="378" r="13" fill="${C.gold}"/>
  <circle cx="262" cy="377" r="13" fill="${C.red}"/>
  <circle cx="330" cy="370" r="12" fill="${C.snow}"/>
  <circle cx="214" cy="300" r="12" fill="${C.red}"/>
  <circle cx="298" cy="294" r="12" fill="${C.gold}"/>
  <circle cx="236" cy="212" r="10" fill="${C.snow}"/>
  <circle cx="280" cy="200" r="10" fill="${C.red}"/>
  ${star(256, 108, 46, 20)}
`;

/** Corchea doble (♫), origen en la primera cabeza. */
function beamedNote(fill: string): string {
  return `
    <ellipse cx="0" cy="0" rx="22" ry="16" transform="rotate(-20)" fill="${fill}"/>
    <ellipse cx="64" cy="-16" rx="22" ry="16" transform="rotate(-20 64 -16)" fill="${fill}"/>
    <rect x="13" y="-92" width="9" height="88" rx="3" fill="${fill}"/>
    <rect x="77" y="-108" width="9" height="88" rx="3" fill="${fill}"/>
    <path d="M13 -92 L86 -108 L86 -84 L13 -68 Z" fill="${fill}"/>`;
}

/** Corchea (♪), origen en la cabeza. */
function singleNote(fill: string): string {
  return `
    <ellipse cx="0" cy="0" rx="22" ry="16" transform="rotate(-20)" fill="${fill}"/>
    <rect x="13" y="-96" width="9" height="92" rx="3" fill="${fill}"/>
    <path d="M18 -96 C22 -66 58 -66 50 -24 C46 -46 36 -56 18 -60 Z" fill="${fill}"/>`;
}

const PINE_GRADIENT = `
  <linearGradient id="pine" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0.5" stop-color="${C.pineLight}"/>
    <stop offset="0.5" stop-color="${C.pine}"/>
  </linearGradient>`;

// ---------- Icono ----------

function iconSvg({ rounded }: { rounded: boolean }): string {
  const rx = rounded ? 112 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    ${PINE_GRADIENT}
    <radialGradient id="glow-red" cx="0.12" cy="0" r="0.8">
      <stop offset="0" stop-color="${C.red}" stop-opacity="0.45"/>
      <stop offset="1" stop-color="${C.red}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow-pine" cx="1" cy="1" r="0.85">
      <stop offset="0" stop-color="${C.pine}" stop-opacity="0.55"/>
      <stop offset="1" stop-color="${C.pine}" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="shape"><rect width="512" height="512" rx="${rx}"/></clipPath>
  </defs>
  <g clip-path="url(#shape)">
    <rect width="512" height="512" fill="${C.night}"/>
    <rect width="512" height="512" fill="url(#glow-red)"/>
    <rect width="512" height="512" fill="url(#glow-pine)"/>
    <g transform="translate(98 200) scale(0.8)">${beamedNote(C.gold)}</g>
    <circle cx="380" cy="132" r="7" fill="${C.snow}" opacity="0.9"/>
    <circle cx="412" cy="188" r="4.5" fill="${C.snow}" opacity="0.7"/>
    <circle cx="356" cy="86" r="4" fill="${C.snow}" opacity="0.6"/>
    ${TREE}
  </g>
</svg>
`;
}

// ---------- Imagen para compartir (1200×630) ----------

const W = 1200;
const H = 630;

function quad(p0: number[], p1: number[], p2: number[], t: number): [number, number] {
  const u = 1 - t;
  return [
    u * u * p0[0]! + 2 * u * t * p1[0]! + t * t * p2[0]!,
    u * u * p0[1]! + 2 * u * t * p1[1]! + t * t * p2[1]!,
  ];
}

/** Guirnalda de luces en dos tramos colgando del borde superior. */
function garland(): string {
  const segments = [
    [
      [-30, 26],
      [300, 120],
      [600, 34],
    ],
    [
      [600, 34],
      [900, 120],
      [1230, 26],
    ],
  ];
  const colors = [C.red, C.gold, C.pineLight, C.snow];
  let wire = "";
  let bulbs = "";
  let k = 0;
  for (const [p0, p1, p2] of segments) {
    wire += `<path d="M${p0!.join(" ")} Q${p1!.join(" ")} ${p2!.join(" ")}" fill="none" stroke="#2A3B52" stroke-width="4"/>`;
    for (let i = 0; i < 7; i++) {
      const [x, y] = quad(p0!, p1!, p2!, (i + 0.5) / 7);
      const color = colors[k++ % colors.length]!;
      bulbs += `
        <circle cx="${x.toFixed(1)}" cy="${(y + 18).toFixed(1)}" r="20" fill="${color}" opacity="0.35" filter="url(#blur)"/>
        <rect x="${(x - 6).toFixed(1)}" y="${(y - 2).toFixed(1)}" width="12" height="10" rx="2" fill="#4A5A70"/>
        <ellipse cx="${x.toFixed(1)}" cy="${(y + 20).toFixed(1)}" rx="9" ry="13" fill="${color}"/>`;
    }
  }
  return wire + bulbs;
}

/** Bola de Navidad colgando de un hilo desde el borde superior. */
function bauble(cx: number, cy: number, r: number, color: string, id: string): string {
  return `
    <radialGradient id="${id}" cx="0.35" cy="0.3" r="0.75">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.55"/>
      <stop offset="0.35" stop-color="${color}"/>
      <stop offset="1" stop-color="${color}"/>
    </radialGradient>
    <line x1="${cx}" y1="0" x2="${cx}" y2="${cy - r - 8}" stroke="#4A5A70" stroke-width="2.5"/>
    <rect x="${cx - 9}" y="${cy - r - 12}" width="18" height="14" rx="3" fill="#C9A24A"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id})"/>`;
}

function snowDots(): string {
  const rng = seededRng(2412);
  let out = "";
  for (let i = 0; i < 70; i++) {
    const x = rng() * W;
    const y = 90 + rng() * (H - 90);
    const r = 1.5 + rng() * 2.8;
    const o = 0.15 + rng() * 0.45;
    if (x > 220 && x < 980 && y > 250) continue; // deja limpia la zona del texto
    out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${C.snow}" opacity="${o.toFixed(2)}"/>`;
  }
  return out;
}

function ogSvg(fontCss = ""): string {
  // Los TTF estáticos de @fontsource se llaman "Fredoka SemiBold", "Nunito ExtraBold"…;
  // la segunda familia es para la vista previa en el navegador (@font-face).
  const display = `font-family="'Fredoka SemiBold', Fredoka" font-weight="600"`;
  const body = `font-family="'Nunito SemiBold', Nunito" font-weight="600"`;
  const bodyBold = `font-family="'Nunito ExtraBold', Nunito" font-weight="800"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    ${fontCss ? `<style>${fontCss}</style>` : ""}
    ${PINE_GRADIENT}
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${C.night}"/>
      <stop offset="1" stop-color="${C.night2}"/>
    </linearGradient>
    <radialGradient id="glow-red" cx="0.1" cy="0" r="0.7">
      <stop offset="0" stop-color="${C.red}" stop-opacity="0.32"/>
      <stop offset="1" stop-color="${C.red}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow-pine" cx="1" cy="1" r="0.7">
      <stop offset="0" stop-color="${C.pine}" stop-opacity="0.4"/>
      <stop offset="1" stop-color="${C.pine}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow-gold" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${C.gold}" stop-opacity="0.22"/>
      <stop offset="1" stop-color="${C.gold}" stop-opacity="0"/>
    </radialGradient>
    <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>
    <filter id="shadow" x="-20%" y="-40%" width="140%" height="200%">
      <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="${C.red}" flood-opacity="0.45"/>
    </filter>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" fill="url(#glow-red)"/>
  <rect width="${W}" height="${H}" fill="url(#glow-pine)"/>
  ${snowDots()}

  ${bauble(150, 190, 40, C.red, "bauble-red")}
  ${bauble(1052, 160, 34, C.gold, "bauble-gold")}
  ${bauble(1128, 250, 24, C.pineLight, "bauble-pine")}
  ${garland()}

  <g transform="translate(110 470) rotate(-12) scale(1.25)" opacity="0.9">${beamedNote(C.gold)}</g>
  <g transform="translate(262 236) rotate(10) scale(0.8)" opacity="0.55">${singleNote(C.snow)}</g>
  <g transform="translate(1040 480) rotate(12) scale(1.15)" opacity="0.85">${singleNote(C.snow)}</g>
  <g transform="translate(930 226) rotate(-8) scale(0.7)" opacity="0.6">${beamedNote(C.gold)}</g>

  <ellipse cx="600" cy="160" rx="160" ry="110" fill="url(#glow-gold)"/>
  <g transform="translate(492 56) scale(0.42)">${TREE}</g>

  <text x="600" y="338" text-anchor="middle" ${display} font-size="104" fill="${C.snow}" letter-spacing="-1">Trivia <tspan fill="${C.gold}">Navideña</tspan></text>
  <text x="600" y="398" text-anchor="middle" ${body} font-size="35" fill="${C.text2}">¿Cuánto sabes de las letras de tus</text>
  <text x="600" y="442" text-anchor="middle" ${body} font-size="35" fill="${C.text2}">canciones navideñas favoritas?</text>

  <rect x="440" y="474" width="320" height="70" rx="35" fill="${C.red}" filter="url(#shadow)"/>
  <text x="600" y="520" text-anchor="middle" ${display} font-size="32" fill="#FFFFFF">¡Juega ahora!</text>

  <text x="600" y="594" text-anchor="middle" ${bodyBold} font-size="22" fill="${C.text2}" opacity="0.85">5 preguntas · 1 pista · salsa, merengue, vallenato y más</text>
</svg>
`;
}

// ---------- Fuentes ----------

const FONTS = [
  { pkg: "@fontsource/fredoka", file: "fredoka-latin-600-normal" },
  { pkg: "@fontsource/nunito", file: "nunito-latin-600-normal" },
  { pkg: "@fontsource/nunito", file: "nunito-latin-800-normal" },
];

function fontPath(pkg: string, file: string, ext: "woff" | "woff2"): string {
  return join(dirname(require.resolve(`${pkg}/package.json`)), "files", `${file}.${ext}`);
}

/** WOFF 1.0 → TTF/OTF (las tablas van comprimidas con zlib por separado). */
function woffToSfnt(woff: Buffer): Buffer {
  if (woff.toString("ascii", 0, 4) !== "wOFF") throw new Error("No es un archivo WOFF");
  const flavor = woff.readUInt32BE(4);
  const numTables = woff.readUInt16BE(12);
  const tables = [];
  for (let i = 0; i < numTables; i++) {
    const e = 44 + i * 20;
    const offset = woff.readUInt32BE(e + 4);
    const compLength = woff.readUInt32BE(e + 8);
    const origLength = woff.readUInt32BE(e + 12);
    const raw = woff.subarray(offset, offset + compLength);
    tables.push({
      tag: woff.subarray(e, e + 4),
      checksum: woff.readUInt32BE(e + 16),
      data: compLength < origLength ? inflateSync(raw) : raw,
    });
  }
  const pow2 = 2 ** Math.floor(Math.log2(numTables));
  const header = Buffer.alloc(12 + 16 * numTables);
  header.writeUInt32BE(flavor, 0);
  header.writeUInt16BE(numTables, 4);
  header.writeUInt16BE(pow2 * 16, 6);
  header.writeUInt16BE(Math.log2(pow2), 8);
  header.writeUInt16BE(numTables * 16 - pow2 * 16, 10);
  const chunks: Buffer[] = [header];
  let offset = header.length;
  tables.forEach((t, i) => {
    const r = 12 + i * 16;
    t.tag.copy(header, r);
    header.writeUInt32BE(t.checksum, r + 4);
    header.writeUInt32BE(offset, r + 8);
    header.writeUInt32BE(t.data.length, r + 12);
    const padded = Buffer.alloc((t.data.length + 3) & ~3);
    t.data.copy(padded);
    chunks.push(padded);
    offset += padded.length;
  });
  return Buffer.concat(chunks);
}

function previewFontCss(): string {
  return FONTS.map(({ pkg, file }) => {
    const family = pkg.endsWith("fredoka") ? "Fredoka" : "Nunito";
    const weight = file.match(/-(\d{3})-/)![1];
    const data = readFileSync(fontPath(pkg, file, "woff2")).toString("base64");
    return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2");}`;
  }).join("");
}

// ---------- Rasterizado ----------

type ResvgModule = {
  Resvg: new (
    svg: string,
    opts: object,
  ) => { render(): { asPng(): Buffer; width: number; height: number } };
};

async function loadResvg(): Promise<ResvgModule> {
  const name = "@resvg/resvg-js";
  try {
    return (await import(name)) as ResvgModule;
  } catch {
    console.error(`Falta ${name}. Instálalo con:\n  npm install -D ${name} -w @quiz/game`);
    process.exit(1);
  }
}

async function main() {
  const previewIdx = process.argv.indexOf("--preview");
  if (previewIdx !== -1) {
    const dir = resolve(process.argv[previewIdx + 1] ?? "share-preview");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "og-image.svg"), ogSvg(previewFontCss()));
    writeFileSync(join(dir, "icon.svg"), iconSvg({ rounded: false }));
    console.log(`Vista previa SVG en ${dir}`);
  }

  writeFileSync(join(publicDir, "favicon.svg"), iconSvg({ rounded: true }));
  console.log("public/favicon.svg");

  const { Resvg } = await loadResvg();
  const fontDir = mkdtempSync(join(tmpdir(), "quiz-fonts-"));
  const fontFiles = FONTS.map(({ pkg, file }) => {
    const out = join(fontDir, `${file}.ttf`);
    writeFileSync(out, woffToSfnt(readFileSync(fontPath(pkg, file, "woff"))));
    return out;
  });
  const font = { fontFiles, loadSystemFonts: false, defaultFontFamily: "Nunito SemiBold" };

  const render = (svg: string, name: string, width: number) => {
    const png = new Resvg(svg, { font, fitTo: { mode: "width", value: width } }).render().asPng();
    writeFileSync(join(publicDir, name), png);
    console.log(`public/${name}  ${width}px  ${(png.length / 1024).toFixed(0)} KB`);
    return png.length;
  };

  const square = iconSvg({ rounded: false });
  render(square, "apple-touch-icon.png", 180);
  render(square, "icon-192.png", 192);
  render(square, "icon-512.png", 512);
  const ogBytes = render(ogSvg(), "og-image.png", W);
  // WhatsApp a veces no muestra imágenes de vista previa muy pesadas.
  if (ogBytes > 600 * 1024) console.warn("Aviso: og-image.png pesa más de 600 KB");
}

await main();
