'use strict';

// Adaptador CommonJS mínimo para conservar los estilos usados por Esdeath-BOT
// sin cargar Chalk 6 (ESM) mediante require().
const codes = {
  black: 30, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35,
  cyan: 36, white: 37, gray: 90, grey: 90,
  blackBright: 90, redBright: 91, greenBright: 92, yellowBright: 93,
  blueBright: 94, magentaBright: 95, cyanBright: 96, whiteBright: 97,
  bgBlack: 40, bgRed: 41, bgGreen: 42, bgYellow: 43, bgBlue: 44,
  bgMagenta: 45, bgCyan: 46, bgWhite: 47, bold: 1, dim: 2,
  underline: 4, inverse: 7
};
const keywordCodes = {
  black: 30, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35,
  cyan: 36, white: 37, gray: 90, grey: 90, orange: 33, purple: 35
};

function apply(text, styles) {
  const value = String(text);
  if (process.env.NO_COLOR || !process.stdout.isTTY) return value;
  const open = styles.map(code => `\u001b[${code}m`).join('');
  return `${open}${value}\u001b[0m`;
}
function chain(styles = []) {
  const fn = value => apply(value, styles);
  return new Proxy(fn, {
    get(_target, prop) {
      if (prop === 'toString') return () => '[Esdeath chalk compatibility]';
      if (prop === 'keyword') return name => chain([...styles, keywordCodes[String(name).toLowerCase()] || 37]);
      if (prop === 'bgKeyword') return name => chain([...styles, (keywordCodes[String(name).toLowerCase()] || 37) + 10]);
      if (typeof prop === 'string' && Object.prototype.hasOwnProperty.call(codes, prop)) {
        return chain([...styles, codes[prop]]);
      }
      return undefined;
    }
  });
}
module.exports = chain();
