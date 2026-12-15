import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

const root = process.cwd();
const contentRoot = path.join(root, 'src', 'content');
const uploadsRoot = path.join(root, 'public', 'images', 'uploads');
const outputRoot = path.join(root, 'public', 'images', 'optimized');
const mapFile = path.join(root, 'src', 'generated-image-map.json');
const supported = new Set(['.jpg', '.jpeg', '.jfif', '.png', '.webp', '.tif', '.tiff']);
const references = new Set();

async function walk(dir) {
  let entries;
  try { entries = await fs.readdir(dir, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return (await Promise.all(entries.map(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  }))).flat();
}

function collect(value) {
  if (typeof value === 'string') {
    if (value.startsWith('/images/uploads/')) references.add(value);
    return;
  }
  if (Array.isArray(value)) return value.forEach(collect);
  if (value && typeof value === 'object') Object.values(value).forEach(collect);
}

for (const file of await walk(contentRoot)) {
  if (!file.endsWith('.json')) continue;
  collect(JSON.parse(await fs.readFile(file, 'utf8')));
}

await fs.mkdir(outputRoot, { recursive: true });
const imageMap = {};
const optimized = new Map();
let totalInput = 0;
let totalOutput = 0;

for (const reference of references) {
  const pathname = reference.split(/[?#]/, 1)[0];
  const relative = decodeURIComponent(pathname).replace(/^\/images\/uploads\//, '');
  const source = path.resolve(uploadsRoot, relative);
  if (!source.startsWith(`${path.resolve(uploadsRoot)}${path.sep}`)) throw new Error(`Image path escapes uploads: ${reference}`);
  const extension = path.extname(source).toLowerCase();
  if (!supported.has(extension)) { imageMap[reference] = reference; continue; }

  let output = optimized.get(source);
  if (!output) {
    const input = await fs.readFile(source);
    const digest = crypto.createHash('sha256').update(input).digest('hex').slice(0, 16);
    const outputName = `asset-${digest}.webp`;
    const outputPath = path.join(outputRoot, outputName);
    try {
      const cached = await fs.stat(outputPath);
      totalInput += input.length;
      if (cached.size < input.length) {
        output = `/images/optimized/${outputName}`;
        totalOutput += cached.size;
      } else {
        output = reference;
        totalOutput += input.length;
      }
      optimized.set(source, output);
      imageMap[reference] = output;
      continue;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    let result;
    try {
      result = await sharp(input, { failOn: 'error' })
        .rotate()
        .toColourspace('srgb')
        .webp({ quality: 96, alphaQuality: 100, effort: 6, smartSubsample: true })
        .toBuffer();
    } catch (error) {
      throw new Error(`Could not optimize ${reference}: ${error.message}`);
    }

    totalInput += input.length;
    if (result.length < input.length) {
      await fs.writeFile(outputPath, result);
      output = `/images/optimized/${outputName}`;
      totalOutput += result.length;
    } else {
      output = reference;
      totalOutput += input.length;
    }
    optimized.set(source, output);
  }
  imageMap[reference] = output;
}

await fs.writeFile(mapFile, `${JSON.stringify(imageMap, null, 2)}\n`);
const saved = totalInput ? Math.max(0, Math.round((1 - totalOutput / totalInput) * 100)) : 0;
console.log(`Images: ${references.size} CMS references processed; ${saved}% smaller total for local raster assets (WebP quality 96). Original uploads are untouched.`);
