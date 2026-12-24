from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from io import BytesIO
import json, re, cgi, os
from pypdf import PdfReader
from docx import Document
from openpyxl import load_workbook

ROOT=Path(__file__).parent
MAX=25*1024*1024
FIELDS={
 'Invoice No.':r'(?:invoice\s*(?:no\.?|number|#)|inv\s*no\.?)\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{3,})',
 'PO No.':r'(?:purchase\s*order|po\s*(?:no\.?|number|#))\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{3,})',
 'Container No.':r'(?:container\s*(?:no\.?|number|#))\s*[:#-]?\s*([A-Z]{4}\s?\d{7})',
 'Seal No.':r'(?:seal\s*(?:no\.?|number|#))\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{3,})',
 'Total Cartons':r'(?:total\s*(?:cartons|ctns|packages))\s*[:#-]?\s*([\d,.]+)',
 'Gross Weight':r'(?:gross\s*weight|g\.w\.)\s*[:#-]?\s*([\d,.]+)',
 'Net Weight':r'(?:net\s*weight|n\.w\.)\s*[:#-]?\s*([\d,.]+)',
 'CBM':r'(?:total\s*)?(?:cbm|volume)\s*[:#-]?\s*([\d,.]+)'
}
def read_file(name,data):
 ext=Path(name).suffix.lower()
 if ext=='.pdf':
  reader=PdfReader(BytesIO(data));return '\n'.join(p.extract_text() or '' for p in reader.pages)
 if ext=='.docx':
  d=Document(BytesIO(data));lines=[p.text for p in d.paragraphs]
  for table in d.tables:
   for row in table.rows:lines.append(' | '.join(c.text for c in row.cells))
  return '\n'.join(lines)
 if ext=='.xlsx':
  w=load_workbook(BytesIO(data),read_only=True,data_only=True)
  try:return '\n'.join(' '.join(str(c) for c in row if c is not None) for sh in w for row in sh.iter_rows(values_only=True))
  finally:w.close()
 if ext in ('.txt','.csv'):return data.decode('utf-8-sig',errors='replace')
 raise ValueError('Format belum didukung: '+ext)
def extract(t):return {k:(m.group(1) if (m:=re.search(v,t,re.I)) else '') for k,v in FIELDS.items()}
def norm(t):return re.sub(r'\s+','',t).upper()
class Handler(BaseHTTPRequestHandler):
 def respond(self,status,data,typ='application/json'):
  body=json.dumps(data,ensure_ascii=False).encode() if isinstance(data,dict) else data
  self.send_response(status);self.send_header('Content-Type',typ);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def do_GET(self):
  if self.path!='/':return self.respond(404,{'error':'Not found'})
  self.respond(200,(ROOT/'index.html').read_bytes(),'text/html; charset=utf-8')
 def do_POST(self):
  if self.path!='/api/check':return self.respond(404,{'error':'Not found'})
  try:
   size=int(self.headers.get('Content-Length','0'))
   if size<=0 or size>MAX:return self.respond(413,{'error':'Ukuran total maksimal 25 MB'})
   form=cgi.FieldStorage(fp=self.rfile,headers=self.headers,environ={'REQUEST_METHOD':'POST','CONTENT_TYPE':self.headers.get('Content-Type',''),'CONTENT_LENGTH':str(size)})
   texts={};issues=[]
   for group in ('draft','support'):
    files=form[group] if group in form else []
    if not isinstance(files,list):files=[files]
    if not files:return self.respond(400,{'error':'Kedua kelompok dokumen wajib diisi'})
    parts=[]
    for f in files:
     try:
      text=read_file(f.filename or '',f.file.read())
      if not text.strip():issues.append(f'{f.filename}: tidak ada teks yang terbaca (mungkin PDF hasil scan)')
      parts.append(text)
     except Exception as e:issues.append(f'{f.filename}: {str(e)}')
    texts[group]='\n'.join(parts)
   a,b=extract(texts['draft']),extract(texts['support'])
   rows=[]
   for key in FIELDS:
    status='yellow' if not a[key] or not b[key] else ('green' if norm(a[key])==norm(b[key]) else 'red')
    rows.append({'field':key,'draft':a[key] or 'Tidak ditemukan','support':b[key] or 'Tidak ditemukan','status':status})
   self.respond(200,{'rows':rows,'issues':issues})
  except Exception as e:self.respond(400,{'error':str(e)})
if __name__=='__main__':
 print('Buka http://localhost:8000');ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','8000'))),Handler).serve_forever()
