/* DraftCheck BC 3.3: small, additive correction loaded AFTER patch_bc33.js.
   Does not touch BC 3.0, SKU matching, PDF drawing, or button handlers. */
(function () {
  'use strict';
  const previous = reconcile;
  const parse = s => {
    let v = String(s ?? '').match(/-?\d[\d.,]*/)?.[0];
    if (!v) return NaN;
    if (v.includes(',') && v.includes('.')) v = v.lastIndexOf('.') > v.lastIndexOf(',') ? v.replace(/,/g, '') : v.replace(/\./g, '').replace(',', '.');
    else if (v.includes(',')) v = v.replace(/,/g, '');
    return Number(v);
  };
  function field(pdf, code, name) {
    const label = new RegExp('(?:^|\\s)' + code + '\\s*\\.?\\s*' + name + '(?:\\b|\\s|:)', 'i');
    for (const pg of pdf.pages.slice(0, 3)) {
      for (const it of pg.items) {
        if (!label.test(it.str)) continue;
        const own = it.str.match(/:\s*(-?\d[\d.,]*)/);
        if (own) return { value: own[1], loc: fieldLocation(pg, it) };
        const neighbors = pg.items.filter(x => Math.abs(x.y - it.y) < 3 && x.x > it.x + it.width)
          .sort((a, b) => a.x - b.x);
        const value = neighbors.find(x => /^\s*:?\s*-?\d[\d.,]*\s*$/.test(x.str));
        if (value) return { value: value.str.match(/-?\d[\d.,]*/)[0], loc: fieldLocation(pg, value) };
      }
    }
    return null;
  }
  reconcile = function (pdf, refs) {
    const result = previous(pdf, refs);
    if (!/^ECIS\d+$/i.test(result.shipment || '')) return result;
    const a = field(pdf, '33', 'Nilai\\s*Barang');
    const b = field(pdf, '34', 'FOB');
    // Identify the header row by its own labels, not by SKU or arbitrary numbers.
    const headingRows = new Map();
    for (const pg of pdf.pages) {
      const ys = pg.items.filter(it => /(?:^|\s)(?:49|50|51|52|53)\s*\./.test(it.str) ||
        /Pos\s*Tarif\s*\/\s*HS|HE\s*Barang/i.test(it.str)).map(it => it.y);
      if (ys.length) headingRows.set(pg.n, ys);
    }
    findings = findings.filter(f => {
      if (!/^Header\s*·|^Total nilai$/i.test(String(f.field))) return true;
      const text = String(f.field);
      if (/(?:^|\s)(?:48|49|50|51|52|53)\s*\.|Pos\s*Tarif|HE\s*Barang|Nilai\s*barang\s*-\s*FOB/i.test(text)) return false;
      if (/Berat\s*bersih/i.test(text) && /FOB/i.test(text)) return false;
      const ys = headingRows.get(f.loc?.n) || [];
      return !ys.some(y => Math.abs(f.loc.y - y) <= 12);
    });
    // Replace only the two shipment-level value comparisons with field 33 vs 34.
    findings = findings.filter(f => !/^Header\s*·\s*(?:33\.?\s*)?Nilai\s*Barang\b|^Header\s*·\s*(?:34\.?\s*)?FOB\b|^Total nilai$/i.test(f.field));
    for (const [title, left, right] of [['33. Nilai Barang', a, b], ['34. FOB', b, a]]) {
      const valid = left && right && Number.isFinite(parse(left.value)) && Number.isFinite(parse(right.value));
      findings.push({field:title, draft:left?.value ?? 'Tidak terbaca', ref:right?.value ?? 'Tidak terbaca',
        source:'Draft BC 3.3: field 33 dibandingkan field 34',
        status:valid ? (Math.abs(parse(left.value) - parse(right.value)) <= 0.011 ? 'green' : 'red') : 'yellow',
        loc:left?.loc || null, note:'Hanya nilai ringkasan, bukan judul kolom 53'});
    }
    return result;
  };
})();
