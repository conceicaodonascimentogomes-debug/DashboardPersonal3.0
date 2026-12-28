import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve('android/app/src/main/res');
const source = fs.readFileSync(new URL('../assets/monera-launcher.svg', import.meta.url));
const sizes = { mdpi:48, hdpi:72, xhdpi:96, xxhdpi:144, xxxhdpi:192 };
const foregroundSizes = { mdpi:108, hdpi:162, xhdpi:216, xxhdpi:324, xxxhdpi:432 };
const bg = '#07110c';

async function writePng(file, size, background = null) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let image = sharp(source).resize(size, size, { fit: 'contain' });
  if (background) image = image.flatten({ background });
  await image.png().toFile(file);
}

for (const [density, size] of Object.entries(sizes)) {
  const dir = path.join(root, `mipmap-${density}`);
  await writePng(path.join(dir, 'ic_launcher.png'), size, bg);
  await writePng(path.join(dir, 'ic_launcher_round.png'), size, bg);
}
for (const [density, size] of Object.entries(foregroundSizes)) {
  const dir = path.join(root, `mipmap-${density}`);
  await writePng(path.join(dir, 'ic_launcher_foreground.png'), size, null, true);
}
const adaptive = path.join(root, 'mipmap-anydpi-v26');
fs.mkdirSync(adaptive, { recursive: true });
const xml = name => `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/monera_icon_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n`;
fs.writeFileSync(path.join(adaptive, 'ic_launcher.xml'), xml());
fs.writeFileSync(path.join(adaptive, 'ic_launcher_round.xml'), xml());
const values = path.join(root, 'values');
fs.mkdirSync(values, { recursive: true });
const colorsPath = path.join(values, 'colors.xml');
let colors = fs.existsSync(colorsPath) ? fs.readFileSync(colorsPath, 'utf8') : '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n';
if (!colors.includes('name="monera_icon_background"')) {
  colors = colors.replace('</resources>', '    <color name="monera_icon_background">#07110C</color>\n</resources>');
  fs.writeFileSync(colorsPath, colors);
}
console.log('Monera branded launcher icons generated for all Android densities.');
