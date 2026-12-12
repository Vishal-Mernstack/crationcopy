import http from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import ExcelJS from 'exceljs';
import {openStore,fail} from './store.mjs';
const root=dirname(fileURLToPath(import.meta.url));
const path=process.env.DB_PATH||resolve(root,'data/crm.sqlite');mkdirSync(dirname(path),{recursive:true});
const store=openStore(path);
if(!store.get('SELECT id FROM users LIMIT 1')){
 if(!process.env.ADMIN_PASSWORD||!process.env.ADMIN_EMAIL){console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (minimum 12 characters) to initialize the CRM.');process.exit(1);}
 store.createUser({name:process.env.ADMIN_NAME||'Administrator',email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD,role:'admin'});
}
const secure=process.env.COOKIE_SECURE==='true';
const cookie=(token,maxAge=43200)=>'session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(secure?'; Secure':'');
const token=req=>req.headers.cookie?.match(/(?:^|; )session=([a-f0-9]{64})/)?.[1];
const attempts=new Map();
async function body(req,max=25*1024*1024){
 let chunks=[],size=0;for await(const c of req){size+=c.length;if(size>max)fail('Request too large',413);chunks.push(c);}return Buffer.concat(chunks);
}
async function json(req){if(!req.headers['content-type']?.startsWith('application/json'))fail('JSON required',415);try{return JSON.parse((await body(req)).toString('utf8'));}catch(e){if(e.status)throw e;fail('Invalid JSON');}}
const aliases={name:['name','customername','leadname','fullname','studentname','candidate name','student','candidate','contactname'],phone:['phone','phonenumber','phoneno','phnno','mobile','mobileno','mobilenumber','customerphone','contactnumber','contactno','number','whatsappnumber'],email:['email','emailid','customeremail','emailaddress'],course:['course','product','program','programme','interest'],source:['source','leadsource','channel']};
const key=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
function mapRows(rows){if(rows.length<2)fail('File needs a header and data rows');const headers=rows[0].map(key),indexes=Object.fromEntries(Object.entries(aliases).map(([k,a])=>[k,headers.findIndex(h=>a.map(key).includes(h))]));if(indexes.name<0||indexes.phone<0)fail('Required headers: Name and Phone (or recognized variants).');return rows.slice(1).filter(r=>r.some(v=>String(v??'').trim())).map(r=>Object.fromEntries(Object.entries(indexes).map(([k,i])=>[k,i<0?'':r[i]??''])));}
function parseCSV(text){const rows=[];let row=[],v='',quoted=false;text=text.replace(/^\uFEFF/,'');for(let i=0;i<text.length;i++){let c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){v+='"';i++;}else if(c==='"')quoted=false;else v+=c;}else if(c==='"'&&v==='')quoted=true;else if(c===','){row.push(v);v='';}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(v);rows.push(row);row=[];v='';}else v+=c;}if(quoted)fail('Unclosed CSV quote');if(v||row.length){row.push(v);rows.push(row);}return rows;}
async function importFile(req){const data=await body(req,10*1024*1024);const fmt=req.headers['x-file-format'];if(fmt==='csv')return mapRows(parseCSV(data.toString('utf8')));if(fmt==='xlsx'){const wb=new ExcelJS.Workbook();try{await wb.xlsx.load(data);}catch{fail('Invalid Excel workbook');}const sheet=wb.worksheets[0];if(!sheet||sheet.rowCount>20001||sheet.columnCount>100)fail('Excel first sheet must have at most 20,000 data rows and 100 columns');const rows=[];sheet.eachRow({includeEmpty:false},row=>{rows.push(Array.from({length:sheet.columnCount},(_,i)=>{const c=row.getCell(i+1);return typeof c.value==='number'?String(c.value):c.text;}));});return mapRows(rows);}fail('Upload CSV or XLSX',415);}
const assets={'/':'index.html','/app.js':'app.js','/styles.css':'styles.css'};
const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 try{
 const url=new URL(req.url,'http://local'),p=url.pathname,m=req.method;
 if(m==='GET'&&assets[p]){const f=assets[p];res.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.css':'text/css'}[extname(f)]+'; charset=utf-8','Cache-Control':'no-cache'});return res.end(readFileSync(resolve(root,'public',f)));}
 if(!p.startsWith('/api/'))return send(404,{error:'Not found'});
 if(m!=='GET'&&req.headers['x-crm-request']!=='1')fail('Invalid request origin',403);
 if(p==='/api/login'&&m==='POST'){const ip=req.socket.remoteAddress,entry=attempts.get(ip)||{n:0,until:Date.now()+60000};if(entry.until<Date.now()){entry.n=0;entry.until=Date.now()+60000;}entry.n++;attempts.set(ip,entry);if(entry.n>15)fail('Too many attempts. Wait a minute.',429);const b=await json(req),r=store.login(b.email,b.password);attempts.delete(ip);res.setHeader('Set-Cookie',cookie(r.token));return send(200,r.user);}
 const user=store.session(token(req));if(!user)fail('Sign in required',401);
 if(p==='/api/me'&&m==='GET')return send(200,user);
 if(p==='/api/logout'&&m==='POST'){store.logout(token(req));res.setHeader('Set-Cookie',cookie('',0));return send(200,{ok:true});}
 if(p==='/api/users'&&m==='GET')return send(200,store.users(user));
 if(p==='/api/users'&&m==='POST'){if(user.role!=='admin')fail('Administrator access required',403);return send(201,store.createUser(await json(req)));}
 if(p==='/api/summary'&&m==='GET')return send(200,store.summary(user));
 if(p==='/api/leads'&&m==='GET')return send(200,store.list(user,Object.fromEntries(url.searchParams)));
 if(p==='/api/leads'&&m==='POST')return send(201,store.importRows(user,[await json(req)]));
 if(p==='/api/import'&&m==='POST'){if(user.role!=='admin')fail('Administrator access required',403);return send(200,store.importRows(user,await importFile(req)));}
 if(p==='/api/assign'&&m==='POST'){const b=await json(req);return send(200,store.assign(user,b.ids,b.ownerId,b.reason));}
 if(p==='/api/report/daily'&&m==='GET')return send(200,store.dailyReport(user,url.searchParams.get('start'),url.searchParams.get('end')));
 if(p==='/api/report'&&m==='GET')return send(200,store.report(user,url.searchParams.get('start'),url.searchParams.get('end')));
 const match=p.match(/^\/api\/leads\/(\d+)(\/work)?$/);if(match){const id=Number(match[1]);if(m==='GET'&&!match[2])return send(200,store.detail(user,id));if(m==='POST'&&match[2])return send(200,store.work(user,id,await json(req)));}
 return send(404,{error:'Not found'});
 }catch(e){if(!e.status)console.error(e);if(!res.headersSent)send(e.status||500,{error:e.status?e.message:'Unexpected server error'});else res.end();}
});
server.requestTimeout=30000;server.listen(Number(process.env.PORT)||3000,process.env.HOST||'0.0.0.0',()=>console.log('Leadflow CRM running on port '+server.address().port));
