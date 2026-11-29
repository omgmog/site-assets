#!/usr/bin/env node
// Optimizes images in place. Lossy re-encoding (PNG palette, JPEG) nearly
// always shrinks a file again, so each file's hash after optimizing is kept in
// images/.optimized.json and files matching it are skipped. An edited or new
// image has a different hash and gets processed once.
import { glob } from "glob";
import sharp from "sharp";
import { optimize } from "svgo";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const IMAGES_DIR = "images";
const MANIFEST = `${IMAGES_DIR}/.optimized.json`;

const hash = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const manifest = JSON.parse(await fs.readFile(MANIFEST, "utf8").catch(() => "{}"));

async function optimizeRaster(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const before = await fs.readFile(file);
  const image = sharp(before);

  let after;
  if (ext === "png") after = await image.png({ quality: 80, compressionLevel: 9 }).toBuffer();
  else if (ext === "jpg" || ext === "jpeg") after = await image.jpeg({ quality: 80, mozjpeg: true }).toBuffer();
  else if (ext === "webp") after = await image.webp({ quality: 80 }).toBuffer();
  else return;

  if (after.length < before.length) {
    await fs.writeFile(file, after);
    console.log(`optimized ${file}: ${before.length} -> ${after.length} bytes`);
  }
}

async function optimizeSvg(file) {
  const before = await fs.readFile(file, "utf8");

  // Sprites (<symbol> defs with no in-file <use>) look like dead content to
  // svgo's default preset, which guts them. Skip: build-icon-sprite.js is
  // the source of truth for images/icons.svg.
  if (before.includes("<symbol")) return;

  const { data: after } = optimize(before, { path: file });

  if (after.length < before.length) {
    await fs.writeFile(file, after);
    console.log(`optimized ${file}: ${before.length} -> ${after.length} bytes`);
  }
}

const files = (await glob(`${IMAGES_DIR}/**/*.{png,jpg,jpeg,webp,svg}`)).sort();
const next = {};
for (const file of files) {
  const current = hash(await fs.readFile(file));
  if (manifest[file] !== current) {
    if (file.endsWith(".svg")) await optimizeSvg(file);
    else await optimizeRaster(file);
  }
  next[file] = hash(await fs.readFile(file));
}
await fs.writeFile(MANIFEST, JSON.stringify(next, null, 2) + "\n");
