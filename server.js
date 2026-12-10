require('dotenv').config();
const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';
const dataDir = path.join(__dirname, 'data');
const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(dataDir, {recursive:true}); fs.mkdirSync(uploadDir, {recursive:true});
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  if (isProd) throw new Error('Set SESSION_SECRET to a random value of at least 32 characters.');
  process.env.SESSION_SECRET = 'local-development-secret-change-before-deploy-123456';
}
const db = new Database(path.join(dataDir, 'slotforge.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tournaments(id INTEGER PRIMARY KEY, name TEXT NOT NULL, game_type TEXT NOT NULL DEFAULT 'BR', mode TEXT NOT NULL, map TEXT NOT NULL, entry_fee INTEGER NOT NULL, prize_pool INTEGER NOT NULL, slots_total INTEGER NOT NULL, match_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', room_id TEXT, room_password TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS applications(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), tournament_id INTEGER NOT NULL REFERENCES tournaments(id), player_name TEXT NOT NULL, uid TEXT NOT NULL, team_name TEXT, payment_method TEXT NOT NULL, sender_number TEXT NOT NULL, trx_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(tournament_id, uid));
CREATE TABLE IF NOT EXISTS wallet_requests(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), amount INTEGER NOT NULL, payment_method TEXT NOT NULL, sender_number TEXT NOT NULL, trx_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS wallet_ledger(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), amount INTEGER NOT NULL, kind TEXT NOT NULL, reference_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, image_path TEXT, urgent INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS advertisements(id INTEGER PRIMARY KEY, title TEXT NOT NULL DEFAULT '', image_path TEXT NOT NULL, target_url TEXT, position TEXT NOT NULL DEFAULT 'home', active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY, admin_id INTEGER, action TEXT NOT NULL, detail TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
`);
// Safe migrations for databases created by earlier SlotForge builds.
const columns = table => db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name);
if (!columns('tournaments').includes('game_type')) db.exec("ALTER TABLE tournaments ADD COLUMN game_type TEXT NOT NULL DEFAULT 'BR'");
if (!columns('messages').includes('urgent')) db.exec('ALTER TABLE messages ADD COLUMN urgent INTEGER NOT NULL DEFAULT 0');

const seed = db.prepare('SELECT id FROM tournaments LIMIT 1').get();
if (!seed) {
  const add = db.prepare('INSERT INTO tournaments(name,game_type,mode,map,entry_fee,prize_pool,slots_total,match_at) VALUES(?,?,?,?,?,?,?,?)');
  add.run('SlotForge Championship','BR','Squad','Bermuda',50,10000,48,'2026-12-20T20:00');
  add.run('Night Rush Cup','BR','Duo','Purgatory',30,3000,24,'2026-12-21T21:00');
  add.run('Rookie Arena','CS','Solo','Bermuda',20,1000,48,'2026-12-22T18:30');
}
const adminName = process.env.ADMIN_USERNAME || 'adminbn';
const adminPass = process.env.ADMIN_PASSWORD;
if (adminPass) {
  const existing = db.prepare('SELECT id FROM users WHERE username=?').get(adminName);
  const hash = bcrypt.hashSync(adminPass, 12);
  if (existing) db.prepare("UPDATE users SET password_hash=?, role='admin' WHERE username=?").run(hash, adminName);
  else db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,?,'admin')").run(adminName, hash);
} else if (isProd) {
  throw new Error('Set ADMIN_PASSWORD in server environment before production launch.');
}

app.disable('x-powered-by');
app.set('trust proxy', 1); // HTTPS reverse-proxy deployments (Render, Railway, etc.)
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'1mb'}));
app.use(express.urlencoded({extended:false,limit:'1mb'}));
app.use(session({
  store: new SQLiteStore({db:'sessions.sqlite', dir:dataDir}),
  secret: process.env.SESSION_SECRET, resave:false, saveUninitialized:false,
  cookie:{httpOnly:true, sameSite:'lax', secure:isProd, maxAge: 1000*60*60*12}
}));
app.use(express.static(path.join(__dirname,'public')));
app.use('/uploads', express.static(uploadDir, {fallthrough:false, maxAge:'1d'}));
const authLimit = rateLimit({windowMs:15*60*1000,limit:20,standardHeaders:true,legacyHeaders:false});
const upload = multer({storage:multer.diskStorage({destination:uploadDir,filename:(req,file,cb)=>cb(null,Date.now()+'-'+Math.random().toString(36).slice(2,9)+path.extname(file.originalname).toLowerCase())}),limits:{fileSize:4*1024*1024},fileFilter:(req,file,cb)=>cb(null,/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype))});
const safeUser = u => ({id:u.id,username:u.username,role:u.role});
const requireAuth=(req,res,next)=>req.session.user?next():res.status(401).json({error:'Login required'});
const requireAdmin=(req,res,next)=>req.session.user?.role==='admin'?next():res.status(403).json({error:'Forbidden'});
const audit=(req,action,detail='')=>db.prepare('INSERT INTO audit_log(admin_id,action,detail) VALUES(?,?,?)').run(req.session.user?.id||null,action,String(detail).slice(0,500));
const walletBalance=userId=>db.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM wallet_ledger WHERE user_id=?').get(userId).balance;

app.get('/api/me',(req,res)=>res.json({user:req.session.user||null}));
app.post('/api/register',authLimit,(req,res)=>{
  const username=String(req.body.username||'').trim(); const password=String(req.body.password||'');
  if(!/^[a-zA-Z0-9_]{3,24}$/.test(username)||password.length<10) return res.status(400).json({error:'Username must be 3–24 letters/numbers/underscore; password must be at least 10 characters.'});
  try {const hash=bcrypt.hashSync(password,12); const info=db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,?,'user')").run(username,hash); req.session.user=safeUser(db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid)); res.json({user:req.session.user});}
  catch(e){res.status(409).json({error:'Username is already taken.'});}
});
app.post('/api/login',authLimit,(req,res)=>{
  const u=db.prepare('SELECT * FROM users WHERE username=?').get(String(req.body.username||'').trim());
  if(!u||!bcrypt.compareSync(String(req.body.password||''),u.password_hash)) return res.status(401).json({error:'Incorrect username or password.'});
  req.session.regenerate(err=>{if(err)return res.status(500).json({error:'Could not start session'});req.session.user=safeUser(u);res.json({user:req.session.user});});
});
app.post('/api/logout',requireAuth,(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get('/api/tournaments',(req,res)=>{
 const rows=db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM applications a WHERE a.tournament_id=t.id AND a.status='approved') AS filled, (SELECT COUNT(*) FROM applications a WHERE a.tournament_id=t.id AND a.status IN ('approved','pending')) AS reserved FROM tournaments t ORDER BY id DESC`).all();
 res.json(rows.map(t=>({...t,filled:Number(t.filled),reserved:Number(t.reserved),confirmed_players:Number(t.filled),room_players:Number(t.filled),slots_left:Math.max(0,t.slots_total-t.reserved),room_id:undefined,room_password:undefined})));
});
app.get('/api/public-content',(req,res)=>{
 const notices=db.prepare('SELECT id,title,body,image_path,urgent,created_at FROM messages ORDER BY urgent DESC,id DESC LIMIT 30').all();
 const ads=db.prepare("SELECT id,title,image_path,target_url,position FROM advertisements WHERE active=1 ORDER BY id DESC").all();
 res.json({notices,ads});
});
app.get('/api/admin/tournaments',requireAuth,requireAdmin,(req,res)=>{
 const rows=db.prepare(`SELECT t.*,(SELECT COUNT(*) FROM applications a WHERE a.tournament_id=t.id AND a.status='approved') AS filled,(SELECT COUNT(*) FROM applications a WHERE a.tournament_id=t.id AND a.status IN ('approved','pending')) AS reserved FROM tournaments t ORDER BY id DESC`).all();
 res.json(rows.map(t=>({...t,filled:Number(t.filled),reserved:Number(t.reserved),slots_left:Math.max(0,t.slots_total-Number(t.reserved))})));
});
app.get('/api/tournaments/:id/room',requireAuth,(req,res)=>{
 const t=db.prepare('SELECT * FROM tournaments WHERE id=?').get(Number(req.params.id)); if(!t)return res.status(404).json({error:'Tournament not found'});
 const approved=db.prepare("SELECT id FROM applications WHERE tournament_id=? AND user_id=? AND status='approved'").get(t.id,req.session.user.id);
 if(req.session.user.role!=='admin'&&!approved)return res.status(403).json({error:'Room details are available to approved participants only.'});
 res.json({room_id:t.room_id,room_password:t.room_password});
});
app.post('/api/applications',requireAuth,(req,res)=>{
 const b=req.body; const t=db.prepare("SELECT * FROM tournaments WHERE id=? AND status='open'").get(Number(b.tournament_id));
 if(!t)return res.status(404).json({error:'Tournament is not open.'});
 if(!String(b.player_name||'').trim()||!/^[0-9]{6,15}$/.test(String(b.uid||''))||!String(b.sender_number||'').trim()||!String(b.trx_id||'').trim())return res.status(400).json({error:'Complete player name, valid UID, sender number and transaction ID.'});
 const filled=db.prepare("SELECT COUNT(*) n FROM applications WHERE tournament_id=? AND status IN ('approved','pending')").get(t.id).n;
 if(filled>=t.slots_total)return res.status(409).json({error:'No slots currently available.'});
 try{const info=db.prepare(`INSERT INTO applications(user_id,tournament_id,player_name,uid,team_name,payment_method,sender_number,trx_id) VALUES(?,?,?,?,?,?,?,?)`).run(req.session.user.id,t.id,String(b.player_name).trim(),String(b.uid),String(b.team_name||''),String(b.payment_method||'bKash'),String(b.sender_number),String(b.trx_id));res.json({id:info.lastInsertRowid,status:'pending',message:'Application submitted. Slot is not confirmed until payment is checked and approved.'});}
 catch(e){res.status(409).json({error:'This UID already has an application for this tournament.'});}
});
app.post('/api/wallet/topups',requireAuth,(req,res)=>{
 const amount=Number(req.body.amount); if(!Number.isInteger(amount)||amount<20||amount>100000)return res.status(400).json({error:'Enter an amount between ৳20 and ৳100,000.'});
 if(!req.body.sender_number||!req.body.trx_id)return res.status(400).json({error:'Sender number and transaction ID are required.'});
 const info=db.prepare('INSERT INTO wallet_requests(user_id,amount,payment_method,sender_number,trx_id) VALUES(?,?,?,?,?)').run(req.session.user.id,amount,String(req.body.payment_method||'bKash'),String(req.body.sender_number),String(req.body.trx_id));res.json({id:info.lastInsertRowid,status:'pending',message:'Wallet top-up request submitted for manual verification.'});
});
app.get('/api/payment-instructions',requireAuth,(req,res)=>res.json({payment_number:process.env.PAYMENT_NUMBER||'Set PAYMENT_NUMBER on server',methods:['bKash','Nagad'],notice:'Never share PIN or OTP. Submit TrxID; admin verifies payment before crediting wallet or confirming a slot.'}));
app.get('/api/dashboard',requireAuth,(req,res)=>{
 const apps=db.prepare(`SELECT a.*,t.name AS tournament_name,t.match_at FROM applications a JOIN tournaments t ON t.id=a.tournament_id WHERE a.user_id=? ORDER BY a.id DESC`).all(req.session.user.id);
 const topups=db.prepare('SELECT * FROM wallet_requests WHERE user_id=? ORDER BY id DESC').all(req.session.user.id);
 const msgs=db.prepare('SELECT id,title,body,image_path,urgent,created_at FROM messages ORDER BY id DESC LIMIT 100').all();
 res.json({applications:apps,topups,messages:msgs,balance:walletBalance(req.session.user.id)});
});
app.get('/api/admin/summary',requireAuth,requireAdmin,(req,res)=>res.json({users:db.prepare("SELECT COUNT(*) n FROM users WHERE role='user'").get().n,tournaments:db.prepare('SELECT COUNT(*) n FROM tournaments').get().n,pendingApplications:db.prepare("SELECT COUNT(*) n FROM applications WHERE status='pending'").get().n,pendingTopups:db.prepare("SELECT COUNT(*) n FROM wallet_requests WHERE status='pending'").get().n,approvedApplications:db.prepare("SELECT COUNT(*) n FROM applications WHERE status='approved'").get().n}));
app.get('/api/admin/applications',requireAuth,requireAdmin,(req,res)=>res.json(db.prepare(`SELECT a.*,u.username,t.name AS tournament_name FROM applications a JOIN users u ON u.id=a.user_id JOIN tournaments t ON t.id=a.tournament_id ORDER BY a.id DESC`).all()));
app.post('/api/admin/applications/:id/status',requireAuth,requireAdmin,(req,res)=>{
 const a=db.prepare('SELECT * FROM applications WHERE id=?').get(Number(req.params.id)); if(!a)return res.status(404).json({error:'Not found'});
 const status=req.body.status; if(!['approved','rejected'].includes(status))return res.status(400).json({error:'Invalid status'});
 if(status==='approved'){
  const filled=db.prepare("SELECT COUNT(*) n FROM applications WHERE tournament_id=? AND status='approved'").get(a.tournament_id).n;
  const total=db.prepare('SELECT slots_total FROM tournaments WHERE id=?').get(a.tournament_id).slots_total;
  if(filled>=total)return res.status(409).json({error:'All slots have been filled.'});
 }
 db.prepare('UPDATE applications SET status=? WHERE id=?').run(status,a.id); audit(req,'application_'+status,`application=${a.id}`);res.json({ok:true});
});
app.get('/api/admin/topups',requireAuth,requireAdmin,(req,res)=>res.json(db.prepare(`SELECT w.*,u.username FROM wallet_requests w JOIN users u ON u.id=w.user_id ORDER BY w.id DESC`).all()));
app.post('/api/admin/topups/:id/status',requireAuth,requireAdmin,(req,res)=>{
 const r=db.prepare('SELECT * FROM wallet_requests WHERE id=?').get(Number(req.params.id));if(!r)return res.status(404).json({error:'Not found'});if(r.status!=='pending')return res.status(409).json({error:'Already processed'});
 const status=req.body.status;if(!['approved','rejected'].includes(status))return res.status(400).json({error:'Invalid status'});
 const tx=db.transaction(()=>{db.prepare('UPDATE wallet_requests SET status=? WHERE id=?').run(status,r.id);if(status==='approved')db.prepare("INSERT INTO wallet_ledger(user_id,amount,kind,reference_id) VALUES(?,?,'topup',?)").run(r.user_id,r.amount,r.id);});tx();audit(req,'topup_'+status,`request=${r.id}`);res.json({ok:true});
});
app.post('/api/admin/tournaments',requireAuth,requireAdmin,(req,res)=>{
 const b=req.body;const vals=[String(b.name||'').trim(),String(b.game_type||'BR'),String(b.mode||'Squad'),String(b.map||'Bermuda'),Number(b.entry_fee),Number(b.prize_pool),Number(b.slots_total),String(b.match_at||'')];
 if(!vals[0]||!['CS','BR'].includes(vals[1])||!['Solo','Duo','Squad'].includes(vals[2])||![vals[4],vals[5],vals[6]].every(Number.isInteger)||vals[4]<0||vals[5]<0||vals[6]<1||!vals[7])return res.status(400).json({error:'Check tournament fields.'});
 const info=db.prepare('INSERT INTO tournaments(name,game_type,mode,map,entry_fee,prize_pool,slots_total,match_at) VALUES(?,?,?,?,?,?,?,?)').run(...vals);audit(req,'tournament_created',`id=${info.lastInsertRowid}`);res.json({id:info.lastInsertRowid});
});
app.patch('/api/admin/tournaments/:id',requireAuth,requireAdmin,(req,res)=>{
 const b=req.body;const t=db.prepare('SELECT * FROM tournaments WHERE id=?').get(Number(req.params.id));if(!t)return res.status(404).json({error:'Not found'});
 const fields=['name','game_type','mode','map','entry_fee','prize_pool','slots_total','match_at','status','room_id','room_password'];const allowed={};for(const f of fields)if(b[f]!==undefined)allowed[f]=b[f];
 if(allowed.slots_total!==undefined&&Number(allowed.slots_total)<db.prepare("SELECT COUNT(*) n FROM applications WHERE tournament_id=? AND status='approved'").get(t.id).n)return res.status(400).json({error:'Cannot set total slots below already approved players.'});
 const keys=Object.keys(allowed);if(keys.length)db.prepare(`UPDATE tournaments SET ${keys.map(k=>k+'=?').join(',')} WHERE id=?`).run(...keys.map(k=>allowed[k]),t.id);audit(req,'tournament_updated',`id=${t.id}`);res.json({ok:true});
});
app.delete('/api/admin/tournaments/:id',requireAuth,requireAdmin,(req,res)=>{const id=Number(req.params.id);if(db.prepare('SELECT 1 FROM applications WHERE tournament_id=?').get(id))return res.status(409).json({error:'Tournament has applications; close it instead of deleting.'});db.prepare('DELETE FROM tournaments WHERE id=?').run(id);audit(req,'tournament_deleted',`id=${id}`);res.json({ok:true});});
app.post('/api/admin/messages',requireAuth,requireAdmin,upload.single('image'),(req,res)=>{
 const title=String(req.body.title||'').trim(),body=String(req.body.body||'').trim();if(!title||!body)return res.status(400).json({error:'Title and message required.'});const image=req.file?'/uploads/'+req.file.filename:null;const urgent=req.body.urgent==='1'?1:0;const info=db.prepare('INSERT INTO messages(title,body,image_path,urgent) VALUES(?,?,?,?)').run(title,body,image,urgent);audit(req,'broadcast_sent',`message=${info.lastInsertRowid}`);res.json({id:info.lastInsertRowid});
});
const adUpload = upload.array('images', 6);
app.post('/api/admin/advertisements',requireAuth,requireAdmin,adUpload,(req,res)=>{
 const files=req.files||[]; if(!files.length)return res.status(400).json({error:'Select at least one image.'});
 const title=String(req.body.title||'').trim().slice(0,100); const position=['home_top','home_middle','sidebar'].includes(req.body.position)?req.body.position:'home_middle';
 const target=String(req.body.target_url||'').trim(); if(target && !/^https:\/\//i.test(target))return res.status(400).json({error:'Target URL must use HTTPS.'});
 const add=db.prepare('INSERT INTO advertisements(title,image_path,target_url,position) VALUES(?,?,?,?)');
 const tx=db.transaction(()=>files.map(f=>add.run(title,'/uploads/'+f.filename,target||null,position).lastInsertRowid)); const ids=tx(); audit(req,'advertisements_uploaded',`count=${ids.length}`); res.json({ids});
});
app.get('/api/admin/advertisements',requireAuth,requireAdmin,(req,res)=>res.json(db.prepare('SELECT * FROM advertisements ORDER BY id DESC').all()));
app.patch('/api/admin/advertisements/:id',requireAuth,requireAdmin,(req,res)=>{const active=req.body.active?1:0;db.prepare('UPDATE advertisements SET active=? WHERE id=?').run(active,Number(req.params.id));audit(req,'advertisement_toggled',`id=${req.params.id};active=${active}`);res.json({ok:true});});
app.delete('/api/admin/advertisements/:id',requireAuth,requireAdmin,(req,res)=>{db.prepare('DELETE FROM advertisements WHERE id=?').run(Number(req.params.id));audit(req,'advertisement_deleted',`id=${req.params.id}`);res.json({ok:true});});
app.get('/api/admin/users',requireAuth,requireAdmin,(req,res)=>res.json(db.prepare("SELECT id,username,created_at FROM users WHERE role='user' ORDER BY id DESC").all()));
app.get('/api/admin/audit',requireAuth,requireAdmin,(req,res)=>res.json(db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200').all()));
app.get('/support',(req,res)=>{const number=String(process.env.WHATSAPP_NUMBER||'').replace(/[^0-9]/g,'');if(!number)return res.status(503).send('Support is not configured yet.');res.redirect(302,'https://wa.me/'+number);});
app.get('/api/health',(req,res)=>res.json({ok:true,service:'FF SlotForge'}));
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:'Server error. Check server logs.'});});
app.listen(PORT,()=>console.log(`FF SlotForge listening on port ${PORT}`));
