import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const svg = readFileSync(
  new URL('../docs/design/assets/og-template.svg', import.meta.url),
);
const png = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } })
  .render()
  .asPng();
writeFileSync(new URL('../docs/design/assets/og.png', import.meta.url), png);
console.log('OG image rendered: docs/design/assets/og.png (1200x630)');
