/* BC 3.0: koreksi pembacaan Quantity dan Net Weight dari PL.
   Tidak memodifikasi reconcile() / patch_bc33.js. */
(function () {
  'use strict';
  const baseBC30 = reconcileBCStructured;
  const toNum = raw => {
    let s = String(raw ?? '').replace(/[^0-9.,-]/g, '');
    if (!s) return NaN;
    if (s.includes(',') && s.includes('.')) s = s.lastIndexOf('.') > s.lastIndexOf(',') ? s.replace(/,/g,'') : s.replace(/\./g,'').replace(',','.');
    else if (s.includes(',')) s = s.replace(/,/g,'');
    return Number(s);
  };
  const fmt = n => Number.isFinite(n) ? String(Math.round(n*10000)/10000) : null;
  const skuPattern = /\b\d{7,8}\b/g;
  function parsePL(text) {
    // Baris produk: SKU, deskripsi, CTN, PCS, berat satuan, CBM satuan.
    // Total NW/GW/CBM biasanya ada sebelum baris WSI HTS.
    const normalized = String(text || '').replace(/\s+/g,' ');
    const starts = [...normalized.matchAll(/\b(\d{7,8})\b(?=\s+[A-Z][A-Z0-9/\s-]{3,100}?\s+\d+\s+\d+\s+[\d,.]+\s+[\d,.]+)/g)];
    const sums = new Map();
    for (let i=0;i<starts.length;i++) {
      const sku=starts[i][1], begin=starts[i].index;
      const end=i+1<starts.length?starts[i+1].index:normalized.length;
      const section=normalized.slice(begin,end);
      // Cari dua kolom kuantitas setelah deskripsi. Angka NW satuan diikuti GW satuan dan CBM.
      const row=section.match(/^\d{7,8}\s+(.+?)\s+(\d+)\s+(\d+)\s+([\d,.]+)\s+([\d,.]+)\s+([\d,.]+)/);
      if(!row)continue;
      const qty=Number(row[3]);
      if(!Number.isFinite(qty)||qty<=0||qty!==Number(row[2]))continue;
      const remainder=section.slice(row[0].length);
      // Total NW/GW/CBM: tiga nilai setelah daftar bahan, sebelum WSI HTS.
      const beforeHTS=remainder.split(/WSI\s*HTS/i)[0];
      const triples=[...beforeHTS.matchAll(/([\d,]+\.\d{3})\s+([\d,]+\.\d{3})\s+([\d,]+\.\d{5,6})/g)];
      const triple=triples[triples.length-1];
      if(!triple)continue;
      const nw=toNum(triple[1]), gw=toNum(triple[2]);
      const unitNW=toNum(row[4]);
      if(!Number.isFinite(nw)||!Number.isFinite(gw)||Math.abs(nw-unitNW*qty)>0.1)continue;
      const previous=sums.get(sku)||{qty:0,nw:0,rows:0};
      previous.qty+=qty;previous.nw+=nw;previous.rows++;
      sums.set(sku,previous);
    }
    return sums;
  }
  function replaceCheck(sku,field,ref,source) {
    const match=findings.filter(f=>f.field.startsWith(sku+' · ') &&
      (field==='Quantity'?/· Quantity$/i.test(f.field):/· (NW|Net Weight)$/i.test(f.field)));
    for(const f of match) {
      f.ref=fmt(ref)??'Tidak tersedia';
      const d=toNum(f.draft);
      f.status=Number.isFinite(d)&&Number.isFinite(ref)?Math.abs(d-ref)<.011?'green':'red':'yellow';
      f.source=source;
      f.note='PL: total per SKU, termasuk baris SKU berulang';
    }
    return match.length;
  }
  reconcileBCStructured = async function (pdf, files) {
    const result=await baseBC30(pdf,files);
    if(!/KODE\s*BARANG\s*:/i.test(pdf.text))return result;
    const plFile=files.find(f=>/\.pdf$/i.test(f.name)&&/(?:^|\W)PL(?:\W|$)|PACKING/i.test(f.name));
    if(!plFile)return result;
    let pl;
    try { pl=await readPDF(plFile); }
    catch(e){findings.push({field:'BC 3.0 · PL gagal dibaca',draft:e.message,ref:'',source:plFile.name,status:'yellow',loc:null,note:''});return result;}
    const grouped=parsePL(pl.text);
    const draftRows=bcRows(pdf);
    for(const row of draftRows) {
      const r=grouped.get(row.sku);
      if(!r)continue; // Jangan menebak bila format PL berbeda.
      replaceCheck(row.sku,'Quantity',r.qty,plFile.name+' ('+r.rows+' baris SKU)');
      replaceCheck(row.sku,'NW',r.nw,plFile.name+' ('+r.rows+' baris SKU)');
    }
    return result;
  };
  // Parser exposed for isolated test only, no application UI changes.
  window.DraftCheckBC30Test = {parsePL};
})();
