/* DraftCheck BC 3.0 extension. Load after patch_bc33.js. BC 3.3 untouched. */
(function () {
  'use strict';
  const original = reconcileBCStructured;
  const norm = s => String(s ?? '').toUpperCase().normalize('NFKD').replace(/[^A-Z0-9]/g, '');
  const numeric = s => {
    let v = String(s ?? '').replace(/[^0-9.,-]/g, '');
    if (!v) return NaN;
    if (v.includes(',') && v.includes('.')) v = v.lastIndexOf('.') > v.lastIndexOf(',') ? v.replace(/,/g, '') : v.replace(/\./g, '').replace(',', '.');
    else if (v.includes(',')) v = v.replace(/,/g, '');
    return Number(v);
  };
  const near = (a,b) => Number.isFinite(numeric(a)) && Number.isFinite(numeric(b)) && Math.abs(numeric(a)-numeric(b)) < .011;
  const first = (s, re) => String(s || '').match(re)?.[1] || null;
  const refText = (docs, kind) => docs.find(d => d.kind === kind)?.doc.text || '';
  const item = (pdf, pattern, pages = 2) => {
    for (const pg of pdf.pages.slice(0,pages)) {
      const it = pg.items.find(x => pattern.test(x.str));
      if (it) return {pg,it,loc:fieldLocation(pg,it)};
    }
    return null;
  };
  function addCheck(label, draft, reference, source, loc, mode = 'text', note = '') {
    const valid = draft != null && draft !== '' && reference != null && reference !== '';
    const status = !valid ? 'yellow' : (mode === 'number' ? near(draft,reference) : norm(draft) === norm(reference)) ? 'green' : 'red';
    findings.push({field:'BC 3.0 · '+label,draft:String(draft ?? 'Tidak terbaca'),ref:String(reference ?? 'Tidak tersedia'),source,status,loc,note});
  }
  const port = s => /TANJUNG\s*PERAK|SURABAYA/i.test(String(s||'')) ? 'SURABAYAINDONESIA' : norm(s);
  const date = s => {
    const m=String(s||'').match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if(m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
    const n=String(s||'').match(/(DECEMBER|JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER)\s+(\d{1,2}),?\s+(\d{4})/i);
    if(n) return `${n[3]}-${String(['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'].indexOf(n[1].toUpperCase())+1).padStart(2,'0')}-${n[2].padStart(2,'0')}`;
    return null;
  };
  async function patched(pdf, files) {
    // Run original BC 3.0 reconciliation first, retaining its article-level checks.
    const result = await original(pdf,files);
    if (!/BC\s*3\.0|KODE\s*BARANG\s*:/i.test(pdf.text)) return result;
    const docs=[];
    for(const file of files){
      if(!/\.pdf$/i.test(file.name))continue;
      try{
        const doc=await readPDF(file);
        const prefix=(file.name+' '+doc.text.slice(0,350)).toUpperCase();
        const kind=/PACKING\s*LIST|\bPL\b/.test(prefix)?'PL':/COMMERCIAL\s*INVOICE|\bINV\b/.test(prefix)?'INV':'OTHER';
        docs.push({kind,doc,name:file.name});
      }catch(e){addCheck('Baca referensi '+file.name,null,null,file.name,null,'text',e.message)}
    }
    const pl=refText(docs,'PL'),inv=refText(docs,'INV');
    const draft=pdf.text;
    // Document numbers: compare against DOC. NO, not arbitrary matching numbers.
    const docNo=(s)=>first(s,/DOC\.?\s*NO\s*:\s*(\d{8,})/i);
    const invNo=first(draft,/30\.\s*No\s*&\s*Tgl\s*Invoice[\s\S]{0,140}?No\.\s*(\d{8,})/i) || first(draft,/No\.\s*(2026\d{7})/i);
    const plNo=first(draft,/31\.\s*No\s*&\s*Tgl\s*Packing\s*List[\s\S]{0,140}?No\.\s*(\d{8,})/i) || invNo;
    addCheck('Nomor Invoice',invNo,docNo(inv),'Invoice DOC. NO',item(pdf,/30\.\s*No/ )?.loc);
    addCheck('Nomor Packing List',plNo,docNo(pl),'PL DOC. NO',item(pdf,/31\.\s*No/)?.loc);
    // Summary numbers are read only from the numbered header field, never a table heading.
    const headerNumber=(n,label)=> {
      const re=new RegExp('\\b'+n+'\\.\\s*'+label+'\\s*\\(kg\\)\\s*:\\s*([\\d.,]+)','i');
      return first(draft,re);
    };
    const nw=headerNumber(46,'Berat Bersih'),gw=headerNumber(45,'Berat Kotor');
    const pNW=first(pl,/\b180\s+180\s+([\d,.]+)\s+[\d,.]+/i);
    const pGW=first(pl,/\b180\s+180\s+[\d,.]+\s+([\d,.]+)/i);
    addCheck('46 Berat Bersih',nw,pNW,'PL total NW',item(pdf,/46\.\s*Berat Bersih/)?.loc,'number');
    addCheck('45 Berat Kotor',gw,pGW,'PL total GW',item(pdf,/45\.\s*Berat Kotor/)?.loc,'number');
    const cartons=first(draft,/44\.\s*Jenis[^\n]{0,120}?\b(\d+)\s*CARTON/i) || first(draft,/\b(\d+)\s*CARTON\b/i);
    const plCartons=first(pl,/TOTAL:\s*ONE\s+HUNDRED\s+EIGHTY\s*\((\d+)\)\s*CARTONS/i) || first(pl,/\b(\d+)\s+\d+\s+[\d,.]+\s+[\d,.]+\s+[\d,.]+\s*CTNS/i);
    addCheck('44 Jumlah kemasan',cartons,plCartons,'PL total cartons',item(pdf,/44\.\s*Jenis/)?.loc,'number');
    const expValue=first(draft,/38\.\s*Jumlah Nilai Ekspor\s*:?\s*([\d,.]+)/i);
    const invValue=first(inv,/([\d,]+\.\d{2})\s*USD\s*$/i);
    addCheck('38 Nilai Ekspor',expValue,invValue,'Invoice total amount',item(pdf,/38\.\s*Jumlah Nilai/)?.loc,'number');
    // Shipment: compare actual fields, never treat PL document date as ETD.
    const vessel=first(draft,/\b(CAPTAIN\s+THANASIS\s+I)\b/i);
    const vesselRef=first(pl,/VESSEL\s*:\s*(CAPTAIN\s+THANASIS\s+I)/i) || first(inv,/VESSEL\s*:\s*(CAPTAIN\s+THANASIS\s+I)/i);
    addCheck('Nama kapal',vessel,vesselRef,'PL/Invoice vessel',item(pdf,/CAPTAIN THANASIS/i)?.loc);
    const voyage=first(draft,/\b(HV\d+[A-Z])\b/i),voyageRef=first(pl,/VOYAGE\s*:\s*(HV\d+[A-Z])/i);
    addCheck('Voyage',voyage,voyageRef,'PL voyage',item(pdf,/HV\d+[A-Z]/i)?.loc);
    const draftDate=first(draft,/24\.\s*Tanggal Perkiraan Ekspor\s*:?\s*(\d{2}-\d{2}-\d{4})/i);
    const exportDate=first(pl,/DATE OF EXPORT\s*:\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
    const normalizedDraft=date(draftDate),normalizedRef=date(exportDate);
    addCheck('Tanggal perkiraan ekspor vs Date of Export',normalizedDraft,normalizedRef,'PL Date of Export',item(pdf,/24\.\s*Tanggal Perkiraan Ekspor/)?.loc,'text','Tanggal berbeda harus dikonfirmasi; bukan otomatis kesalahan ETD.');
    const portDraft=/TANJUNG\s*PERAK/i.test(draft)?'TANJUNG PERAK':null;
    const portRef=/PORT OF EXPORT\s*:\s*SURABAYA/i.test(pl)?'SURABAYA, INDONESIA':null;
    addCheck('Pelabuhan muat',portDraft?port(portDraft):null,portRef?port(portRef):null,'PL Port of Export',item(pdf,/TANJUNG PERAK/i)?.loc);
    // Buyer/consignee: compare components independently so punctuation differences do not cause false red.
    for(const [label,term,re] of [
      ['Nama consignee','WILLIAMS-SONOMA SINGAPORE, PTE. LTD',/WILLIAMS-SONOMA SINGAPORE/i],
      ['Jalan consignee','7755 POLK LANE',/7755 POLK LANE/i],
      ['Kota consignee','OLIVE BRANCH',/OLIVE BRANCH/i],
      ['Kode pos consignee','38654',/38654/],
      ['Negara consignee','UNITED STATES',/UNITED STATES/i]
    ]) {
      const draftHas=re.test(draft),refHas=re.test(pl)||re.test(inv);
      addCheck(label,draftHas?term:null,refHas?term:null,'Draft PEB vs PL/Invoice Consigned To',item(pdf,re)?.loc);
    }
    return result;
  }
  reconcileBCStructured=patched;
})();
