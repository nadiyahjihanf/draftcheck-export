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
// Exclude column headings 48-53 without suppressing actual goods rows.
function isColumnHeading(f) {
    if (!/^Header\s*·/i.test(String(f.field || ''))) return false;
    const label = String(f.field).replace(/^Header\s*·\s*/i, '').trim();
    return /(?:^|\s)(?:48|49|50|51|52|53)\s*\./.test(label) ||
        /Pos\s*Tarif\s*\/\s*HS/i.test(label) ||
        /HE\s*Barang/i.test(label) ||
        /Jumlah\s*(?:&|dan)\s*jenis\s*satuan/i.test(label) ||
        (/Berat\s*bersih/i.test(label) && /FOB/i.test(label)) ||
        /Nilai\s*barang\s*-\s*FOB/i.test(label) ||
        /^Keterangan\b/i.test(label);
}

function weightAt(pdf, code) {
    const labelRe = new RegExp('(?:^|\\s)' + code + '\\s*\\.?\\s*Berat\\s*(?:Kotor|Bersih)', 'i');
    for (const pg of pdf.pages.slice(0, 3)) {
        for (const item of pg.items) {
            if (!labelRe.test(item.str)) continue;
            const own = item.str.match(/:\s*(-?\d[\d.,]*)/);
            if (own) return { value: own[1], loc: fieldLocation(pg, item) };
            const sameLine = pg.items.filter(x =>
                Math.abs(x.y - item.y) < 3 && x.x > item.x + item.width
            ).sort((a, b) => a.x - b.x);
            const val = sameLine.find(x => /^\s*:?\s*-?\d[\d.,]*\s*$/.test(x.str));
            if (val) return { value: val.str.match(/-?\d[\d.,]*/)[0], loc: fieldLocation(pg, val) };
        }
    }
    return null;
}

function updateWeight(pdf, refs, shipment, code, key, label) {
    const matched = [...refs.brf.values()].filter(r => r.shipment === shipment);
    const valid = matched.length > 0 && matched.every(r =>
        r[key] !== '' && r[key] != null && Number.isFinite(Number(r[key]))
    );
    const value = weightAt(pdf, code);
    const ref = valid ? String(matched.reduce((sum, r) => sum + Number(r[key]), 0)) : null;
    // Remove duplicate or incorrectly mapped 46/47 header findings, not SKU checks.
    for (let i = findings.length - 1; i >= 0; i--) {
        if (new RegExp('^Header\\s*·\\s*' + code + '\\s*\\.?\\s*Berat', 'i').test(findings[i].field)) {
            findings.splice(i, 1);
        }
    }
    findings.push({
        field: code + '. ' + label,
        draft: value?.value ?? 'Tidak terbaca',
        ref: ref ?? 'Tidak tersedia',
        source: 'BRF ' + shipment + ' (total ' + key.toUpperCase() + ')',
        status: value && ref !== null ? (same(value.value, ref) ? 'green' : 'red') : 'yellow',
        loc: value?.loc || null,
        note: 'Total shipment per ECIS; bukan berat per SKU'
    });
}

reconcile = function (pdf, refs) {
    const result = base(pdf, refs);
    apply(pdf, refs);
    // The patch is applied only to the BC 3.3 reconciliation path.
    findings = findings.filter(f => !isColumnHeading(f));
    const shipment = result.shipment;
    if (shipment && /^ECIS\d+$/i.test(shipment)) {
        updateWeight(pdf, refs, shipment, '46', 'gw', 'Berat Kotor');
        updateWeight(pdf, refs, shipment, '47', 'nw', 'Berat Bersih');
    }
    return result;
};
})();
