// Version 293: Spielstände komprimiert speichern (LZ-Verfahren wie „lz-string“, UTF-16-Ausgabe für localStorage, keine Abhängigkeit)
// Ein Spielstand (~900 KB JSON nach einigen Jahren) schrumpft auf etwa ein Zehntel – sonst ist das Browser-Limit (~5 MB) mit mehreren Slots schnell voll.
function compress(input, bits, toChar) {
  const dict = new Map(), create = new Set(), out = [];
  let w = '', enlarge = 2, size = 3, numBits = 2, val = 0, pos = 0;
  const put = b => { val = (val << 1) | b; if (pos === bits - 1) { pos = 0; out.push(toChar(val)); val = 0; } else pos++; };
  const putN = (v, n) => { for (let i = 0; i < n; i++) { put(v & 1); v >>= 1; } };
  const grow = () => { if (--enlarge === 0) { enlarge = 2 ** numBits; numBits++; } };
  const emit = () => {
    if (create.has(w)) {
      const code = w.charCodeAt(0);
      if (code < 256) { putN(0, numBits); putN(code, 8); } else { putN(1, numBits); putN(code, 16); }
      grow(); create.delete(w);
    } else putN(dict.get(w), numBits);
    grow();
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (!dict.has(c)) { dict.set(c, size++); create.add(c); }
    const wc = w + c;
    if (dict.has(wc)) w = wc;
    else { emit(); dict.set(wc, size++); w = c; }
  }
  if (w !== '') emit();
  putN(2, numBits);
  for (;;) { val <<= 1; if (pos === bits - 1) { out.push(toChar(val)); break; } pos++; }
  return out.join('');
}
function decompress(length, reset, next) {
  const dict = [0, 1, 2], result = [];
  let enlarge = 4, size = 4, numBits = 3, w, val = next(0), position = reset, index = 1;
  const read = n => {
    let bits = 0, power = 1; const max = 2 ** n;
    while (power !== max) {
      const b = val & position; position >>= 1;
      if (position === 0) { position = reset; val = next(index++); }
      if (b > 0) bits |= power; power <<= 1;
    }
    return bits;
  };
  let c;
  switch (read(2)) { case 0: c = String.fromCharCode(read(8)); break; case 1: c = String.fromCharCode(read(16)); break; default: return ''; }
  dict[3] = c; w = c; result.push(c);
  for (;;) {
    if (index > length) return '';
    let code = read(numBits);
    if (code === 0 || code === 1) { dict[size++] = String.fromCharCode(read(code ? 16 : 8)); code = size - 1; if (--enlarge === 0) { enlarge = 2 ** numBits; numBits++; } }
    else if (code === 2) return result.join('');
    let entry;
    if (dict[code] !== undefined) entry = dict[code]; else if (code === size) entry = w + w[0]; else return null;
    result.push(entry);
    dict[size++] = w + entry[0];
    w = entry;
    if (--enlarge === 0) { enlarge = 2 ** numBits; numBits++; }
  }
}
export const LZ_PREFIX = '\u0001LZ';
export const packSave = json => LZ_PREFIX + compress(json, 15, a => String.fromCharCode(a + 32)) + ' ';
export function unpackSave(raw) {
  if (!raw?.startsWith(LZ_PREFIX)) return raw;                     // alte, unkomprimierte Spielstände
  const d = raw.slice(LZ_PREFIX.length);
  return decompress(d.length, 16384, i => d.charCodeAt(i) - 32);
}
