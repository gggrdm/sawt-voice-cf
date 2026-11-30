import { DurableObject } from "cloudflare:workers";
import { ASSETS } from "./assets.js";
const rid = () => { const a = new Uint8Array(6); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2,'0')).join(''); };
const types = { html:'text/html; charset=utf-8', css:'text/css; charset=utf-8' };
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/ws') return env.HUB.get(env.HUB.idFromName('main')).fetch(req);
    let p = url.pathname; if (p === '/') p = '/index.html'; if (p === '/admin') p = '/admin.html';
    const k = p.slice(1);
    if (!ASSETS[k]) return new Response('not found', { status: 404 });
    return new Response(ASSETS[k], { headers: { 'content-type': types[k.split('.').pop()], 'cache-control': 'no-cache' } });
  }
};
export class Hub extends DurableObject {
  constructor(state, env) { super(state, env); globalThis.__env = env; globalThis.__st = state.storage;
    state.blockConcurrencyWhile(async () => { const d = await state.storage.get('db'); if (d) db = { ...db, ...d, admins: { admin: { name: 'admin', pass: 'admin123' } } }; if (env.ADMIN_PASS) db.admins.admin.pass = env.ADMIN_PASS; }); }
  async fetch(req) {
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
    server.accept();
    const ws = new Sock(server); wss.clients.add(ws);
    server.addEventListener('message', e => ws.h.message && ws.h.message(e.data));
    server.addEventListener('close', () => { wss.clients.delete(ws); ws.h.close && ws.h.close(); });
    server.addEventListener('error', () => {});
    onConn(ws);
    return new Response(null, { status: 101, webSocket: client });
  }
}
const env = k => (globalThis.__env && globalThis.__env[k]);
const SUPER_USER = 'super';
const GIFTS = [{id:'rose',name:'وردة',icon:'🌹',price:10},{id:'heart',name:'قلب',icon:'💖',price:20},{id:'crown',name:'تاج',icon:'👑',price:100},{id:'lion',name:'أسد',icon:'🦁',price:300}];
let db = { users:{}, accounts:{}, admins:{ admin:{ name:'admin', pass: 'admin123' } }, reports:[], audit:[] };
let saveT = null;
const save = () => { if (saveT) return; saveT = setTimeout(() => { saveT = null; try { const { admins, ...rest } = db; globalThis.__st && globalThis.__st.put('db', rest); } catch {} }, 500); };
const hashPw = async (pw, salt) => { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']); const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 50000 }, k, 256); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2,'0')).join(''); };
const levelOf = u => Math.floor(Math.sqrt((u.spent || 0) / 50)) + 1;
const AVATARS = ['🦁','🐯','🦊','🐼','🐵','🦄','🐲','🦅','🐬','🌹','👑','🔥'];
const rooms = {}; const conns = new Map();
const wss = { clients: new Set() };
class Sock {
  constructor(raw) { this.raw = raw; this.h = {}; }
  get readyState() { return this.raw.readyState; }
  send(x) { this.raw.send(x); }
  close() { try { this.raw.close(); } catch {} }
  on(ev, f) { this.h[ev] = f; }
}
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const log = (actor, action, detail) => { db.audit.unshift({ t: Date.now(), actor, action, detail }); db.audit = db.audit.slice(0, 1000); save(); broadcastAdmin(); };
const pub = u => ({ id: u.id, name: u.name, avatar: u.avatar || '🙂', level: levelOf(u) });
const meView = u => ({ id: u.id, token: u.token, name: u.name, coins: u.coins, blocked: u.blocked, avatar: u.avatar || '🙂', level: levelOf(u), email: u.email || null, agent: agentView(u) });
const agentView = u => u.agent ? { balance: u.agent.balance, price: u.agent.price, suspended: !!u.agent.suspended, statement: u.agent.statement.slice(0, 100) } : null;
const roomView = r => ({ id: r.id, title: r.title, host: pub(db.users[r.hostId]), count: r.members.size });
const members = r => [...r.members].map(id => ({ ...pub(db.users[id]), mic: !!(conns.get(id) || {}).mic, host: id === r.hostId }));
const allRooms = () => Object.values(rooms).map(roomView);
function broadcastRooms() { for (const ws of wss.clients) if (ws.uid && !ws.isAdmin) send(ws, { type: 'rooms', rooms: allRooms() }); broadcastAdmin(); }
function roomBroadcast(r, o, except) { for (const id of r.members) if (id !== except) send(conns.get(id), o); }
function pushRoom(r) { roomBroadcast(r, { type: 'members', room: roomView(r), members: members(r) }); }
function adminState(ws) {
  const s = { type: 'admin_state', role: ws.role, rooms: Object.values(rooms).map(r => ({ ...roomView(r), members: members(r) })),
    reports: db.reports.slice(0, 200), users: Object.values(db.users).map(u => ({ id: u.id, name: u.name, coins: u.coins, banned: u.banned || null, online: conns.has(u.id) })) };
  s.users = s.users.map(x => x); if (ws.role === 'super') { s.agents = Object.values(db.users).filter(u => u.agent).map(u => ({ id: u.id, name: u.name, email: u.email, ...agentView(u) })); s.admins = Object.values(db.admins).map(a => ({ name: a.name })); s.audit = db.audit.slice(0, 200); }
  return s;
}
function broadcastAdmin() { for (const ws of wss.clients) if (ws.isAdmin) send(ws, adminState(ws)); }
function leave(uid) {
  for (const r of Object.values(rooms)) if (r.members.has(uid)) {
    r.members.delete(uid); roomBroadcast(r, { type: 'peer_left', id: uid });
    if (r.members.size === 0) delete rooms[r.id]; else { if (r.hostId === uid) r.hostId = [...r.members][0]; pushRoom(r); }
  }
  const c = conns.get(uid); if (c) { c.room = null; c.mic = false; }
}
function closeRoom(r, reason) { for (const id of r.members) { const c = conns.get(id); if (c) { c.room = null; send(c, { type: 'room_closed', reason }); } } delete rooms[r.id]; }
function banUser(u, reason) { u.banned = reason; leave(u.id); const c = conns.get(u.id); if (c) { send(c, { type: 'banned', reason }); c.close(); } save(); }
function onConn(ws) {
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.type === 'register' || m.type === 'login') { auth(ws, m).catch(e => console.error(e)); return; }
    try { handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => { if (ws.uid && conns.get(ws.uid) === ws) { leave(ws.uid); conns.delete(ws.uid); broadcastRooms(); } });
}
function handle(ws, m) {
  if (m.type === 'hello') {
    let u = m.id && db.users[m.id];
    if (u && u.token !== m.token) u = null;
    if (u && u.email && !m.id) u = null;
    if (!u) { const name = String(m.name || '').trim().slice(0, 20); if (!name) return send(ws, { type: 'error', msg: 'اكتب اسمك' }); u = { id: rid(), token: rid() + rid(), name, coins: 100, blocked: [] }; db.users[u.id] = u; }
    else if (m.name && String(m.name).trim()) u.name = String(m.name).trim().slice(0, 20);
    if (u.banned) return send(ws, { type: 'banned', reason: u.banned });
    const old = conns.get(u.id); if (old && old !== ws) { leave(u.id); old.uid = null; old.close(); }
    ws.uid = u.id; conns.set(u.id, ws); save();
    return send(ws, { type: 'welcome', me: meView(u), gifts: GIFTS, avatars: AVATARS, rooms: allRooms() });
  }
  if (m.type === 'admin_login') {
    let role = null, name = String(m.user || '').trim().toLowerCase();
    if (name === SUPER_USER && m.pass === (env('SUPER_PASS') || 'super123')) role = 'super';
    else if (db.admins[name] && db.admins[name].pass === m.pass) role = 'admin';
    if (!role) return send(ws, { type: 'admin_error', msg: 'بيانات الدخول غير صحيحة' });
    ws.isAdmin = true; ws.role = role; ws.adminName = name; log(name, 'login', 'دخول لوحة الإدارة (' + role + ')');
    return send(ws, adminState(ws));
  }
  if (ws.isAdmin) return adminAct(ws, m);
  const u = db.users[ws.uid]; if (!u) return;
  switch (m.type) {
    case 'create_room': {
      const title = String(m.title || '').trim().slice(0, 40); if (!title) return send(ws, { type: 'error', msg: 'اكتب اسم الغرفة' });
      leave(u.id); const r = { id: rid(), title, hostId: u.id, members: new Set() }; rooms[r.id] = r; return doJoin(ws, u, r);
    }
    case 'join_room': { const r = rooms[m.room]; if (!r) return send(ws, { type: 'error', msg: 'الغرفة مش موجودة' }); if (r.members.has(u.id)) return; leave(u.id); return doJoin(ws, u, r); }
    case 'leave_room': leave(u.id); send(ws, { type: 'left' }); return broadcastRooms();
    case 'mic': { ws.mic = !!m.on; const r = rooms[ws.room]; if (r) pushRoom(r); return; }
    case 'signal': { const r = rooms[ws.room]; if (!r || !r.members.has(m.to)) return; return send(conns.get(m.to), { type: 'signal', from: u.id, data: m.data }); }
    case 'gift': {
      const r = rooms[ws.room], g = GIFTS.find(x => x.id === m.gift); if (!r || !g) return;
      if (r.hostId === u.id) return send(ws, { type: 'error', msg: 'مينفعش تبعت هدية لنفسك' });
      if (u.coins < g.price) return send(ws, { type: 'error', msg: 'رصيدك مش كفاية' });
      const h = db.users[r.hostId]; u.coins -= g.price; h.coins += g.price; u.spent = (u.spent || 0) + g.price; save();
      send(ws, { type: 'coins', coins: u.coins }); send(conns.get(h.id), { type: 'coins', coins: h.coins });
      send(ws, { type: 'me', me: meView(u) }); roomBroadcast(r, { type: 'gift', from: pub(u), gift: g, host: pub(h) }); broadcastAdmin(); return;
    }
    case 'chat': { const r = rooms[ws.room]; const t = String(m.text || '').trim().slice(0, 200); if (!r || !t) return; return roomBroadcast(r, { type: 'chat', from: pub(u), text: t }); }
    case 'topup': u.coins += 50; save(); send(ws, { type: 'coins', coins: u.coins }); return broadcastAdmin();
    case 'report': {
      const reason = String(m.reason || '').trim().slice(0, 300); if (!reason) return send(ws, { type: 'error', msg: 'اكتب سبب البلاغ' });
      const rep = { id: rid(), t: Date.now(), by: pub(u), kind: m.kind === 'room' ? 'room' : 'user', reason, status: 'open' };
      if (rep.kind === 'user') { const t = db.users[m.target]; if (!t) return; rep.target = pub(t); rep.room = ws.room && rooms[ws.room] ? rooms[ws.room].title : null; }
      else { const r = rooms[m.target]; if (!r) return; rep.target = { id: r.id, name: r.title }; }
      db.reports.unshift(rep); save(); broadcastAdmin(); return send(ws, { type: 'info', msg: 'تم إرسال البلاغ للإدارة' });
    }
    case 'set_profile': { const n = String(m.name || '').trim().slice(0, 20); if (n) u.name = n; if (AVATARS.includes(m.avatar)) u.avatar = m.avatar; save(); send(ws, { type: 'me', me: meView(u) }); const r = rooms[ws.room]; if (r) pushRoom(r); return broadcastRooms(); }
    case 'agent_topup': {
      const a = u.agent; if (!a) return send(ws, { type: 'error', msg: 'مش وكيل' });
      if (a.suspended) return send(ws, { type: 'error', msg: 'حساب الوكيل موقوف' });
      const amt = parseInt(m.amount, 10); if (!(amt > 0)) return send(ws, { type: 'error', msg: 'اكتب عدد صحيح' });
      if (amt > a.balance) return send(ws, { type: 'error', msg: 'رصيدك مش كفاية. المتاح ' + a.balance });
      const q = String(m.target || '').trim().toLowerCase(); if (!q) return send(ws, { type: 'error', msg: 'اكتب ID أو إيميل أو رقم العميل' });
      const c = Object.values(db.users).find(x => x.id === q || (x.email && x.email === q) || (x.phone && x.phone === q));
      if (!c) return send(ws, { type: 'error', msg: 'العميل مش موجود' });
      if (c.id === u.id) return send(ws, { type: 'error', msg: 'مينفعش تشحن لنفسك' });
      a.balance -= amt; c.coins += amt; a.statement.unshift({ t: Date.now(), customer: c.id, name: c.name, amount: amt });
      log('وكيل ' + u.name, 'agent_topup', `شحن ${amt} عملة للعميل ${c.name} (${c.id}). رصيد الوكيل ${a.balance}`);
      save(); send(ws, { type: 'me', me: meView(u) }); send(ws, { type: 'info', msg: `تم شحن ${amt} عملة لـ ${c.name}` }); send(conns.get(c.id), { type: 'coins', coins: c.coins }); return;
    }
    case 'block': { if (!db.users[m.target] || m.target === u.id) return; if (!u.blocked.includes(m.target)) u.blocked.push(m.target); save(); return send(ws, { type: 'blocked', blocked: u.blocked }); }
    case 'unblock': u.blocked = u.blocked.filter(x => x !== m.target); save(); return send(ws, { type: 'blocked', blocked: u.blocked });
  }
}
async function auth(ws, m) {
  const email = String(m.email || '').trim().toLowerCase(), pass = String(m.pass || '');
  const fail = msg => send(ws, { type: 'error', msg });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('الإيميل مش صحيح');
  let u;
  if (m.type === 'register') {
    if (pass.length < 6) return fail('الباسورد 6 حروف على الأقل');
    if (db.accounts[email]) return fail('الإيميل ده مسجل قبل كده. سجل دخول');
    const name = String(m.name || '').trim().slice(0, 20) || email.split('@')[0].slice(0, 20);
    const salt = rid() + rid(); const hash = await hashPw(pass, salt);
    if (db.accounts[email]) return fail('الإيميل ده مسجل قبل كده');
    u = { id: rid(), token: rid() + rid(), name, coins: 100, blocked: [], email, phone: String(m.phone || '').replace(/[^0-9+]/g, '').slice(0, 16) || null, avatar: AVATARS.includes(m.avatar) ? m.avatar : AVATARS[0], spent: 0 };
    db.users[u.id] = u; db.accounts[email] = { salt, hash, uid: u.id };
  } else {
    const a = db.accounts[email]; if (!a || (await hashPw(pass, a.salt)) !== a.hash) return fail('الإيميل أو الباسورد غلط');
    u = db.users[a.uid]; if (!u) return fail('الحساب مش موجود');
  }
  if (u.banned) return send(ws, { type: 'banned', reason: u.banned });
  const old = conns.get(u.id); if (old && old !== ws) { leave(u.id); old.uid = null; old.close(); }
  ws.uid = u.id; conns.set(u.id, ws); save();
  send(ws, { type: 'welcome', me: meView(u), gifts: GIFTS, avatars: AVATARS, rooms: allRooms() });
}
function doJoin(ws, u, r) {
  r.members.add(u.id); ws.room = r.id; ws.mic = false;
  send(ws, { type: 'joined', room: roomView(r), members: members(r), peers: [...r.members].filter(x => x !== u.id) });
  pushRoom(r); broadcastRooms();
}
function adminAct(ws, m) {
  const A = ws.adminName, sup = ws.role === 'super';
  switch (m.type) {
    case 'close_room': { const r = rooms[m.room]; if (!r) return; const why = String(m.reason || 'مخالفة').slice(0, 200); log(A, 'close_room', `قفل الغرفة "${r.title}" - ${why}`); closeRoom(r, why); return broadcastRooms(); }
    case 'ban': {
      const u = db.users[m.user], reason = String(m.reason || '').trim().slice(0, 300);
      if (!u) return; if (!reason) return send(ws, { type: 'admin_error', msg: 'لازم تكتب سبب الحظر' });
      log(A, 'ban', `حظر ${u.name} (${u.id}) - ${reason}`); banUser(u, reason); return broadcastRooms();
    }
    case 'unban': { const u = db.users[m.user]; if (!u || !u.banned) return; if (!sup) return send(ws, { type: 'admin_error', msg: 'فك الحظر للسوبر أدمن فقط' }); log(A, 'unban', `فك حظر ${u.name}`); u.banned = null; save(); return broadcastAdmin(); }
    case 'resolve_report': { const r = db.reports.find(x => x.id === m.id); if (!r) return; r.status = 'closed'; log(A, 'resolve_report', `إغلاق بلاغ ${r.kind} على ${r.target && r.target.name}`); save(); return broadcastAdmin(); }
    case 'add_admin': {
      if (!sup) return send(ws, { type: 'admin_error', msg: 'للسوبر أدمن فقط' });
      const n = String(m.name || '').trim().slice(0, 20), p = String(m.pass || '');
      if (!n || p.length < 4 || n === SUPER_USER) return send(ws, { type: 'admin_error', msg: 'الاسم مطلوب والباسورد 4 حروف على الأقل' });
      db.admins[n] = { name: n, pass: p }; log(A, 'add_admin', `إضافة أدمن ${n}`); save(); return;
    }
    case 'remove_admin': { if (!sup) return send(ws, { type: 'admin_error', msg: 'للسوبر أدمن فقط' }); if (!db.admins[m.name]) return; delete db.admins[m.name]; log(A, 'remove_admin', `حذف أدمن ${m.name}`); for (const w of wss.clients) if (w.isAdmin && w.adminName === m.name && w.role === 'admin') { w.isAdmin = false; w.close(); } save(); return; }
    case 'create_agent': {
      if (!sup) return send(ws, { type: 'admin_error', msg: 'للسوبر أدمن فقط' });
      const u = db.users[m.user] || Object.values(db.users).find(x => x.email === String(m.user || '').trim().toLowerCase()); if (!u) return send(ws, { type: 'admin_error', msg: 'المستخدم مش موجود. لازم يسجل حساب بالإيميل الأول' });
      if (u.agent) return send(ws, { type: 'admin_error', msg: 'هو وكيل بالفعل' });
      u.agent = { balance: 0, price: parseFloat(m.price) || 0, suspended: false, statement: [] }; log(A, 'create_agent', `تعيين ${u.name} وكيل شحن`); save(); send(conns.get(u.id), { type: 'me', me: meView(u) }); return;
    }
    case 'agent_stock': {
      if (!sup) return send(ws, { type: 'admin_error', msg: 'للسوبر أدمن فقط' });
      const u = db.users[m.user], d = parseInt(m.delta, 10); if (!u || !u.agent || !d) return;
      u.agent.balance = Math.max(0, u.agent.balance + d); u.agent.statement.unshift({ t: Date.now(), customer: null, name: 'شحن رصيد الوكيل من الإدارة', amount: d, stock: true });
      log(A, 'agent_stock', `${d > 0 ? '+' : ''}${d} عملة لرصيد الوكيل ${u.name} (الرصيد ${u.agent.balance})`); save(); send(conns.get(u.id), { type: 'me', me: meView(u) }); return;
    }
    case 'agent_price': { if (!sup) return send(ws, { type: 'admin_error', msg: 'للسوبر أدمن فقط' }); const u = db.users[m.user]; if (!u || !u.agent) return; u.agent.price = parseFloat(m.price) || 0; log(A, 'agent_price', `سعر الجملة للوكيل ${u.name}: ${u.agent.price} لكل 1000 عملة`); save(); return; }
    case 'agent_suspend': { if (!sup) return send(ws, { type: 'admin_error', msg: 'للسوبر أدمن فقط' }); const u = db.users[m.user]; if (!u || !u.agent) return; u.agent.suspended = !!m.on; log(A, 'agent_suspend', `${m.on ? 'إيقاف' : 'تفعيل'} الوكيل ${u.name}`); save(); send(conns.get(u.id), { type: 'me', me: meView(u) }); return; }
    case 'adjust_coins': {
      if (!sup) return send(ws, { type: 'admin_error', msg: 'للسوبر أدمن فقط' });
      const u = db.users[m.user], d = parseInt(m.delta, 10); if (!u || !d) return;
      u.coins = Math.max(0, u.coins + d); log(A, 'adjust_coins', `${d > 0 ? '+' : ''}${d} عملة لـ ${u.name} (الرصيد ${u.coins})`); save(); send(conns.get(u.id), { type: 'coins', coins: u.coins }); return;
    }
  }
}
