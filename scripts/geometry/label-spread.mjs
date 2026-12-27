/**
 * Развод подписей: подпись зоны уходит с меток, их подписей и гербов на свободное место рядом.
 * Чистая геометрия без PIXI, все координаты в единицах холста.
 */

/** Прямоугольники по клеткам сетки: проверка смотрит только соседние, а не все метки карты. */
export class Boxes {
  constructor(bin) {
    this.bin = bin;
    this.map = new Map();
  }

  _each(x, y, w, h, fn) {
    const b = this.bin;
    for ( let i = Math.floor((x - (w / 2)) / b); i <= Math.floor((x + (w / 2)) / b); i++ ) {
      for ( let j = Math.floor((y - (h / 2)) / b); j <= Math.floor((y + (h / 2)) / b); j++ ) fn(`${i}:${j}`);
    }
  }

  /** x, y — центр прямоугольника. */
  add(x, y, w, h) {
    const box = { x, y, w, h };
    this._each(x, y, w, h, k => {
      if ( !this.map.has(k) ) this.map.set(k, []);
      this.map.get(k).push(box);
    });
  }

  /** Какую площадь прямоугольника уже занимают другие. */
  covered(x, y, w, h) {
    const seen = new Set();
    let sum = 0;
    this._each(x, y, w, h, k => {
      for ( const b of this.map.get(k) ?? [] ) {
        if ( seen.has(b) ) continue;
        seen.add(b);
        const dx = Math.min(x + (w / 2), b.x + (b.w / 2)) - Math.max(x - (w / 2), b.x - (b.w / 2));
        const dy = Math.min(y + (h / 2), b.y + (b.h / 2)) - Math.max(y - (h / 2), b.y - (b.h / 2));
        if ( dx > 0 && dy > 0 ) sum += dx * dy;
      }
    });
    return sum;
  }
}

/** Доля подписи, которую можно накрыть, не двигая её: края букв и обводка друг другу не мешают. */
const FREE = 0.04;
/** У надписи из отдельных букв и одна закрытая буква мешает читать, поэтому порог ниже, а цена выше. */
const FREE_LETTERS = 0.01;

/**
 * Лучший сдвиг подписи. parts — прямоугольники букв или строки целиком на исходном месте,
 * shifts — варианты сдвига [dx, dy] от ближнего к дальнему, unit — радиус гекса.
 * outside(dx, dy) — какая доля подписи окажется за границей зоны, если её сдвинуть.
 */
export function bestShift(parts, shifts, boxes, unit, outside = () => 0) {
  const area = parts.reduce((n, p) => n + (p.w * p.h), 0) || 1;
  const curved = parts.length > 1, free = curved ? FREE_LETTERS : FREE;
  let best = [0, 0], cost = Infinity;
  for ( const [dx, dy] of [[0, 0], ...shifts] ) {
    const hit = parts.reduce((n, p) => n + boxes.covered(p.x + dx, p.y + dy, p.w, p.h), 0) / area;
    const far = Math.hypot(dx, dy) / unit;
    if ( !far && hit <= free ) return [0, 0];
    const c = (Math.max(0, hit - free) * (curved ? 40 : 10)) + (far * 0.15) + (far ? outside(dx, dy) * (curved ? 1.5 : 3) : 0);
    if ( c < cost - 1e-6 ) { cost = c; best = [dx, dy]; }
  }
  return best;
}
