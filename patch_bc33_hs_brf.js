/* DraftCheck BC 3.3: flexible BRF column mapping and HS code check.
   Load AFTER patch_bc33.js. BC 3.0 is not modified. */
(function () {
  'use strict';
  const oldReferences = references;
  const oldReconcile = reconcile;
  const norm = v => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const hsNorm = v => String(v ?? '').replace(/\D/g, '');
  const num = v => Number(String(v ?? '').replace(/,/g, ''));
  function column(headers, names) {
    return headers.findIndex(h => names.includes(norm(h)));
  }
  references = async function (files) {
    const result = await oldReferences(files);
    const sheets = files.filter(f => /\.xlsx$/i.test(f.name));
    if (!sheets.length) return result;
    const mapped = new Map();
    for (const f of sheets) {
      try {
        const wb = XLSX.read(await f.arrayBuffer(), {type:'array'});
        for (const name of wb.SheetNames) {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], {header:1, defval:''});
          const hi = rows.findIndex(r => column(r,['CSM','CSM#','CONSIGNMENTID']) >= 0 && column(r,['ARTICLE','ARTICLE#','SKU']) >= 0);
          if (hi < 0) continue;
          const h = rows[hi];
          const c = {
            shipment:column(h,['CSM','CSM#','CONSIGNMENTID']),
            sku:column(h,['ARTICLE','ARTICLE#','SKU']),
            description:column(h,['PRODUCTDESCRIPTION','DESCRIPTION']),
            pallet:column(h,['#OFPALLETS','OFPALLETS','PALLETS']),
            qty:column(h,['QTT','QTY','QUANTITY']),
            amount:column(h,['ROWVALUE','TOTALAMOUNT','AMOUNT']),
            nw:column(h,['NW','NETWEIGHT']), gw:column(h,['GW','GROSSWEIGHT']),
            cbm:column(h,['GROSSCBM','GROSSVOLUME']),
            netcbm:column(h,['NETCBM']),
            hs:column(h,['HSCODE','HS'])
          };
          // In W2701 the monetary total is K, immediately before NW (L).
          if (c.amount < 0 && c.nw >= 2 && norm(h[c.nw-2]) === '') c.amount = c.nw-1;
          for (let i=hi+1;i<rows.length;i++) {
            const r=rows[i];
            const shipment=String(r[c.shipment] ?? '').trim().toUpperCase();
            const sku=String(r[c.sku] ?? '').trim().replace(/\.0$/, '');
            if (!/^ECIS\d+$/.test(shipment) || !/^\d{8}$/.test(sku)) continue;
            const get=k => c[k]>=0 ? r[c[k]] : '';
            const key=shipment+'|'+sku;
            if (mapped.has(key)) { result.warnings.push('SKU duplikat di BRF: '+key+'; perlu verifikasi'); continue; }
            mapped.set(key,{shipment,sku,description:get('description'),pallet:get('pallet'),qty:get('qty'),amount:get('amount'),nw:get('nw'),gw:get('gw'),netcbm:get('netcbm'),cbm:get('cbm'),hs:get('hs'),row:i+1,filename:f.name});
          }
        }
      } catch(e) { result.warnings.push('Parser BRF '+f.name+': '+e.message); }
    }
    if (mapped.size) {
      result.brf = mapped;
      result.warnings = result.warnings.filter(w => !/Duplikat artikel/.test(w));
    }
    return result;
  };
  reconcile = function (pdf,refs) {
    const output = oldReconcile(pdf,refs);
    const shipment=output.shipment;
    for (const f of findings) {
      if (!/\s·\sHS Code$/.test(f.field)) continue;
      const sku=f.field.split(' · ')[0];
      const b=refs.brf.get(shipment+'|'+sku);
      const draft=hsNorm(f.draft);
      const reference=hsNorm(b?.hs);
      f.ref=b?.hs ? String(b.hs) : 'Tidak tersedia';
      f.source=b ? b.filename+' · row '+b.row+' · HS Code BRF' : 'HS Code BRF tidak ditemukan';
      if (!b || !reference || !draft || draft.length!==8 || reference.length!==8) {
        f.status='yellow'; f.note='HS Code tidak lengkap atau tidak terbaca';
      } else {
        f.status=draft===reference?'green':'red';
        f.note='Perbandingan HS 8 digit setelah menghapus tanda titik';
      }
    }
    return output;
  };
})();
