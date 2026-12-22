// Prints a JS file with the GLSL in its /* glsl */ template literals minified: comments, indentation
// and most spaces removed. Preprocessor lines (#include, #ifdef, …) stay on lines of their own.
// Usage: node scripts/minify-glsl.mjs file.js > out.js
import { readFileSync } from 'node:fs';

function minify(glsl) {
  const lines = glsl.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    .split('\n').map((line) => line.trim()).filter(Boolean);
  const out = [];
  let code = [];
  const flush = () => {
    // spaces can go around punctuation, but not around + and -, which could fuse into ++ or --
    if (code.length) out.push(code.join(' ').replace(/\s*([{}()[\];,=*/<>?:&|])\s*/g, '$1'));
    code = [];
  };
  for (const line of lines) {
    if (line.startsWith('#')) { flush(); out.push(line); } else code.push(line);
  }
  flush();
  return out.join('\n');
}

const src = readFileSync(process.argv[2], 'utf8');
process.stdout.write(src.replace(/\/\* glsl \*\/\s*`([^`]*)`/g, (_, glsl) => {
  if (glsl.includes('${')) throw new Error('minify-glsl: interpolation in a GLSL literal');
  return '`' + minify(glsl) + '`';
}));
