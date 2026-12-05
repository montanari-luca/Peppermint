// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Regenerate every brand image from the transparent master logo.
 *
 *   npm run pm:branding
 *
 * Sources, in peppermint/branding/:
 *  - logo.png: the logo on a transparent background (square, 1024px or more).
 *  - wordmark.png: the "Peppermint" lettering, for the Windows installer.
 *
 * Writes, into configs/branding/<brand>/ for every brand in
 * peppermint/identity.json:
 *
 *  - logo<N>.png, default<N>.png, logo.png: the Linux app icon and
 *    chrome://branding/content/icon<N>.png (tab and about: page icons).
 *  - content/about-logo*.{png,svg}: the logo in the UI (About, app menu,
 *    welcome).
 *  - firefox.ico, firefox64.ico, pbmode.ico: the Windows app icon and the
 *    private browsing shortcut icon.
 *  - VisualElements_*.png, PrivateBrowsing_*.png: Windows Start tiles.
 *  - document.ico, document_pdf.ico, document.icns: the icon Windows and
 *    Finder show for files Peppermint opens, a page carrying the logo.
 *  - wizWatermark.bmp: the side image of the Windows installer.
 *  - logo-mac.png: the macOS icon before Tahoe; `npm run import` turns it
 *    into firefox.icns.
 *  - Assets.car: the macOS 26 icon. macOS 26 draws its own squircle, shadow
 *    and glass around an icon that ships as an Icon Composer asset (selected
 *    by CFBundleIconName); a plain .icns is treated as a legacy icon and is
 *    shrunk onto a plate. So the logo becomes a layer of
 *    peppermint/branding/macos/AppIcon.icon, over the fill that file sets,
 *    compiled with actool.
 *
 * Assets.car and document.icns need macOS with Xcode and are skipped
 * elsewhere. The wordmark lockups (about.png, about-wordmark.svg,
 * firefox-wordmark.svg, MacOSInstaller.svg) are left as they are.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { root, tmpDir } from "./lib.mjs";

const BRANDING = path.join(root, "peppermint/branding");
const ICON = path.join(BRANDING, "macos/AppIcon.icon");
const identity = JSON.parse(
  fs.readFileSync(path.join(root, "peppermint/identity.json"), "utf8"),
);

const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const CREAM = { r: 254, g: 253, b: 249 };
const CANVAS = 1024;
const PNG = { compressionLevel: 9, adaptiveFiltering: true };

const LOGO_SIZES = [16, 22, 24, 32, 48, 64, 128, 256, 512, 1024];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const DOCUMENT_ICO_SIZES = [16, 32, 48, 64, 128, 256];
const ICNS_SIZES = [16, 32, 128, 256, 512];

const svg = (width, height, body) =>
  Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`,
  );

/**
 * The logo cut to its visible pixels. Edge pixels take the colour of the
 * opaque pixels next to them: a logo cut out of a dark background keeps dark
 * edges, which show as a rim once it is scaled down onto a light surface.
 */
async function loadMark(file) {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const pixels = width * height;

  // Breadth-first fill from every opaque pixel: each other pixel takes the
  // colour of its nearest opaque one.
  const source = new Int32Array(pixels).fill(-1);
  const queue = new Int32Array(pixels);
  let tail = 0;
  for (let p = 0; p < pixels; p++) {
    if (data[p * 4 + 3] >= 250) {
      source[p] = p;
      queue[tail++] = p;
    }
  }
  for (let head = 0; head < tail; head++) {
    const p = queue[head];
    const x = p % width;
    for (const n of [
      x > 0 ? p - 1 : -1,
      x < width - 1 ? p + 1 : -1,
      p - width,
      p + width,
    ]) {
      if (n >= 0 && n < pixels && source[n] < 0) {
        source[n] = source[p];
        queue[tail++] = n;
      }
    }
  }

  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let p = 0; p < pixels; p++) {
    const alpha = data[p * 4 + 3];
    if (alpha < 250 && source[p] >= 0) {
      data.copyWithin(p * 4, source[p] * 4, source[p] * 4 + 3);
    }
    if (alpha > 8) {
      const x = p % width;
      const y = (p - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) {
    throw new Error(`${file} has no visible pixels`);
  }
  return sharp(data, { raw: { width, height, channels: 4 } })
    .extract({
      left,
      top,
      width: right - left + 1,
      height: bottom - top + 1,
    })
    .png()
    .toBuffer();
}

/** The mark fitted into a box, centred on a transparent square canvas. */
async function placed(mark, canvas, box) {
  const { data, info } = await sharp(mark)
    .resize(box, box, { fit: "inside" })
    .toBuffer({ resolveWithObject: true });
  return sharp({
    create: { width: canvas, height: canvas, channels: 4, background: CLEAR },
  })
    .composite([
      {
        input: data,
        left: Math.round((canvas - info.width) / 2),
        top: Math.round((canvas - info.height) / 2),
      },
    ])
    .png(PNG)
    .toBuffer();
}

/** App icons fill their canvas; large ones keep a small margin. */
function iconBox(size) {
  return size <= 32 ? size : Math.round(size * 0.94);
}

/** A soft drop shadow under the visible pixels of an image. */
async function withShadow(image, { offset, blur, opacity }) {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const black = Buffer.alloc(data.length);
  for (let i = 3; i < data.length; i += 4) {
    black[i] = Math.round(data[i] * opacity);
  }
  const shadow = await sharp(black, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  // sharp composites after every other operation, so shift, then blur.
  const shifted = await sharp({
    create: { width, height, channels: 4, background: CLEAR },
  })
    .composite([{ input: shadow, left: 0, top: offset }])
    .png()
    .toBuffer();
  const blurred = await sharp(shifted).blur(blur).png().toBuffer();
  return sharp(blurred)
    .composite([{ input: image }])
    .png(PNG)
    .toBuffer();
}

/** Windows .ico with a PNG image per size. */
async function ico(source, sizes) {
  const images = await Promise.all(
    sizes.map((size) => sharp(source).resize(size, size).png(PNG).toBuffer()),
  );
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const entry = 6 + 16 * i;
    header[entry] = size >= 256 ? 0 : size;
    header[entry + 1] = size >= 256 ? 0 : size;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(images[i].length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += images[i].length;
  });
  return Buffer.concat([header, ...images]);
}

/** 24-bit bottom-up .bmp, the format the NSIS installer pages load. */
async function bmp(image) {
  const { data, info } = await sharp(image)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const stride = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + stride * height);
  out.write("BM", 0, "ascii");
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(stride * height, 34);
  out.writeInt32LE(2835, 38);
  out.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y++) {
    const row = 54 + (height - 1 - y) * stride;
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 3;
      const to = row + x * 3;
      out[to] = data[from + 2];
      out[to + 1] = data[from + 1];
      out[to + 2] = data[from];
    }
  }
  return out;
}

/** The installer's side image: logo and wordmark on the brand colour. */
async function installerWatermark(mark, wordmark, background) {
  const width = 164;
  const height = 314;
  const logo = await sharp(mark).resize(112, 112, { fit: "inside" }).toBuffer({
    resolveWithObject: true,
  });
  const alpha = await sharp(wordmark)
    .resize({ width: 128 })
    .extractChannel(3)
    .toBuffer({ resolveWithObject: true });
  const letters = await sharp({
    create: {
      width: alpha.info.width,
      height: alpha.info.height,
      channels: 3,
      background: CREAM,
    },
  })
    .joinChannel(alpha.data)
    .png()
    .toBuffer();
  const gap = 22;
  const top = Math.round(
    (height - logo.info.height - gap - alpha.info.height) / 2,
  );
  return sharp({
    create: { width, height, channels: 3, background },
  })
    .composite([
      {
        input: logo.data,
        left: Math.round((width - logo.info.width) / 2),
        top,
      },
      {
        input: letters,
        left: Math.round((width - alpha.info.width) / 2),
        top: top + logo.info.height + gap,
      },
    ])
    .png()
    .toBuffer();
}

const PAGE_W = 720;
const PAGE_H = 944;
const FOLD = 230;
const FOLD_COLOR = "#2fa89a";
const PDF_RED = "#d70022";

/** A page with a folded corner carrying the logo; `pdf` adds a PDF band. */
async function documentIcon(mark, { pdf = false } = {}) {
  const left = (CANVAS - PAGE_W) / 2;
  const top = (CANVAS - PAGE_H) / 2;
  const edge = left + PAGE_W;
  const page = `M${left} ${top} H${edge - FOLD} L${edge} ${top + FOLD} V${top + PAGE_H} H${left} Z`;
  const fold = `M${edge - FOLD} ${top} L${edge} ${top + FOLD} H${edge - FOLD + 40} Q${edge - FOLD} ${top + FOLD} ${edge - FOLD} ${top + FOLD - 40} Z`;
  const shadow = await sharp(
    svg(
      CANVAS,
      CANVAS,
      `<path d="${page}" transform="translate(0 12)" fill="rgba(0,0,0,0.28)"/>`,
    ),
  )
    .blur(14)
    .png()
    .toBuffer();
  const box = 540;
  let art = await placed(mark, box, box);
  if (pdf) {
    art = await sharp(art)
      .composite([
        {
          input: svg(
            box,
            box,
            `<rect width="100%" height="100%" fill-opacity="0.35"/>`,
          ),
          blend: "dest-in",
        },
      ])
      .png()
      .toBuffer();
  }
  const layers = [
    {
      input: svg(
        CANVAS,
        CANVAS,
        `<path d="${page}" fill="rgb(254,253,249)" stroke="rgba(0,0,0,0.12)" stroke-width="2"/>`,
      ),
    },
    { input: art, left: (CANVAS - box) / 2, top: top + 300 },
    { input: svg(CANVAS, CANVAS, `<path d="${fold}" fill="${FOLD_COLOR}"/>`) },
  ];
  if (pdf) {
    const bandTop = top + 520;
    layers.push({
      input: svg(
        CANVAS,
        CANVAS,
        `<rect x="${left - 28}" y="${bandTop}" width="${PAGE_W + 56}" height="250" rx="14" fill="${PDF_RED}"/>` +
          `<text x="${CANVAS / 2}" y="${bandTop + 196}" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="200" fill="#fff">PDF</text>`,
      ),
    });
  }
  return sharp(shadow).composite(layers).png(PNG).toBuffer();
}

function writeIcns(source, output, work) {
  const iconset = path.join(work, "document.iconset");
  fs.mkdirSync(iconset, { recursive: true });
  return Promise.all(
    ICNS_SIZES.flatMap((size) => [
      sharp(source)
        .resize(size, size)
        .toFile(path.join(iconset, `icon_${size}x${size}.png`)),
      sharp(source)
        .resize(size * 2, size * 2)
        .toFile(path.join(iconset, `icon_${size}x${size}@2x.png`)),
    ]),
  ).then(() => execFileSync("iconutil", ["-c", "icns", iconset, "-o", output]));
}

function compileAppIcon(outDir) {
  execFileSync(
    "xcrun",
    [
      "actool",
      ICON,
      "--compile",
      outDir,
      "--output-format",
      "human-readable-text",
      "--output-partial-info-plist",
      path.join(outDir, "partial.plist"),
      "--app-icon",
      "AppIcon",
      "--platform",
      "macosx",
      "--target-device",
      "mac",
      "--minimum-deployment-target",
      "26.0",
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
}

function hasXcode() {
  if (process.platform !== "darwin") {
    return false;
  }
  try {
    execFileSync("xcrun", ["--find", "actool"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function aboutLogoSvg(png) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <image width="512" height="512" href="data:image/png;base64,${png.toString("base64")}"/>
</svg>
`;
}

const mark = await loadMark(path.join(BRANDING, "logo.png"));
const wordmark = path.join(BRANDING, "wordmark.png");

const logos = new Map();
for (const size of LOGO_SIZES) {
  logos.set(size, await placed(mark, size, iconBox(size)));
}
const tile = async (size) => placed(mark, size, Math.round(size * 0.66));
const tiles = { 150: await tile(150), 70: await tile(70) };
const appIco = await ico(logos.get(1024), ICO_SIZES);
const documentArt = await documentIcon(mark);
const pdfArt = await documentIcon(mark, { pdf: true });
const documentIco = await ico(documentArt, DOCUMENT_ICO_SIZES);
const pdfIco = await ico(pdfArt, DOCUMENT_ICO_SIZES);
const legacyMac = await withShadow(await placed(mark, CANVAS, 840), {
  offset: 10,
  blur: 12,
  opacity: 0.3,
});
const aboutSvg = aboutLogoSvg(logos.get(512));

const xcode = hasXcode();
const work = tmpDir("peppermint-branding-");
try {
  let car = null;
  let documentIcns = null;
  if (xcode) {
    fs.writeFileSync(
      path.join(ICON, "Assets/peppermint.png"),
      await placed(mark, CANVAS, 800),
    );
    compileAppIcon(work);
    car = path.join(work, "Assets.car");
    documentIcns = path.join(work, "document.icns");
    await writeIcns(documentArt, documentIcns, work);
  } else {
    console.warn(
      "Skipping Assets.car and document.icns: they need macOS with Xcode.",
    );
  }

  for (const brand of Object.keys(identity.brands)) {
    const dir = path.join(root, "configs/branding", brand);
    const write = (name, data) => fs.writeFileSync(path.join(dir, name), data);
    for (const [size, png] of logos) {
      write(`logo${size}.png`, png);
      write(`default${size}.png`, png);
    }
    write("logo.png", logos.get(1024));
    for (const variant of ["about-logo", "about-logo-private"]) {
      write(`content/${variant}.png`, logos.get(512));
      write(`content/${variant}@2x.png`, logos.get(1024));
      write(`content/${variant}.svg`, aboutSvg);
    }
    for (const name of ["firefox.ico", "firefox64.ico", "pbmode.ico"]) {
      write(name, appIco);
    }
    for (const [size, png] of Object.entries(tiles)) {
      write(`VisualElements_${size}.png`, png);
      write(`PrivateBrowsing_${size}.png`, png);
    }
    write("document.ico", documentIco);
    write("document_pdf.ico", pdfIco);
    write(
      "wizWatermark.bmp",
      await bmp(
        await installerWatermark(
          mark,
          wordmark,
          identity.brands[brand].backgroundColor,
        ),
      ),
    );
    write("logo-mac.png", legacyMac);
    if (car) {
      fs.copyFileSync(car, path.join(dir, "Assets.car"));
      fs.copyFileSync(documentIcns, path.join(dir, "document.icns"));
    }
    console.log(`${brand}: branding images written`);
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
