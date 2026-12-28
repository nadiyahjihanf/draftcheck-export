/* BC 3.3 targeted patch. Keep v10 reconciliation and all SKU findings. */
(function(){
'use strict';
const base=reconcile;
const num=s=>{let t=String(s??'').match(/-?\d[\d.,]*/)?.[0];if(!t)return NaN;if(t.includes(',')&&t.includes('.'))t=t.lastIndexOf('.')>t.lastIndexOf(',')?t.replace(/,/g,''):t.replace(/\./g,'').replace(',','.');else if(t.includes(','))t=t.replace(/,/g,'');return Number(t)};
const same=(a,b)=>Number.isFinite(num(a))&&Number.isFinite(num(b))&&Math.abs(num(a)-num(b))<.011;
function labeled(pdf,re){
 for(const pg of pdf.pages.slice(0,2))for(const it of pg.items){if(!re.test(it.str))continue;
  const own=it.str.match(/:\s*(-?\d[\d.,]*)/);if(own)return {value:own[1],loc:fieldLocation(pg,it)};
  const cells=pg.items.filter(x=>Math.abs(x.y-it.y)<3&&x.x>=it.x+it.width-1).sort((a,b)=>a.x-b.x);
  const cell=cells.find(x=>/\d/.test(x.str)&&!/^\s*\d{1,2}\s*\./.test(x.str));if(cell)return {value:cell.str.match(/-?\d[\d.,]*/)?.[0],loc:fieldLocation(pg,cell)};
 }return null;
}
function palletDraft(pdf){for(const pg of pdf.pages.slice(0,2))for(const it of pg.items){let m=it.str.match(/(\d[\d.,]*)\s*(PALLET|PLT)\b/i);if(m)return {value:m[1],loc:fieldLocation(pg,it)}}return null}
function plTotal(refs){for(const doc of refs.pdfTexts){if(!/\bPL\b|PACKING\s*LIST/i.test(doc.name+' '+doc.text.slice(0,300)))continue;
 const s=doc.text;const patterns=[/TOTAL\s*(?:NO\.?\s*OF\s*)?(?:PACKAGES?|PALLETS?|PKGS?)\s*[:=]?\s*(\d[\d.,]*)/i,/(\d[\d.,]*)\s*(?:PALLETS?|PACKAGES?|PKGS?)\s*(?:IN\s*TOTAL|TOTAL)\b/i,/(?:TOTAL\s*PACKING|TOTAL\s*PACKED)\s*[:=]?\s*(\d[\d.,]*)/i];
 for(const re of patterns){const m=s.match(re);if(m)return {value:m[1],source:doc.name}}}
 return null;
}
function apply(pdf,refs){const shipment=(pdf.text.match(/\bECIS\d{5}\b/i)||[])[0]?.toUpperCase();if(!shipment)return;
 const barang=labeled(pdf,/\b(?:33\.?\s*)?Nilai\s*Barang\b/i),fob=labeled(pdf,/\b(?:34\.?\s*)?FOB\b/i);
 const pallet=palletDraft(pdf);const rows=[...refs.brf.values()].filter(r=>r.shipment===shipment);const brfValid=rows.length>0&&rows.every(r=>r.pallet!==''&&r.pallet!==null&&Number.isFinite(Number(r.pallet)));
 const brf=brfValid?{value:String(rows.reduce((s,r)=>s+Number(r.pallet),0)),source:'BRF '+shipment+' (total pallet per ECIS)'}:null;
 const pl=plTotal(refs);const reference=brf||pl;
 function update(f,value,ref,source,loc,note){f.draft=value?.value??'Tidak ditemukan';f.ref=ref?.value??'Tidak tersedia';f.status=value&&ref?(same(value.value,ref.value)?'green':'red'):'yellow';f.source=source;f.note=note;f.loc=value?.loc||f.loc}
 let seen={barang:false,fob:false,pallet:false};
 for(const f of findings){
 if(/^Header\s*·\s*(?:33\.?\s*)?Nilai\s*Barang/i.test(f.field)||/^Total nilai$/i.test(f.field)){update(f,barang,fob,'Draft BC 3.3: FOB',barang?.loc,'Nilai Barang = FOB');seen.barang=true}
 else if(/^Header\s*·\s*(?:34\.?\s*)?FOB/i.test(f.field)){update(f,fob,barang,'Draft BC 3.3: Nilai Barang',fob?.loc,'FOB = Nilai Barang');seen.fob=true}
 else if(/^Jumlah pallet$/i.test(f.field)||/^Header\s*·.*(?:JUMLAH PETI|JENIS,\s*JUMLAH)/i.test(f.field)){update(f,pallet,reference,reference?.source||'BRF per ECIS / PL total packages tidak tersedia',pallet?.loc,'Pallet dibandingkan dengan total pallet BRF untuk ECIS yang sama; jika tidak ada, total packages PL');seen.pallet=true}
 }
 function extra(field,value,ref,source,note){findings.push({field,draft:value?.value??'Tidak ditemukan',ref:ref?.value??'Tidak tersedia',source,status:value&&ref?(same(value.value,ref.value)?'green':'red'):'yellow',loc:value?.loc||null,note})}
 if(!seen.barang)extra('Header · Nilai Barang',barang,fob,'Draft BC 3.3: FOB','Nilai Barang = FOB');
 if(!seen.fob)extra('Header · FOB',fob,barang,'Draft BC 3.3: Nilai Barang','FOB = Nilai Barang');
 if(!seen.pallet)extra('Jumlah pallet',pallet,reference,reference?.source||'BRF / PL belum terbaca','Per ECIS, bukan total seluruh BRF');
}
reconcile=function(pdf,refs){
    const result=base(pdf,refs);
    apply(pdf,refs);
    // Hapus pemeriksaan header gabungan Berat Bersih dan FOB
    for(let i=findings.length-1;i>=0;i--){
        const label=String(findings[i].field||'');
        if(
            /^Header\s*·/i.test(label) &&
            /Berat\s+Bersih/i.test(label) &&
            /FOB/i.test(label)
        ){
            findings.splice(i,1);
        }
    }
    // Remove ONLY header findings whose marker is placed on the 48-53 column-title row.
    // This does not remove 46/47, or SKU-level findings below the headings.
    const titleRows = new Map();
    for (const pg of pdf.pages) {
        const ys = pg.items.filter(it =>
            /(?:^|\s)(?:49|50|51|52|53)\s*\./.test(it.str) ||
            /Pos\s*Tarif\s*\/\s*HS/i.test(it.str) ||
            /HE\s*Barang/i.test(it.str)
        ).map(it => it.y);
        if (ys.length) titleRows.set(pg.n, ys);
    }
    findings = findings.filter(f => {
        if (!/^Header\s*·/i.test(String(f.field || ''))) return true;
        const label = String(f.field).replace(/^Header\s*·\s*/, '');
        if (/(?:^|\s)(?:48|49|50|51|52|53)\s*\./.test(label) ||
            /Pos\s*Tarif|HE\s*Barang|Nilai\s*barang\s*-\s*FOB/i.test(label) ||
            (/Berat\s*bersih/i.test(label) && /FOB/i.test(label))) return false;
        if (!f.loc) return true;
        const ys = titleRows.get(f.loc.n) || [];
        return !ys.some(y => Math.abs(f.loc.y - y) <= 8);
    });
    // Judul kolom 48–53 tidak dianggap salah
for (const f of findings) {
    const label = String(f.field || '');

    if (
        /^Header\s*·/i.test(label) &&
        (
            /(?:48|49|50|51|52|53)\s*\./.test(label) ||
            /Berat\s*bersih.*FOB/i.test(label) ||
            /Nilai\s*barang\s*-\s*FOB/i.test(label)
        )
    ) {
        f.status = 'yellow';
        f.note = 'Judul kolom, tidak perlu diperiksa';
    }
}
    return result;
};
})();
