import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator, doc, collection, query, where, orderBy, limit,
  getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, writeBatch, deleteField
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import CONFIG from './config.js';

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d } catch { return d } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { } }
};
const fmt = n => Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
const UNITS = ['ק"ג', 'יח׳', 'ארגז', 'קרטון', 'צרור', 'חבילה', 'שקית', 'בקבוק', 'ליטר', 'מגש'];
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const DS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const SHIFTS = CONFIG.shifts || [{ k: 'open', label: 'פתיחה' }, { k: 'close', label: 'סגירה' }];
const rid = () => crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), '');
const URL_APP = location.origin + location.pathname;
function phoneId(p) {
  const raw = String(p || '').trim(); let d = raw.replace(/\D/g, '');
  if (!d) return '';
  if (raw.startsWith('+')) return d;
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0') && CONFIG.countryCode) return CONFIG.countryCode + d.slice(1);
  return d;
}
const pinOk = s => /^\d{4,6}$/.test(s);
const genPin = () => String(1000 + crypto.getRandomValues(new Uint32Array(1))[0] % 9000);
function phoneShow(p) { const d = phoneId(p); const cc = CONFIG.countryCode || ''; return cc && d.startsWith(cc) ? '0' + d.slice(cc.length) : (p || '') }
const pad = n => String(n).padStart(2, '0');
const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekStart = d => addDays(d, -d.getDay());
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d) };
const dm = d => `${d.getDate()}.${d.getMonth() + 1}`;
const weekLabel = k => { const s = parseKey(k); return `${dm(s)}–${dm(addDays(s, 6))}` };
function when(ms) {
  if (!ms) return ''; const d = new Date(ms), t = new Date();
  const hm = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === t.toDateString() ? 'היום ' + hm : d.toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric' }) + ' ' + hm;
}
const itemsText = items => (items || []).map(i => esc(i.name) + ' ' + fmt(+i.qty || 0)).join(', ');
const plural = (n, one, many) => n === 1 ? one : `${n} ${many}`;

/* ---------- state ---------- */
const nextWeek = dkey(addDays(weekStart(new Date()), 7));
const S = {
  state: 'loading', me: null, view: 'order', mtab: 'vendors', stab: 'build',
  vendors: [], products: [], orders: [], users: [], sends: [],
  vid: null, cart: ls.get('po.cart', {}), extra: ls.get('po.extra', {}), note: ls.get('po.note', {}), taken: ls.get('po.taken', {}),
  filter: '', open: {}, pending: false, setup: false, err: '', hv: '',
  ntfy: '', ntfyOk: true, todos: [], todosDone: [], todosRep: [], todoOk: true, trep: '', checks: [], chkOk: true, ttab: ls.get('po.ttab', 'tasks'), reqs: [], reqsDone: [], reqOk: true, done: {}, statOk: true, statSub: '', plans: {}, speriod: 'week', posts: { brief: [], msg: [] }, boardOk: { brief: true, msg: true }, btab: 'brief', seen: ls.get('po.seen', {}), week: nextWeek, myAvail: null, avDraft: null, avDirty: false, allAvail: [], plan: null
};
const isAdmin = () => S.me?.role === 'admin';
// Unsent drafts live on this phone until sent or reset with "איפוס". Ask the browser not to clear the site's storage by itself.
try { navigator.storage?.persist?.().catch(() => {}) } catch { }
const saveDraft = () => { ls.set('po.cart', S.cart); ls.set('po.extra', S.extra); ls.set('po.note', S.note); ls.set('po.taken', S.taken) };
const vById = id => S.vendors.find(v => v.id === id);
const prodsOf = vid => S.products.filter(p => p.vendorId === vid);
const openOrders = () => S.orders.filter(o => o.status === 'open');
const heldOrders = () => S.orders.filter(o => o.status === 'taken');  // lists a manager took into their own draft
const myOpen = () => S.orders.filter(o => o.userId === S.me?.id && o.status === 'open');
const draftCount = vid => Object.values(S.cart[vid] || {}).filter(q => q > 0).length + (S.extra[vid] || []).length;
$('#title').textContent = CONFIG.title || 'הזמנות';
document.title = CONFIG.title || 'הזמנות';

/* ---------- toast ---------- */
const toastEl = $('#toast'); let tt;
function toast(m, undo) {
  toastEl.innerHTML = `<span>${esc(m)}</span>${undo ? '<button type="button">ביטול</button>' : ''}`;
  if (undo) toastEl.querySelector('button').onclick = () => { toastEl.classList.remove('show'); undo() };
  toastEl.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('show'), undo ? 7000 : 2800);
}
function errMsg(e) {
  const c = e?.code || '';
  if (c.includes('permission-denied')) return 'אין לך הרשאה לפעולה הזאת.';
  if (c.includes('unavailable')) return 'אין חיבור לשרת. בדקו את האינטרנט.';
  return 'משהו השתבש. נסו שוב.';
}
async function act(fn, ok, undo) { try { await fn(); if (ok) toast(ok, undo); return true } catch (e) { console.error(e); toast(errMsg(e)); return false } }
function arm(btn, label = 'לחצו שוב') {
  if (btn.classList.contains('armed')) return true;
  const t = btn.textContent; btn.classList.add('armed'); btn.textContent = label;
  setTimeout(() => { btn.classList.remove('armed'); btn.textContent = t }, 3000); return false;
}

/* ---------- firebase ---------- */
let fs, auth, uid = null, unsubs = [], wkUnsubs = [];
if (!CONFIG.firebase?.apiKey) {
  S.state = 'noconfig';
} else {
  const app = initializeApp(CONFIG.firebase);
  auth = getAuth(app); fs = getFirestore(app);
  if (CONFIG.emulator) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(fs, '127.0.0.1', 8080) }
  onAuthStateChanged(auth, async u => {
    if (!u) {
      try { await signInAnonymously(auth) } catch (e) { console.error(e); S.state = 'error'; S.err = 'ההתחברות לשרת נכשלה. נסו לרענן את הדף.'; render(true) }
      return;
    }
    uid = u.uid; restore();
  });
}
const D = (...p) => doc(fs, ...p);

async function restore() {
  try {
    const s = await getDoc(D('sessions', uid));
    if (s.exists()) { const pin = s.data().pin; const u = pin && await getDoc(D('users', pin)); if (u && u.exists()) return setMe(pin, u.data()) }
  } catch (e) { console.error(e) }
  S.me = null; S.state = 'login'; render(true);
}
function stopAll() { unsubs.forEach(f => f()); unsubs = []; S.statSub = ''; S.done = {}; S.plans = {}; stopWeek() }
function stopWeek() { wkUnsubs.forEach(f => f()); wkUnsubs = [] }
function setMe(pin, data, force = true) {
  const roleChanged = S.me && S.me.role !== data.role;
  if (data.mustChange) { stopAll(); S.me = { pin, ...data }; S.state = 'newpin'; render(true); return }
  S.me = { pin, ...data }; S.state = 'ready';
  if (!unsubs.length || roleChanged) subscribe();
  render(force || roleChanged);
}
const fail = e => {
  console.error(e);
  if (e.code === 'permission-denied' && !S.me) return;
  if (e.code === 'permission-denied') { banner(''); logout('הגישה שלך הוסרה. דברו עם מנהל.') }
  else banner('החיבור נותק. הרשימה תתעדכן כשהרשת תחזור.');
};
const live = (q, key) => onSnapshot(q, s => { S[key] = s.docs.map(d => ({ id: d.id, ...d.data() })); banner(''); render() }, fail);
function subscribe() {
  stopAll();
  const ph = S.me.pin;
  unsubs.push(onSnapshot(D('users', ph), s => { if (!s.exists()) return logout('הגישה שלך הוסרה. דברו עם מנהל.'); setMe(ph, s.data(), false) }, fail));
  unsubs.push(live(query(collection(fs, 'vendors'), orderBy('sort')), 'vendors'));
  // The ntfy channel for alerts on closed phones. Its own error handler: if the rules aren't deployed yet, only alerts are off.
  unsubs.push(onSnapshot(D('settings', 'alerts'), s => { S.ntfy = s.exists() ? String(s.data().ntfy || '') : ''; S.ntfyOk = true; render() }, e => { console.error(e); S.ntfy = ''; S.ntfyOk = false; render() }));
  unsubs.push(live(query(collection(fs, 'products'), orderBy('sort')), 'products'));
  subscribeTodos();
  subscribeReqs();
  subscribeBoard();
  if (isAdmin()) {
    unsubs.push(onSnapshot(query(collection(fs, 'orders'), where('status', 'in', ['open', 'taken'])), s => { S.orders = s.docs.map(d => ({ id: d.id, ...d.data() })); banner(''); render(); alertNew(s) }, fail));
    startAlerts();
    unsubs.push(live(query(collection(fs, 'sends'), orderBy('at', 'desc'), limit(300)), 'sends'));
    unsubs.push(onSnapshot(query(collection(fs, 'users'), where('hidden', '==', false)), s => { S.users = s.docs.map(d => ({ key: d.id, ...d.data() })).sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name, 'he') : a.role === 'admin' ? -1 : 1)); render() }, fail));
  } else {
    unsubs.push(live(query(collection(fs, 'orders'), where('userId', '==', S.me.id), where('status', '==', 'open')), 'orders'));
  }
  subscribeWeek();
}
function subscribeWeek() {
  stopWeek(); S.myAvail = null; S.avDraft = null; S.avDirty = false; S.allAvail = []; S.plan = null;
  const w = S.week;
  wkUnsubs.push(onSnapshot(D('avail', w, 'people', S.me.id), s => {
    S.myAvail = s.exists() ? s.data() : { days: {}, note: '' };
    if (!S.avDirty) S.avDraft = JSON.parse(JSON.stringify({ days: S.myAvail.days || {}, note: S.myAvail.note || '' }));
    render();
  }, fail));
  wkUnsubs.push(onSnapshot(D('plans', w), s => { S.plan = s.exists() ? s.data() : null; render() }, fail));
  if (isAdmin()) wkUnsubs.push(onSnapshot(collection(fs, 'avail', w, 'people'), s => { S.allAvail = s.docs.map(d => ({ id: d.id, ...d.data() })); render() }, fail));
}
async function logout(msg) {
  stopAll();
  try { if (uid) await deleteDoc(D('sessions', uid)) } catch { }
  setBadge(0);
  Object.assign(S, { ntfy: '', todos: [], todosDone: [], todosRep: [], checks: [], reqs: [], reqsDone: [], posts: { brief: [], msg: [] }, me: null, orders: [], users: [], vendors: [], products: [], sends: [], state: 'login', vid: null });
  location.hash = ''; render(true); if (msg) toast(msg);
}

/* ---------- new-order alerts (admins) ---------- */
// While the app is open (or still running in the background), managers hear about every new list from the crew:
// a toast on screen, a phone notification when the app isn't in view (once they allow it), and the open-list count
// on the home-screen icon where the phone supports it. Nothing is sent when the app is fully closed: that needs a server.
const canNotify = () => 'Notification' in window && window.isSecureContext;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let known = null, swReg = null;
function startAlerts() {
  known = null;
  if ('serviceWorker' in navigator && !swReg) navigator.serviceWorker.register('sw.js').then(r => { swReg = r }).catch(e => console.error(e));
}
// Lists are "new" by id, not by the time on the sender's phone (phone clocks can be off).
// A list that comes back after an undo is already known, so it doesn't alert twice.
function alertNew(snap) {
  setBadge(openOrders().length);
  const ids = snap.docs.map(d => d.id), notMine = o => o.userId !== S.me?.id;
  if (!known) {
    const prev = ls.get('po.seenIds', null);
    known = new Set(ids); ls.set('po.seenIds', ids);
    if (Array.isArray(prev)) { const n = snap.docs.filter(d => !prev.includes(d.id) && notMine(d.data())).length; if (n) toast(`${plural(n, 'רשימה חדשה אחת', 'רשימות חדשות')} מאז הביקור הקודם`) }
    return;
  }
  const fresh = snap.docChanges().filter(c => c.type === 'added' && !known.has(c.doc.id) && !c.doc.metadata.hasPendingWrites).map(c => c.doc.data()).filter(notMine);
  ids.forEach(i => known.add(i)); ls.set('po.seenIds', ids);
  if (!fresh.length) return;
  const title = fresh.length === 1 ? `רשימה חדשה ל${fresh[0].vendorName || 'ספק'}` : `${fresh.length} רשימות חדשות`;
  const body = fresh.length === 1 ? `${fresh[0].who || 'מישהו מהצוות'}: ${plainItems(fresh[0].items)}` : fresh.map(o => `${o.who || ''} · ${o.vendorName || ''}`).join('\n');
  const undoShowing = toastEl.classList.contains('show') && toastEl.querySelector('button');  // don't hide someone's undo
  if (document.visibilityState === 'visible') { if (!undoShowing) toast(fresh.length === 1 ? `${fresh[0].who || 'מישהו'} שלח/ה רשימה ל${fresh[0].vendorName || 'ספק'}` : title) }
  else if (!S.ntfy) notify(title, body);  // with an ntfy channel, ntfy already alerts the phone
}
const plainItems = items => (items || []).map(i => `${i.name} ${fmt(+i.qty || 0)}`).join(', ');
async function notify(title, body, view = 'totals', tag = 'new-order') {
  if (!canNotify() || Notification.permission !== 'granted') return;
  const opts = { body, tag, renotify: true, icon: 'icon-192.png', lang: 'he', dir: 'rtl', data: { url: URL_APP + '#' + view } };
  try {
    const r = swReg || ('serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null);
    if (r) return await r.showNotification(title, opts);
    const n = new Notification(title, opts); n.onclick = () => { focus(); location.hash = '#' + view; n.close() };
  } catch (e) { console.error(e) }
}
function setBadge(n) {
  try { if (!isAdmin() || !n) navigator.clearAppBadge?.()?.catch(() => { }); else navigator.setAppBadge?.(n)?.catch(() => { }) } catch { }
}
async function askNotify(btn) {
  btn.disabled = true;
  try { await Notification.requestPermission() } catch (e) { console.error(e) }
  render(true);
  if (Notification.permission === 'granted') { toast('התראות הופעלו בטלפון הזה'); notify('ההתראות עובדות', 'כך תיראה התראה על רשימה חדשה מהצוות.') }
  else if (Notification.permission === 'denied') toast('ההתראות נחסמו. אפשר להפעיל אותן בהגדרות הדפדפן.');
}
// The line on the "to order" page that offers alerts on this device, or says what's needed first.
function notifyCard() {
  if (S.ntfy) return '';
  if (canNotify()) {
    if (Notification.permission === 'granted') return '';
    if (Notification.permission === 'denied') return '<p class="mut small">ההתראות חסומות בטלפון הזה. אפשר להפעיל אותן מחדש בהגדרות האתר בדפדפן.</p>';
    return `<div class="card ncard"><div><b>התראה על כל רשימה חדשה</b><p class="mut small">כשמישהו מהצוות שולח רשימה, הטלפון יודיע לך, גם כשהאפליקציה ברקע.</p></div><button class="btn" data-act="notify">הפעלת התראות</button></div>`;
  }
  if (isIOS() && !standalone()) return `<div class="card ncard"><div><b>התראות באייפון</b><p class="mut small">כדי לקבל התראה על רשימות חדשות, פתחו את האתר בספארי, שיתוף ← "הוספה למסך הבית", והיכנסו מהאייקון.</p></div></div>`;
  return '';
}

/* ---------- ntfy: alerts on a closed phone ---------- */
// The phone that sends a list posts it to an ntfy channel (https://ntfy.sh, free, no account). Managers install the
// ntfy app and subscribe to that channel. The channel name is kept in Firestore (settings/alerts), readable only by
// signed-in team members, and anyone who knows it can read the alerts, so it is long and random. A manager can replace it.
const NTFY = (CONFIG.ntfyServer || 'https://ntfy.sh').replace(/\/$/, '');
const NTFY_APPS = { android: 'https://play.google.com/store/apps/details?id=io.heckel.ntfy', ios: 'https://apps.apple.com/app/ntfy/id1625396347' };
function pushNtfy(title, message, { tags = ['shopping_cart'], view = 'totals' } = {}) {
  if (!S.ntfy) return Promise.resolve(false);
  // JSON to the server root; a plain string body keeps it a simple request (no CORS preflight). Never blocks the order.
  return fetch(NTFY + '/', { method: 'POST', keepalive: true, body: JSON.stringify({ topic: S.ntfy, title, message: message.slice(0, 3000), tags, click: URL_APP + '#' + view }) })
    .then(r => r.ok, e => { console.error(e); return false });
}
const newTopic = () => 'urban-' + rid() + rid();
function ntfyCard() {
  if (!S.ntfyOk) return '<p class="mut small">התראות לטלפון סגור (ntfy) עוד לא פעילות: צריך לעדכן את חוקי Firestore. הפרטים ב-README.</p>';
  if (!S.ntfy) return `<div class="card ncard"><div><b>התראות גם כשהאפליקציה סגורה</b><p class="mut small">דרך אפליקציית ntfy, חינם ובלי חשבון. יוצרים ערוץ פעם אחת, וכל מנהל נרשם אליו בטלפון שלו.</p></div><button class="btn" data-act="ntfyNew">יצירת ערוץ התראות</button></div>`;
  return `<details class="sec ntfy" data-open="ntfy"${S.open.ntfy ? ' open' : ''}><summary>התראות כשהאפליקציה סגורה (ntfy)</summary>
  <ol class="small"><li>מתקינים את ntfy: <a href="${NTFY_APPS.android}" target="_blank" rel="noopener">אנדרואיד</a> · <a href="${NTFY_APPS.ios}" target="_blank" rel="noopener">אייפון</a></li>
  <li>באפליקציה לוחצים + ומדביקים את שם הערוץ:</li></ol>
  <p><code class="topic">${esc(S.ntfy)}</code></p>
  <div class="acts"><button class="mini" data-act="ntfyCopy">העתקת שם הערוץ</button><button class="mini" data-act="ntfyTest">שליחת התראת בדיקה</button><button class="mini danger" data-act="ntfyNew">ערוץ חדש</button></div>
  <p class="mut small">מי שיודע את שם הערוץ יכול לקרוא את ההתראות, אז לא משתפים אותו מחוץ למנהלים. "ערוץ חדש" מנתק את כל מי שנרשם, וכל מנהל צריך להירשם מחדש.</p></details>`;
}
async function ntfyNew(b) {
  if (S.ntfy && !arm(b, 'כולם יצטרכו להירשם מחדש')) return;
  const t = newTopic(); S.open.ntfy = true;
  await act(() => setDoc(D('settings', 'alerts'), { ntfy: t, by: S.me.name, at: Date.now() }), 'הערוץ נוצר. עכשיו נרשמים אליו באפליקציית ntfy');
}

/* ---------- tasks: a shared to-do list for the team ---------- */
// Everyone on the team sees what needs doing, ticks off what they did and adds their own items. Open tasks are
// listened to in full; done ones only the latest 40, so the list never grows without end. Managers can delete
// any task and clear the done ones; others can delete only tasks they added.
// Own error handlers: if the new rules aren't deployed yet, only this list is off (nobody gets logged out).
const TODO_MAX = 200;
// Repeating tasks come back by themselves: one ticked today/this week/this month counts as done until the next
// day, week (from Sunday) or month starts. Nothing has to be reset: "done" is worked out from when it was ticked.
// A bar's day ends late, so the day turns over at CONFIG.dayStartHour (5 AM unless set).
const REPEAT = { daily: 'כל יום', weekly: 'כל שבוע', monthly: 'כל חודש' };
const REPEAT_DONE = { daily: 'היום', weekly: 'השבוע', monthly: 'החודש' };
const DAY_START = Number.isFinite(CONFIG.dayStartHour) ? CONFIG.dayStartHour : 5;
function periodStart(rep, now = new Date()) {
  const d = new Date(now.getTime() - DAY_START * 3600e3), day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const s = rep === 'weekly' ? weekStart(day) : rep === 'monthly' ? new Date(d.getFullYear(), d.getMonth(), 1) : day;
  return new Date(s.getFullYear(), s.getMonth(), s.getDate(), DAY_START).getTime();
}
const isDone = t => !!t.done && (!REPEAT[t.repeat] || (t.doneAt || 0) >= periodStart(t.repeat));
// Open tasks first (newest on top), then the done ones (latest first). Repeating tasks come from their own listener.
function todoLists() {
  const rep = S.todosRep.filter(t => REPEAT[t.repeat]), ids = new Set(rep.map(t => t.id));
  const once = t => !ids.has(t.id) && !REPEAT[t.repeat];
  const open = [...rep.filter(t => !isDone(t)), ...S.todos.filter(once)].sort((a, b) => (b.created || 0) - (a.created || 0));
  const done = [...rep.filter(isDone), ...S.todosDone.filter(once)].sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  return { open, done };
}
function subscribeTodos() {
  const off = e => { console.error(e); S.todoOk = false; render(); paintTasks() };
  const on = (q, key, f = x => x) => unsubs.push(onSnapshot(q, s => { S[key] = f(s.docs.map(d => ({ id: d.id, ...d.data() }))); S.todoOk = true; render(); paintTasks() }, off));
  on(query(collection(fs, 'todos'), where('done', '==', false)), 'todos');
  on(query(collection(fs, 'todos'), orderBy('doneAt', 'desc'), limit(40)), 'todosDone', l => l.filter(t => t.done));
  on(query(collection(fs, 'todos'), where('repeat', 'in', Object.keys(REPEAT))), 'todosRep');
  subscribeChecks();
}
// The open-task count in the menu; recomputed on a timer too, so repeating tasks reappear after midnight.
const openTodoCount = () => todoLists().open.length;
setInterval(() => { if (S.state === 'ready' && (S.todosRep.length || S.checks.length)) { render(); paintTasks(); paintChecks() } }, 5 * 60e3);
const canDelTodo = t => isAdmin() || t.byId === S.me?.id;
function todoRow(t) {
  const del = canDelTodo(t) ? `<button class="mini danger" data-act="tdel" data-id="${esc(t.id)}" aria-label="מחיקת ${esc(t.text)}">×</button>` : '';
  const done = isDone(t), rep = REPEAT[t.repeat];
  const meta = done ? `בוצע${rep ? ' ' + REPEAT_DONE[t.repeat] : ''}${t.doneBy ? ' ע״י ' + esc(t.doneBy) : ''} · ${when(t.doneAt)}`
    : rep && t.doneAt ? `לאחרונה: ${esc(t.doneBy || '')} · ${when(t.doneAt)}` : `${esc(t.by || '')} · ${when(t.created)}`;
  return `<div class="row todo${done ? ' on' : ''}"><button class="tick" data-act="${done ? 'tundo' : 'tdone'}" data-id="${esc(t.id)}" aria-pressed="${done}" aria-label="${done ? 'להחזיר לרשימה' : 'סימון שבוצע'}: ${esc(t.text)}"><span class="box"></span><span><span class="nm">${esc(t.text)}</span>${rep ? ` <span class="tag">${rep}</span>` : ''}<span class="un tmeta">${meta}</span></span></button>${del}</div>`;
}
// Only the lists are redrawn, so a live change never wipes what someone is typing in the "add" box.
function paintTasks() {
  const el = document.getElementById('tlist'); if (!el) return;
  if (!S.todoOk) { el.innerHTML = '<p class="mut small">רשימת המשימות עוד לא פעילה: מנהל צריך לעדכן את חוקי Firestore. הפרטים ב-README.</p>'; return }
  const { open, done } = todoLists(), clearable = done.some(t => !REPEAT[t.repeat]);
  el.innerHTML = (open.length ? open.map(todoRow).join('') : `<div class="empty"><h2>אין משימות פתוחות</h2><p>כל מה שצריך לעשות יופיע כאן. אפשר להוסיף משימה למעלה.</p></div>`)
    + (done.length ? `<div class="sec"><div class="chead"><h3 style="font-size:13px;color:var(--g11)">בוצע לאחרונה</h3>${isAdmin() && clearable ? '<button class="mini danger" data-act="tclear">מחיקת מה שבוצע</button>' : ''}</div>${done.map(todoRow).join('')}</div>` : '');
}
function renderTasks(m) {
  const tab = ttab();
  if (tab === 'stats') return renderStats(m);
  if (tab !== 'tasks') return renderChecklist(m, tab);
  m.innerHTML = `${ttabsHtml()}<h2>משימות</h2><p class="mut">מה צריך לעשות במשמרת. מסמנים כשסיימתם, וכל אחד יכול להוסיף משימה.</p>
  <form id="tF"><div class="addx"><input id="tn" maxlength="${TODO_MAX}" placeholder="משימה חדשה, למשל לנקות את המקרר" aria-label="משימה חדשה" autocomplete="off"><button class="btn">הוספה</button></div>
  <div class="seg" role="group" aria-label="חוזרת?">${[['', 'פעם אחת'], ...Object.entries(REPEAT)].map(([k, l]) => `<button type="button" data-act="trep" data-r="${k}" aria-pressed="${S.trep === k}">${l}</button>`).join('')}</div></form>
  <div id="tlist" style="margin-top:12px"></div>`;
  paintTasks();
}
async function addTodo() {
  const i = $('#tn'), text = i.value.trim().slice(0, TODO_MAX); if (!text) return;
  i.value = ''; const rep = REPEAT[S.trep] ? S.trep : '';
  const d = { text, by: S.me.name, byId: S.me.id, created: Date.now(), done: false }; if (rep) d.repeat = rep;
  await act(() => setDoc(doc(collection(fs, 'todos')), d), rep ? `המשימה נוספה, חוזרת ${REPEAT[rep]}` : 'המשימה נוספה');
}
const todoById = id => S.todosRep.find(t => t.id === id) || S.todos.find(t => t.id === id) || S.todosDone.find(t => t.id === id);
const undoneFields = () => ({ done: false, doneBy: deleteField(), doneById: deleteField(), doneAt: deleteField() });
async function doneTodo(id) {
  const t = todoById(id); if (!t) return;
  const at = Date.now();
  await act(() => tickLogged('task', id, t.text, { done: true, doneBy: S.me.name, doneById: S.me.id, doneAt: at }), `בוצע: ${t.text}`,
    () => act(() => untickLogged('task', id, undoneFields(), at), 'חזר לרשימה'));
}

/* ---------- shortages: what someone on the crew needs from a manager ("חוסרים" on the board) ---------- */
// Kept in `requests`. Not supplier orders: work things a person needs, like a new sink strainer or a knife. Anyone writes one line and
// sends it; managers see every open request in one list and tick it when it's handled (with undo). Crew see only
// their own requests and whether a manager handled them, and can delete one until it's handled.
// Managers hear about new requests like new lists: a message on screen, a phone notification when the app is in the
// background, and an ntfy alert on a closed phone once there is a channel.
// Own error handlers: if the new rules aren't deployed yet, only this page is off (nobody gets logged out).
const REQ_MAX = 200;
let knownReq = null;
function subscribeReqs() {
  knownReq = null;
  const off = e => { console.error(e); S.reqOk = false; render(); paintBoard() };
  const on = (q, key, f, after) => unsubs.push(onSnapshot(q, s => { S[key] = f(s.docs.map(d => ({ id: d.id, ...d.data() }))); S.reqOk = true; render(); paintBoard(); if (after) after(s) }, off));
  if (isAdmin()) {
    on(query(collection(fs, 'requests'), where('status', '==', 'open')), 'reqs', x => x, alertReq);
    on(query(collection(fs, 'requests'), orderBy('doneAt', 'desc'), limit(30)), 'reqsDone', l => l.filter(r => r.status === 'done'));
  } else on(query(collection(fs, 'requests'), where('byId', '==', S.me.id)), 'reqs', x => x);
}
// Open requests first (oldest on top, so nothing waits at the bottom), then the latest 30 handled ones.
function reqLists() {
  const seen = new Set(), all = [...S.reqs, ...(isAdmin() ? S.reqsDone : [])].filter(r => !seen.has(r.id) && seen.add(r.id));
  const open = all.filter(r => r.status !== 'done').sort((a, b) => (a.created || 0) - (b.created || 0));
  const done = all.filter(r => r.status === 'done').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 30);
  return { open, done };
}
const openReqCount = () => isAdmin() ? reqLists().open.length : 0;
const reqById = id => S.reqs.find(r => r.id === id) || S.reqsDone.find(r => r.id === id);
// A request is "new" by id; one that comes back after an undo is already known, so it doesn't alert twice.
function alertReq(snap) {
  const ids = snap.docs.map(d => d.id);
  if (!knownReq) { knownReq = new Set(ids); return }
  const fresh = snap.docChanges().filter(c => c.type === 'added' && !knownReq.has(c.doc.id) && !c.doc.metadata.hasPendingWrites).map(c => c.doc.data()).filter(r => r.byId !== S.me?.id);
  ids.forEach(i => knownReq.add(i));
  if (!fresh.length) return;
  const one = fresh.length === 1, title = one ? `בקשה מ${fresh[0].by || 'הצוות'}` : `${fresh.length} בקשות חדשות מהצוות`;
  const body = fresh.map(r => (one ? '' : `${r.by || ''}: `) + r.text).join('\n');
  const undoShowing = toastEl.classList.contains('show') && toastEl.querySelector('button');
  if (document.visibilityState === 'visible') { if (!undoShowing) toast(one ? `${fresh[0].by || 'מישהו'} ביקש/ה: ${fresh[0].text}` : title) }
  else if (!S.ntfy) notify(title, body, 'board/need', 'new-request');
}
function reqRow(r) {
  const adm = isAdmin(), done = r.status === 'done', mine = r.byId === S.me?.id;
  const who = adm || !mine ? `${esc(r.by || '')} · ` : '';
  const meta = done ? `${adm ? who : ''}טופל${r.doneBy ? ' ע״י ' + esc(r.doneBy) : ''} · ${when(r.doneAt)}` : `${who}${when(r.created)}${adm ? '' : ' · מחכה למנהל'}`;
  // Crew can't tick a request, so their open ones show no empty box to tap; handled ones show the tick.
  const body = `${adm || done ? '<span class="box"></span>' : ''}<span><span class="nm">${esc(r.text)}</span><span class="un tmeta">${meta}</span></span>`;
  const main = adm ? `<button class="tick" data-act="${done ? 'rundo' : 'rdone'}" data-id="${esc(r.id)}" aria-pressed="${done}" aria-label="${done ? 'להחזיר לפתוחות' : 'סימון שטופל'}: ${esc(r.text)}">${body}</button>` : `<div class="tick">${body}</div>`;
  const del = adm || (mine && !done) ? `<button class="mini danger" data-act="rdel" data-id="${esc(r.id)}" aria-label="מחיקת ${esc(r.text)}">×</button>` : '';
  return `<div class="row todo req${done ? ' on' : ''}">${main}${del}</div>`;
}
function paintReqs(el) {
  if (!S.reqOk) { el.innerHTML = '<p class="mut small">החוסרים עוד לא פעילים: מנהל צריך לעדכן את חוקי Firestore. הפרטים ב-README.</p>'; return }
  const { open, done } = reqLists(), adm = isAdmin();
  el.innerHTML = (open.length ? open.map(reqRow).join('')
    : `<div class="empty"><h2>אין חוסרים פתוחים</h2><p>${adm ? 'כשמישהו מהצוות יבקש משהו, זה יופיע כאן.' : 'צריך משהו לעבודה? כותבים למעלה ושולחים.'}</p></div>`)
    + (done.length ? `<div class="sec"><div class="chead"><h3 style="font-size:13px;color:var(--g11)">טופל לאחרונה</h3>${adm ? '<button class="mini danger" data-act="rclear">מחיקת מה שטופל</button>' : ''}</div>${done.map(reqRow).join('')}</div>` : '');
}
async function addReq() {
  const i = $('#rn'), text = i.value.trim().slice(0, REQ_MAX); if (!text) return;
  i.value = '';
  const ok = await act(() => setDoc(doc(collection(fs, 'requests')), { text, by: S.me.name, byId: S.me.id, created: Date.now(), status: 'open' }), isAdmin() ? 'הבקשה נוספה' : 'נשלח למנהלים');
  if (!ok) { if (!i.value) i.value = text; return }
  if (!isAdmin()) pushNtfy(`בקשה מ${S.me.name}`, text, { tags: ['wrench'], view: 'board/need' });
}
const reopenFields = () => ({ status: 'open', doneBy: deleteField(), doneAt: deleteField() });
async function doneReq(id) {
  const r = reqById(id); if (!r) return;
  await act(() => updateDoc(D('requests', id), { status: 'done', doneBy: S.me.name, doneAt: Date.now() }), `טופל: ${r.text}`, () => act(() => updateDoc(D('requests', id), reopenFields()), 'חזר לפתוחות'));
}

/* ---------- board ("לוח"): the shift brief, team messages and shortages in one tab ---------- */
// - בריף: managers post the brief for the shift and everyone reads it; the newest one stands on top.
// - הודעות: anyone on the team writes a short message everyone sees; people delete their own, managers any.
// - חוסרים: the shortages above, from the crew to managers.
// The menu count is briefs and messages you haven't opened yet (kept per phone, only from the last 2 days),
// plus open shortages for managers. Each part has its own error handler, so until the rules are deployed only it is off.
const BTABS = { brief: 'בריף', msg: 'הודעות', need: 'חוסרים' };
const POST_MAX = { brief: 2000, msg: 500 };
const POST_COL = { brief: 'briefs', msg: 'messages' };
const POST_LIMIT = { brief: 20, msg: 60 };
let knownPost = {};
function subscribeBoard() {
  knownPost = {};
  for (const k of ['brief', 'msg']) {
    unsubs.push(onSnapshot(query(collection(fs, POST_COL[k]), orderBy('created', 'desc'), limit(POST_LIMIT[k])), s => {
      S.posts[k] = s.docs.map(d => ({ id: d.id, ...d.data() })); S.boardOk[k] = true; alertPost(k, s); render(); paintBoard();
    }, e => { console.error(e); S.boardOk[k] = false; render(); paintBoard() }));
  }
}
const viewing = k => S.view === 'board' && S.btab === k && S.state === 'ready' && document.visibilityState === 'visible';
// A message on screen for a new brief or message from someone else, unless you're already looking at it.
function alertPost(k, snap) {
  const ids = snap.docs.map(d => d.id);
  if (!knownPost[k]) { knownPost[k] = new Set(ids); return }
  const fresh = snap.docChanges().filter(c => c.type === 'added' && !knownPost[k].has(c.doc.id) && !c.doc.metadata.hasPendingWrites).map(c => c.doc.data()).filter(p => p.byId !== S.me?.id);
  ids.forEach(i => knownPost[k].add(i));
  if (!fresh.length || viewing(k) || document.visibilityState !== 'visible') return;
  if (toastEl.classList.contains('show') && toastEl.querySelector('button')) return;  // don't hide someone's undo
  const p = fresh[0];
  toast(k === 'brief' ? `בריף חדש מ${p.by || 'מנהל'}` : fresh.length > 1 ? `${fresh.length} הודעות חדשות` : `${p.by || ''}: ${p.text}`.slice(0, 120));
}
const NEW_WINDOW = 2 * 24 * 3600e3;
function unseen(k) {
  const t = Math.max(S.seen[k] || 0, Date.now() - NEW_WINDOW);
  return S.posts[k].filter(p => (p.created || 0) > t && p.byId !== S.me?.id).length;
}
function markSeen(k) {
  const top = Math.max(0, ...S.posts[k].map(p => p.created || 0));
  if (top > (S.seen[k] || 0)) { S.seen[k] = top; ls.set('po.seen', S.seen) }
}
const tabCount = t => t === 'need' ? openReqCount() : unseen(t);
const boardCount = () => openReqCount() + unseen('brief') + unseen('msg');
const canDelPost = (k, p) => isAdmin() || (k === 'msg' && p.byId === S.me?.id);
function postRow(k, p, top) {
  const del = canDelPost(k, p) ? `<button class="mini danger" data-act="postdel" data-k="${k}" data-id="${esc(p.id)}" aria-label="מחיקה">×</button>` : '';
  const head = k === 'msg' ? `<b>${esc(p.by || '')}</b> ` : '';
  return `<div class="row post${top ? ' top' : ''}"><div class="pbody"><div class="pt">${head}${esc(p.text)}</div><span class="un tmeta">${k === 'brief' ? esc(p.by || '') + ' · ' : ''}${when(p.created)}</span></div>${del}</div>`;
}
// Only the list part is redrawn, so a live change never wipes what someone is typing.
function paintBoard() {
  const el = document.getElementById('blist'); if (!el) return;
  const k = S.btab, adm = isAdmin();
  if (k !== 'need' && viewing(k)) markSeen(k);
  document.querySelectorAll('[data-act=btab]').forEach(b => { const n = tabCount(b.dataset.t); b.innerHTML = BTABS[b.dataset.t] + (n ? `<span class="n">${n}</span>` : '') });
  const nav = document.querySelector('#nav a[data-v=board]'); if (nav) { const n = boardCount(); nav.innerHTML = 'לוח' + (n ? `<span class="n">${n}</span>` : '') }
  if (k === 'need') return paintReqs(el);
  if (!S.boardOk[k]) { el.innerHTML = `<p class="mut small">${k === 'brief' ? 'הבריף עוד לא פעיל' : 'ההודעות עוד לא פעילות'}: מנהל צריך לעדכן את חוקי Firestore. הפרטים ב-README.</p>`; return }
  const list = S.posts[k];
  if (!list.length) {
    el.innerHTML = k === 'brief' ? `<div class="empty"><h2>אין עדיין בריף</h2><p>${adm ? 'כותבים למעלה מה הצוות צריך לדעת למשמרת.' : 'כשמנהל יכתוב בריף למשמרת, הוא יופיע כאן.'}</p></div>`
      : '<div class="empty"><h2>אין הודעות</h2><p>אפשר לכתוב למעלה הודעה לכל הצוות.</p></div>';
    return;
  }
  el.innerHTML = k === 'brief'
    ? postRow(k, list[0], true) + (list.length > 1 ? `<div class="sec"><h3 style="font-size:13px;color:var(--g11)">בריפים קודמים</h3>${list.slice(1, 10).map(p => postRow(k, p)).join('')}</div>` : '')
    : list.map(p => postRow(k, p)).join('');
}
function renderBoard(m) {
  const k = BTABS[S.btab] ? S.btab : (S.btab = 'brief'), adm = isAdmin();
  const intro = {
    brief: adm ? 'מה הצוות צריך לדעת למשמרת. הבריף האחרון מופיע לכולם למעלה.' : 'מה צריך לדעת למשמרת, מהמנהלים.',
    msg: 'הודעות לכל הצוות. כולם רואים, וכל אחד יכול לכתוב.',
    need: adm ? 'מה הצוות צריך לעבודה: ציוד, כלים, כל מה שחסר. מסמנים כשזה טופל, ומי שביקש רואה את זה.' : 'חסר לך משהו לעבודה? רשת לכיור, סכין, כפפות. כותבים שורה, והמנהלים רואים אותה.'
  }[k];
  const form = k === 'brief' ? (adm ? `<form id="bF"><textarea id="bt" rows="4" maxlength="${POST_MAX.brief}" placeholder="למשל: אירוע של 20 איש ב-21:00, נגמר הסלמון, מנה חדשה בתפריט" aria-label="בריף חדש"></textarea><p style="margin:8px 0 0"><button class="btn">פרסום הבריף</button></p></form>` : '')
    : k === 'msg' ? `<form id="mF"><div class="addx"><input id="mn" maxlength="${POST_MAX.msg}" placeholder="הודעה לכל הצוות" aria-label="הודעה חדשה" autocomplete="off"><button class="btn">שליחה</button></div></form>`
    : `<form id="rF"><div class="addx"><input id="rn" maxlength="${REQ_MAX}" placeholder="למשל: רשת חדשה לכיור" aria-label="מה צריך" autocomplete="off"><button class="btn">שליחה</button></div></form>`;
  m.innerHTML = `<h2>לוח</h2><div class="seg" role="group" aria-label="לוח">${Object.entries(BTABS).map(([t, l]) => `<button type="button" data-act="btab" data-t="${t}" aria-pressed="${k === t}">${l}</button>`).join('')}</div>
  <p class="mut">${intro}</p>${form}<div id="blist" style="margin-top:12px"></div>`;
  paintBoard();
}
async function addPost(k) {
  const i = k === 'brief' ? $('#bt') : $('#mn'), text = i.value.trim().slice(0, POST_MAX[k]); if (!text) return;
  i.value = '';
  const ok = await act(() => setDoc(doc(collection(fs, POST_COL[k])), { text, by: S.me.name, byId: S.me.id, created: Date.now() }), k === 'brief' ? 'הבריף פורסם' : 'ההודעה נשלחה');
  if (!ok && !i.value) i.value = text;
}

/* ---------- opening and closing checklists ---------- */
// A fixed list per shift (פתיחה, סגירה: the shifts in config.js) that managers write once. Whoever is on the shift
// ticks each item as they do it, so they can check themselves that nothing was missed. Ticks count for the day only:
// like a daily task, an item is "done" when it was ticked since the day turned over (CONFIG.dayStartHour), so every
// morning the lists start clean with nothing to reset. Each tick keeps who did it and when, for managers to see.
// Crew can tick and untick; only managers add, remove or reorder items. Own error handler, like the tasks list.
const CHK_MAX = 200;
const isChecked = c => (c.doneAt || 0) >= periodStart('daily');
const chkItems = k => S.checks.filter(c => c.list === k).sort((a, b) => (a.sort || 0) - (b.sort || 0) || (a.created || 0) - (b.created || 0));
const ttab = () => S.ttab === 'stats' || SHIFTS.some(x => x.k === S.ttab) ? S.ttab : 'tasks';
function subscribeChecks() {
  unsubs.push(onSnapshot(collection(fs, 'checks'), s => { S.checks = s.docs.map(d => ({ id: d.id, ...d.data() })); S.chkOk = true; render(); paintChecks() },
    e => { console.error(e); S.chkOk = false; render(); paintChecks() }));
}
// Tabs on top of the tasks page: the to-do list, then one checklist per shift with how much of it is done today.
function ttabsHtml() {
  const t = ttab(), cnt = k => { const l = chkItems(k); return l.length ? ` <small>${l.filter(isChecked).length}/${l.length}</small>` : '' };
  return `<div class="seg ttabs" role="group" aria-label="משימות וצ׳קליסטים"><button type="button" data-act="ttab" data-t="tasks" aria-pressed="${t === 'tasks'}">משימות</button>${SHIFTS.map(x => `<button type="button" data-act="ttab" data-t="${esc(x.k)}" aria-pressed="${t === x.k}">${esc(x.label)}${cnt(x.k)}</button>`).join('')}<button type="button" data-act="ttab" data-t="stats" aria-pressed="${t === 'stats'}">סטטיסטיקה</button></div>`;
}
function chkRow(c, i, n) {
  const on = isChecked(c), adm = isAdmin();
  const meta = on ? `סומן ע״י ${esc(c.doneBy || '')} · ${when(c.doneAt)}` : c.doneAt ? `לאחרונה: ${esc(c.doneBy || '')} · ${when(c.doneAt)}` : '';
  const tools = adm ? `<span class="ctools"><button class="mini" data-act="cup" data-id="${esc(c.id)}" aria-label="להעלות: ${esc(c.text)}"${i ? '' : ' disabled'}>↑</button><button class="mini" data-act="cdown" data-id="${esc(c.id)}" aria-label="להוריד: ${esc(c.text)}"${i < n - 1 ? '' : ' disabled'}>↓</button><button class="mini danger" data-act="cdel" data-id="${esc(c.id)}" aria-label="מחיקת ${esc(c.text)}">×</button></span>` : '';
  return `<div class="row todo${on ? ' on' : ''}"><button class="tick" data-act="${on ? 'cundo' : 'cdone'}" data-id="${esc(c.id)}" aria-pressed="${on}" aria-label="${on ? 'ביטול הסימון' : 'סימון שבוצע'}: ${esc(c.text)}"><span class="box"></span><span><span class="nm">${esc(c.text)}</span>${meta ? `<span class="un tmeta">${meta}</span>` : ''}</span></button>${tools}</div>`;
}
// Only the list and the tab counts are redrawn, so a live tick never wipes what a manager is typing.
function paintChecks() {
  const tabs = document.querySelector('.ttabs'); if (tabs) tabs.outerHTML = ttabsHtml();
  const el = document.getElementById('clist'); if (!el) return;
  if (!S.chkOk) { el.innerHTML = '<p class="mut small">הצ׳קליסטים עוד לא פעילים: מנהל צריך לעדכן את חוקי Firestore. הפרטים ב-README.</p>'; return }
  const k = el.dataset.list, l = chkItems(k), d = l.filter(isChecked).length;
  if (!l.length) { el.innerHTML = `<div class="empty"><h2>הצ׳קליסט ריק</h2><p>${isAdmin() ? 'הוסיפו למעלה את מה שצריך לעשות, פריט אחרי פריט.' : 'מנהל עוד לא הוסיף פריטים לצ׳קליסט הזה.'}</p></div>`; return }
  el.innerHTML = `<div class="cprog${d === l.length ? ' all' : ''}"><div class="chead"><b>${d === l.length ? 'הכל בוצע היום' : `${d} מתוך ${l.length} בוצעו היום`}</b></div><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${l.length}" aria-valuenow="${d}" aria-label="התקדמות"><i style="width:${Math.round(100 * d / l.length)}%"></i></div></div>`
    + l.map((c, i) => chkRow(c, i, l.length)).join('');
}
function renderChecklist(m, k) {
  const label = SHIFTS.find(x => x.k === k)?.label || k;
  m.innerHTML = `${ttabsHtml()}<h2>צ׳קליסט ${esc(label)}</h2><p class="mut">מסמנים כל דבר שעשיתם ב${esc(label)}, ככה בודקים ששום דבר לא נשכח. הסימונים מתאפסים כל יום ב-${DAY_START}:00.</p>
  ${isAdmin() ? `<form id="cF"><div class="addx"><input id="cn" maxlength="${CHK_MAX}" placeholder="פריט חדש, למשל להדליק את המזגן" aria-label="פריט חדש לצ׳קליסט ${esc(label)}" autocomplete="off"><button class="btn">הוספה</button></div></form>` : ''}
  <div id="clist" data-list="${esc(k)}" style="margin-top:12px"></div>`;
  paintChecks();
}
async function addCheck() {
  const k = ttab(), i = $('#cn'), text = i.value.trim().slice(0, CHK_MAX); if (!text || k === 'tasks') return;
  i.value = ''; const l = chkItems(k), sort = l.length ? Math.max(...l.map(c => c.sort || 0)) + 1 : 1;
  await act(() => setDoc(doc(collection(fs, 'checks')), { list: k, text, sort, by: S.me.name, byId: S.me.id, created: Date.now() }), 'הפריט נוסף');
}
const chkFields = () => ({ doneBy: deleteField(), doneById: deleteField(), doneAt: deleteField() });
async function tickCheck(id, on) {
  const c = S.checks.find(x => x.id === id); if (!c) return;
  if (!on) return act(() => untickLogged('check', id, chkFields(), c.doneAt), 'הסימון בוטל');
  const at = Date.now();
  await act(() => tickLogged('check', id, c.text, { doneBy: S.me.name, doneById: S.me.id, doneAt: at }), `בוצע: ${c.text}`,
    () => act(() => untickLogged('check', id, chkFields(), at), 'הסימון בוטל'));
}
// Swap with the neighbour above or below, in one write.
async function moveCheck(id, dir) {
  const c = S.checks.find(x => x.id === id); if (!c) return;
  const l = chkItems(c.list), i = l.indexOf(c), o = l[i + dir]; if (!o) return;
  const bt = writeBatch(fs);
  l.forEach((x, j) => { const want = j === i ? i + dir + 1 : j === i + dir ? i + 1 : j + 1; if (x.sort !== want) bt.update(D('checks', x.id), { sort: want }) });
  await act(() => bt.commit());
}

/* ---------- stats: how many tasks and checklist items each person did ---------- */
// Every tick of a task or a checklist item also writes one entry to `done` ({kind, ref, text, by, byId, at, month}), in the
// same batch, and unticking removes it again. The items themselves keep only their latest tick, so without this a repeating
// task done every day would count once. A task counts once per work day, however often it is ticked and unticked.
// Shifts come from the shift plans (`plans`): who was put on which shift. Only days up to today count.
// If the rules for `done` aren't deployed yet, ticks still work; they just aren't counted.
const LOG = 'done';
let logOk = true;
const workDay = ms => dkey(new Date(ms - DAY_START * 3600e3));
const logId = (ref, at) => `${ref}_${at}`;
async function tickLogged(kind, id, text, fields) {
  const col = kind === 'task' ? 'todos' : 'checks', at = fields.doneAt;
  if (logOk) {
    try {
      const b = writeBatch(fs);
      b.update(D(col, id), fields);
      b.set(D(LOG, logId(id, at)), { kind, ref: id, text: String(text || '').slice(0, 200), by: S.me.name, byId: S.me.id, at, month: workDay(at).slice(0, 7) });
      return await b.commit();
    } catch (e) { if (e.code !== 'permission-denied') throw e; logOk = false; console.warn('stats log off', e) }
  }
  await updateDoc(D(col, id), fields);
}
// Unticking someone else's tick removes their entry too, so the numbers match what was really done.
async function untickLogged(kind, id, fields, prevAt) {
  const col = kind === 'task' ? 'todos' : 'checks';
  if (logOk && prevAt) {
    try { const b = writeBatch(fs); b.update(D(col, id), fields); b.delete(D(LOG, logId(id, prevAt))); return await b.commit() }
    catch (e) { if (e.code !== 'permission-denied') throw e; console.warn('stats log', e) }
  }
  await updateDoc(D(col, id), fields);
}
const SPERIODS = { week: 'השבוע', month: 'החודש', last: 'חודש שעבר' };
function periodRange(k, now = Date.now()) {
  const t = parseKey(workDay(now));
  if (k === 'week') return { from: dkey(weekStart(t)), to: dkey(t) };
  if (k === 'last') { const s = new Date(t.getFullYear(), t.getMonth() - 1, 1); return { from: dkey(s), to: dkey(new Date(t.getFullYear(), t.getMonth(), 0)) } }
  return { from: dkey(new Date(t.getFullYear(), t.getMonth(), 1)), to: dkey(t) };
}
// This month and last month cover all three periods (a week that started last month too).
function subscribeStats() {
  const t = parseKey(workDay(Date.now())), cur = dkey(t).slice(0, 7), prev = dkey(new Date(t.getFullYear(), t.getMonth() - 1, 1)).slice(0, 7);
  const key = `${S.me.id}|${isAdmin()}|${cur}`; if (S.statSub === key) return;
  S.statSub = key; S.done = {}; S.plans = {};
  for (const m of [prev, cur]) {
    const q = isAdmin() ? query(collection(fs, LOG), where('month', '==', m)) : query(collection(fs, LOG), where('byId', '==', S.me.id), where('month', '==', m));
    unsubs.push(onSnapshot(q, s => { S.done[m] = s.docs.map(d => ({ id: d.id, ...d.data() })); S.statOk = true; render() }, e => { console.error(e); S.statOk = false; render() }));
  }
  for (let w = weekStart(new Date(t.getFullYear(), t.getMonth() - 1, 1)); w <= t; w = addDays(w, 7)) {
    const wk = dkey(w);
    unsubs.push(onSnapshot(D('plans', wk), s => { S.plans[wk] = s.exists() ? s.data() : null; render() }, e => console.error(e)));
  }
}
// What was done: the entries in `done`, plus the latest tick still on each task and checklist item (from before
// entries were kept). One per item per work day.
function doneEntries() {
  const out = new Map(), add = e => { if (!e.byId || !e.at) return; const k = e.ref + '|' + workDay(e.at); if (!out.has(k)) out.set(k, e) };
  Object.values(S.done).flat().forEach(add);
  const item = kind => t => t.doneById && t.doneAt && add({ kind, ref: t.id, text: t.text, by: t.doneBy, byId: t.doneById, at: t.doneAt });
  [...S.todosRep, ...S.todosDone].filter(t => t.done).forEach(item('task'));
  S.checks.forEach(item('check'));
  return [...out.values()];
}
function statRows(k) {
  const { from, to } = periodRange(k), rows = new Map();
  const row = (id, name) => { let r = rows.get(id); if (!r) rows.set(id, r = { id, name: name || '', tasks: 0, checks: 0, shifts: 0, active: 0, days: new Set(), items: [] }); if (!r.name && name) r.name = name; return r };
  for (const e of doneEntries()) {
    const d = workDay(e.at); if (d < from || d > to) continue;
    if (!isAdmin() && e.byId !== S.me.id) continue;
    const r = row(e.byId, e.by); r[e.kind === 'check' ? 'checks' : 'tasks']++; r.days.add(d); r.items.push(e);
  }
  for (const [wk, plan] of Object.entries(S.plans)) {
    if (!plan?.days) continue;
    for (let i = 0; i < 7; i++) {
      const d = dkey(addDays(parseKey(wk), i)); if (d < from || d > to) continue;
      for (const sh of SHIFTS) for (const p of plan.days[i]?.[sh.k] || []) {
        if (!p?.id || (!isAdmin() && p.id !== S.me.id)) continue;
        const r = row(p.id, p.name); r.shifts++; if (r.days.has(d)) r.active++;
      }
    }
  }
  for (const r of rows.values()) {
    const u = S.users.find(x => x.id === r.id); if (u) r.name = u.name; else if (r.id === S.me.id) r.name = S.me.name;
    r.total = r.tasks + r.checks; r.rate = r.shifts ? r.total / r.shifts : null;
    r.items.sort((a, b) => b.at - a.at);
  }
  // Most done per shift first; people who weren't on the plan in this period come last, by how much they did.
  return [...rows.values()].filter(r => r.total || r.shifts)
    .sort((a, b) => (b.rate !== null) - (a.rate !== null) || (b.rate ?? b.total) - (a.rate ?? a.total) || b.total - a.total || a.name.localeCompare(b.name, 'he'));
}
const fmt1 = n => n === null ? '–' : String(Math.round(n * 10) / 10);
const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '–';
const splitText = r => [r.tasks ? plural(r.tasks, 'משימה אחת', 'משימות') : '', r.checks ? plural(r.checks, 'פריט אחד בצ׳קליסט', 'פריטים בצ׳קליסט') : ''].filter(Boolean).join(', ');
const itemLine = e => `<div class="row"><span class="nm" style="flex:1">${esc(e.text || '')}${e.kind === 'check' ? ' <span class="tag">צ׳קליסט</span>' : ''}</span><span class="un">${when(e.at)}</span></div>`;
function renderStats(m) {
  subscribeStats();
  const k = SPERIODS[S.speriod] ? S.speriod : 'week', seg = `<div class="seg" role="group" aria-label="תקופה">${Object.entries(SPERIODS).map(([p, l]) => `<button type="button" data-act="speriod" data-p="${p}" aria-pressed="${k === p}">${l}</button>`).join('')}</div>`;
  const head = `${ttabsHtml()}<h2>סטטיסטיקה</h2>`;
  if (!S.statOk) { m.innerHTML = head + '<p class="mut small">הסטטיסטיקה עוד לא פעילה: מנהל צריך לעדכן את חוקי Firestore. הפרטים ב-README.</p>'; return }
  const rows = statRows(k), how = `<p class="small mut">נספר כל סימון של משימה או של פריט בצ׳קליסט. משימה חוזרת נספרת פעם אחת בכל יום. המשמרות לפי סידור המשמרות, עד היום.</p>`;
  if (!isAdmin()) {
    const r = rows.find(x => x.id === S.me.id) || { total: 0, tasks: 0, checks: 0, shifts: 0, active: 0, rate: null, items: [] };
    m.innerHTML = `${head}<p class="mut">כמה עשית ${SPERIODS[k]}.</p>${seg}
    <div class="card hot"><div class="stats3"><div><b>${r.total}</b><span>ביצעת</span></div><div><b>${r.shifts}</b><span>משמרות</span></div><div><b>${fmt1(r.rate)}</b><span>למשמרת</span></div></div>
    ${r.total ? `<p class="small mut" style="margin:10px 0 0">${splitText(r)}${r.shifts ? ` · סימנת משהו ב-${r.active} מתוך ${r.shifts} משמרות (${pct(r.active, r.shifts)})` : ''}</p>` : `<p class="small mut" style="margin:10px 0 0">עוד לא סימנת משימות ${SPERIODS[k]}.</p>`}</div>
    ${r.items.length ? `<div class="sec"><h3>מה עשית</h3>${r.items.slice(0, 30).map(itemLine).join('')}</div>` : ''}${how}`;
    return;
  }
  const team = rows.reduce((a, r) => (a.total += r.total, a.shifts += r.shifts, a), { total: 0, shifts: 0 }), max = Math.max(0, ...rows.map(r => r.rate || 0));
  const card = (r, i) => `<details class="card srow" data-open="st-${esc(r.id)}"${S.open['st-' + r.id] ? ' open' : ''}><summary><span class="sn">${r.rate !== null ? i + 1 + '. ' : ''}${esc(r.name || 'עובד שהוסר')}</span>${i === 0 && r.rate ? ' <span class="badge">מקום ראשון</span>' : ''}<span class="sv">${r.rate !== null ? fmt1(r.rate) + ' למשמרת' : 'לא בסידור'}</span></summary>
    ${r.rate !== null ? `<div class="bar" aria-hidden="true"><i style="width:${max ? Math.round(100 * r.rate / max) : 0}%"></i></div>` : ''}
    <div class="small">${plural(r.total, 'ביצוע אחד', 'ביצועים')} · ${plural(r.shifts, 'משמרת אחת', 'משמרות')}${r.shifts ? ` · סימונים ב-${r.active} מתוך ${r.shifts} משמרות (${pct(r.active, r.shifts)})` : ''} · ${pct(r.total, team.total)} מכל מה שהצוות עשה</div>
    ${r.total ? `<div class="un">${splitText(r)}</div>` : ''}
    ${r.items.length ? `<div class="sec">${r.items.slice(0, 15).map(itemLine).join('')}</div>` : ''}</details>`;
  m.innerHTML = `${head}<p class="mut">מי עשה כמה ${SPERIODS[k]}, ומי עשה הכי הרבה ביחס למשמרות שלו.</p>${seg}
  ${rows.length ? `<div class="card"><div class="stats3"><div><b>${team.total}</b><span>ביצועים</span></div><div><b>${team.shifts}</b><span>משמרות</span></div><div><b>${fmt1(team.shifts ? team.total / team.shifts : null)}</b><span>למשמרת</span></div></div></div>
  ${rows.map(card).join('')}` : `<div class="empty"><h2>אין עדיין נתונים ${SPERIODS[k]}</h2><p>כשמישהו יסמן משימה או פריט בצ׳קליסט, זה יופיע כאן.</p></div>`}${how}`;
}

/* ---------- render ---------- */
function banner(t) { $('#banner').innerHTML = t ? `<div class="banner">${esc(t)}</div>` : '' }
function focusedInput() { const a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && $('#main').contains(a) }
function render(force) {
  if (!force && focusedInput()) { S.pending = true; if (S.state === 'ready' && isAdmin() && S.view === 'manage' && S.mtab === 'vendors') paintProducts(); return }
  S.pending = false;
  const m = $('#main'), nav = $('#nav'), me = $('#me');
  setFoot(false);
  const ready = S.state === 'ready';
  me.hidden = !ready; if (ready) me.textContent = S.me.name + ' · יציאה';
  nav.hidden = !ready;
  let v = S.view; if (!isAdmin() && !['order', 'tasks', 'board', 'shifts'].includes(v)) v = 'order';
  const n = isAdmin() ? new Set(openOrders().map(o => o.vendorId)).size : 0;
  nav.querySelectorAll('a').forEach(a => {
    a.hidden = a.hasAttribute('data-adm') && !isAdmin();
    a.toggleAttribute('aria-current', a.dataset.v === v);
    if (a.dataset.v === 'totals') a.innerHTML = 'להזמנה' + (n ? `<span class="n">${n}</span>` : '');
    if (a.dataset.v === 'tasks') { const k = openTodoCount(); a.innerHTML = 'משימות' + (k ? `<span class="n">${k}</span>` : '') }
    if (a.dataset.v === 'board') { const k = boardCount(); a.innerHTML = 'לוח' + (k ? `<span class="n">${k}</span>` : '') }
  });
  const oo = openOrders().length;
  $('#sub').textContent = !ready ? 'מסמנים מה חסר, והכל מצטבר לרשימה אחת לכל ספק.'
    : isAdmin() ? (oo ? `${plural(oo, 'רשימה אחת פתוחה', 'רשימות פתוחות')} מהצוות, ${plural(n, 'ספק אחד', 'ספקים')} להזמין מהם.` : 'אין כרגע מה להזמין.')
      : `היי ${S.me.name}, מה חסר היום?`;
  if (S.state === 'noconfig') m.innerHTML = `<div class="empty"><h2>כמעט מוכן</h2><p>צריך להוסיף את הגדרות Firebase לקובץ config.js.</p></div>`;
  else if (S.state === 'error') m.innerHTML = `<div class="empty"><h2>אין חיבור</h2><p>${esc(S.err)}</p></div>`;
  else if (S.state === 'loading') m.innerHTML = '<p class="mut">טוען…</p>';
  else if (S.state === 'login') renderLogin(m);
  else if (S.state === 'newpin') renderNewPin(m);
  else if (v === 'order') renderOrder(m);
  else if (v === 'totals') renderTotals(m);
  else if (v === 'tasks') renderTasks(m);
  else if (v === 'board') renderBoard(m);
  else if (v === 'shifts') renderShifts(m);
  else if (v === 'history') renderHistory(m);
  else renderManage(m);
}
function setFoot(on) { $('#foot').hidden = !on; document.body.classList.toggle('hasfoot', on) }
document.addEventListener('focusout', () => setTimeout(() => { if (S.pending && !focusedInput()) render(true) }, 0));

/* ---------- login / setup ---------- */
function renderLogin(m) {
  if (S.setup) {
    m.innerHTML = `<h2>הגדרה ראשונה</h2><p class="mut">יוצר את חשבון המנהל הראשון. עובד רק פעם אחת.</p>
    <form id="setupF"><label for="sn">שם</label><input id="sn" required autocomplete="name">
    <label for="sp">טלפון <span class="mut">(לא חובה, לוואטסאפ)</span></label><input id="sp" type="tel" inputmode="tel" autocomplete="tel" placeholder="050-0000000">
    <label for="sk">קוד כניסה שתבחרו (4–6 ספרות)</label><input id="sk" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" required autocomplete="off" style="direction:ltr;text-align:center;letter-spacing:.3em">
    <p><button class="btn wide">יצירת חשבון מנהל</button></p></form><button class="link" data-act="nosetup">חזרה לכניסה</button>`; return;
  }
  const key = k => `<button type="button" class="kp" data-act="kp" data-k="${k}">${k}</button>`;
  m.innerHTML = `<form id="loginF" class="pinpad"><h2 class="disp">מי במשמרת?</h2><p class="mut">הקוד האישי שלך, 4–6 ספרות.</p>
  <input id="lc" type="password" inputmode="none" maxlength="6" autocomplete="off" aria-label="קוד כניסה" placeholder="• • • •">
  <p id="lerr" class="err" role="alert"></p>
  <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key).join('')}<button type="button" class="kp fn" data-act="kp" data-k="del" aria-label="מחיקה">⌫</button>${key(0)}<button class="kp go" aria-label="כניסה">כניסה</button></div></form>
  ${new URLSearchParams(location.search).has('setup') ? '<p class="small mut" style="margin-top:28px;text-align:center">פעם ראשונה? <button class="link" data-act="setup">יצירת מנהל ראשון</button></p>' : ''}`;
}

// A code set by a manager is temporary: the first login asks for a personal one.
const weakPin = p => /^(\d)\1+$/.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p);
function renderNewPin(m) {
  m.innerHTML = `<form id="npF" class="pinpad"><h2 class="disp">היי ${esc(S.me.name)}, בחרו קוד אישי</h2>
  <p class="mut">הקוד שקיבלתם ממנהל זמני. בחרו קוד אישי חדש של 4–6 ספרות. איתו תיכנסו מעכשיו.</p>
  <label for="np1">קוד חדש</label><input id="np1" class="pinin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password">
  <label for="np2">שוב, לאישור</label><input id="np2" class="pinin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password">
  <p id="nperr" class="err" role="alert"></p><button class="btn wide">שמירת הקוד</button></form>
  <p style="text-align:center"><button class="link" data-act="logout">יציאה</button></p>`;
}
async function changeOwnPin(f) {
  const a = $('#np1').value.replace(/\D/g, ''), b2 = $('#np2').value.replace(/\D/g, ''), err = $('#nperr');
  const bad = !pinOk(a) ? 'הקוד צריך להיות 4–6 ספרות.' : a !== b2 ? 'שני הקודים לא זהים.' : a === S.me.pin ? 'זה הקוד הזמני. בחרו קוד אחר.' : weakPin(a) ? 'קוד קל מדי לניחוש (כמו 1111 או 1234). בחרו אחר.' : '';
  if (bad) { err.textContent = bad; return }
  const btn = f.querySelector('button'); btn.disabled = true; err.textContent = '';
  try {
    if ((await getDoc(D('users', a))).exists()) { err.textContent = 'הקוד הזה תפוס. בחרו אחר.'; btn.disabled = false; return }
    const { pin: old, mustChange, ...data } = S.me, b = writeBatch(fs);
    b.set(D('users', a), data); b.delete(D('users', old)); b.set(D('sessions', uid), { pin: a, at: Date.now() });
    await b.commit(); document.activeElement?.blur(); setMe(a, data); toast('הקוד נשמר. מעכשיו נכנסים איתו.');
  } catch (e2) { console.error(e2); err.textContent = errMsg(e2); btn.disabled = false }
}

/* ---------- order ---------- */
function renderOrder(m) {
  if (!S.vid || !vById(S.vid)) {
    S.vid = null;
    const mine = myOpen();
    m.innerHTML = `<h2>בחרו ספק</h2><p class="mut">מסמנים מה צריך ושולחים. אפשר לשלוח כמה רשימות שרוצים.</p>
    ${S.vendors.length ? `<div class="grid">${S.vendors.map(v => { const d = draftCount(v.id); return `<button class="vend" data-act="pick" data-id="${esc(v.id)}"><b>${esc(v.name)}</b><span class="mut small">${prodsOf(v.id).length} פריטים</span>${d ? `<span class="badge">${d} בטיוטה</span>` : ''}</button>` }).join('')}</div>`
      : `<div class="empty"><h2>עוד אין ספקים</h2><p>${isAdmin() ? 'הוסיפו ספקים ומוצרים בניהול.' : 'מנהל צריך להוסיף ספקים קודם.'}</p>${isAdmin() ? '<a class="btn" href="#manage">הוספת ספקים</a>' : ''}</div>`}
    ${mine.length ? `<div class="sec"><h3>הרשימות שלך שמחכות להזמנה</h3>${mine.map(o => `<div class="who"><div><b>${esc(o.vendorName)}</b> <span class="mut small">· ${when(o.created)}</span><br><span class="small">${itemsText(o.items)}</span></div><button class="mini danger" data-act="delOrder" data-id="${esc(o.id)}">מחיקה</button></div>`).join('')}</div>` : ''}`;
    return;
  }
  const v = vById(S.vid), ps = prodsOf(v.id), c = S.cart[v.id] || {};
  m.innerHTML = `<div class="back"><button class="link" data-act="vback">→ חזרה לספקים</button></div>
  <h2>${esc(v.name)}</h2>
  ${(S.taken[v.id] || []).length ? `<p class="small mut">${plural(S.taken[v.id].length, 'רשימה אחת מהצוות כבר בפנים', 'רשימות מהצוות כבר בפנים')}. "איפוס" מחזיר אותן ל"להזמנה".</p>` : ''}
  ${ps.length > 8 ? `<input id="flt" type="search" placeholder="חיפוש ב-${ps.length} פריטים" aria-label="חיפוש" value="${esc(S.filter)}" style="margin-top:8px">` : ''}
  <div id="plist" style="margin-top:8px">${ps.length ? ps.map(p => { const q = c[p.id] || 0; return `<div class="row${q ? ' on' : ''}" data-pid="${esc(p.id)}" data-k="${esc((p.name || '').toLowerCase())}"><button class="tick" data-act="tick" data-pid="${esc(p.id)}"><span class="box"></span><span><span class="nm">${esc(p.name)}</span> <span class="un">${esc(p.unit || '')}</span></span></button><div class="step"><button class="m" data-act="dec" data-pid="${esc(p.id)}" aria-label="פחות ${esc(p.name)}">−</button><b>${q ? fmt(q) : ''}</b><button class="p" data-act="inc" data-pid="${esc(p.id)}" aria-label="עוד ${esc(p.name)}">+</button></div></div>` }).join('') : '<p class="mut">אין עדיין מוצרים לספק הזה. אפשר להוסיף למטה.</p>'}</div>
  <div class="sec"><h3>משהו שלא ברשימה?</h3><div id="xlist"></div>
  <form class="addx" id="xF"><input id="xn" placeholder="פריט, למשל קומקווט" aria-label="פריט נוסף"><input id="xq" class="q" inputmode="decimal" value="1" aria-label="כמות"><button class="btn" aria-label="הוספה">+</button></form></div>
  <div class="sec"><label for="note">הערה <span class="mut">(לא חובה)</span></label><textarea id="note" placeholder="למשל: אבוקדו בשל, צריך עד שישי">${esc(S.note[v.id] || '')}</textarea></div>`;
  applyFilter(); paintExtras(); paintFoot(); setFoot(true);
}
function applyFilter() { const f = S.filter.trim().toLowerCase(); document.querySelectorAll('#plist .row').forEach(r => r.hidden = !!f && !r.dataset.k.includes(f)) }
function paintRow(pid) { const r = document.querySelector(`#plist .row[data-pid="${CSS.escape(pid)}"]`); if (!r) return; const q = (S.cart[S.vid] || {})[pid] || 0; r.classList.toggle('on', q > 0); r.querySelector('.step b').textContent = q ? fmt(q) : '' }
function paintExtras() { const x = S.extra[S.vid] || [], el = $('#xlist'); if (!el) return; el.innerHTML = x.map((it, i) => `<div class="row on"><div class="tick"><span class="box"></span><span class="nm">${esc(it.name)}</span></div><div class="step"><button class="m" data-act="xdec" data-i="${i}" aria-label="פחות">−</button><b>${fmt(it.qty)}</b><button class="p" data-act="xinc" data-i="${i}" aria-label="עוד">+</button></div></div>`).join('') }
function paintFoot() { const n = draftCount(S.vid), b = $('#sendBtn'); b.textContent = n ? `שליחת רשימה · ${plural(n, 'פריט אחד', 'פריטים')}` : 'שליחת רשימה'; b.disabled = !n; $('#clearBtn').disabled = !n && !(S.note[S.vid] || '').trim() }
function setQty(pid, q) { const c = S.cart[S.vid] || (S.cart[S.vid] = {}); if (q > 0) c[pid] = q; else delete c[pid]; saveDraft(); paintRow(pid); paintFoot() }

async function sendList() {
  const v = vById(S.vid); if (!v) return;
  const c = S.cart[v.id] || {}, items = [];
  for (const p of prodsOf(v.id)) if (c[p.id] > 0) items.push({ pid: p.id, name: p.name, unit: p.unit || '', qty: c[p.id] });
  for (const x of S.extra[v.id] || []) items.push({ pid: null, name: x.name, unit: '', qty: x.qty });
  if (!items.length) return;
  const tk = S.taken[v.id] || [], held = tk.filter(id => heldOrders().some(o => o.id === id));
  if (held.length < tk.length && !confirm('חלק מהרשימות שלקחת להזמנה הזאת חזרו בינתיים ל"להזמנה", ושם הן עדיין מחכות. הפריטים שלהן יופיעו פעמיים. לשלוח בכל זאת?')) return;
  const b = $('#sendBtn'); b.disabled = true; b.textContent = 'שולח…';
  try {
    const t = Date.now(), ref = doc(collection(fs, 'orders')), bt = writeBatch(fs);
    const from = held.map(id => ({ id, who: S.orders.find(o => o.id === id)?.who || '' }));
    bt.set(ref, { userId: S.me.id, who: S.me.name, vendorId: v.id, vendorName: v.name, items, note: (S.note[v.id] || '').trim(), status: 'open', created: t, ...(from.length ? { from } : {}) });
    for (const id of held) bt.update(D('orders', id), { status: 'merged', mergedInto: ref.id, mergedAt: t });
    await bt.commit();
    pushNtfy(`רשימה חדשה ל${v.name}`, `${S.me.name}: ${plainItems(items)}` + ((S.note[v.id] || '').trim() ? `\n${(S.note[v.id] || '').trim()}` : ''));
    delete S.cart[v.id]; delete S.extra[v.id]; delete S.note[v.id]; delete S.taken[v.id]; saveDraft();
    S.vid = null; S.filter = ''; render(true); scrollTo(0, 0); toast(`נשלח: ${plural(items.length, 'פריט אחד', 'פריטים')} ל${v.name}`);
  } catch (e) { console.error(e); toast(errMsg(e)); paintFoot() }
}

/* ---------- to order (admin) ---------- */
const lineKey = it => (it.pid && S.products.some(p => p.id === it.pid)) ? it.pid : 'x:' + String(it.name).trim().toLowerCase() + '|' + (it.unit || '');
function groups() {
  const g = new Map();
  for (const o of openOrders()) {
    const key = vById(o.vendorId) ? o.vendorId : 'n:' + o.vendorName;
    if (!g.has(key)) g.set(key, { key, vid: o.vendorId, v: vById(o.vendorId), name: vById(o.vendorId)?.name || o.vendorName || 'ספק', orders: [], lines: new Map(), notes: [] });
    const G = g.get(key); G.orders.push(o);
    if (o.note) G.notes.push({ who: o.who, note: o.note });
    for (const it of o.items || []) {
      const k = lineKey(it), p = S.products.find(x => x.id === it.pid);
      if (!G.lines.has(k)) G.lines.set(k, { k, name: p ? p.name : it.name, unit: p ? p.unit || '' : it.unit || '', qty: 0, who: new Map(), sort: p ? p.sort || 0 : Infinity });
      const L = G.lines.get(k), q = +it.qty || 0; L.qty += q; L.who.set(o.who, (L.who.get(o.who) || 0) + q);
    }
  }
  for (const G of g.values()) G.list = [...G.lines.values()].sort((a, b) => a.sort - b.sort);
  const order = S.vendors.map(v => v.id);
  return [...g.values()].filter(G => G.list.length).sort((a, b) => { const i = order.indexOf(a.vid), j = order.indexOf(b.vid); return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j) });
}
const lineText = L => `${L.name} – ${fmt(L.qty)}${L.unit ? ' ' + L.unit : ''}`;
function messageText(v, list) {
  const head = (v?.msgHead ?? '').trim() || CONFIG.messageHead || '';
  const foot = (v?.msgFoot ?? '').trim();
  return [head, list.map(lineText).join('\n'), foot].filter(Boolean).join('\n');
}
let lastGroups = [];
const H12 = 12 * 3600e3;
function ago(ms) { const m = Math.max(1, Math.round((Date.now() - ms) / 60000)); return m < 60 ? `לפני ${m} דק׳` : `לפני ${Math.round(m / 60)} שע׳` }
function vendorSends(G) { return S.sends.filter(s => s.via !== 'undo' && (G.vid ? s.vendorId === G.vid : s.vendorName === G.name)) }
function recentSends(G, others) { return vendorSends(G).filter(s => Date.now() - s.at < H12 && (!others || s.by !== S.me.name)) }
function linesText(s) { return (s.lines || []).map(L => `${L.name} ${fmt(L.qty)}${L.unit ? ' ' + L.unit : ''}`).join(', ') }
// Ask before a second order to the same vendor within 12 hours by someone else.
function dupOk(G) {
  const r = recentSends(G, true); if (!r.length) return true;
  return confirm(r.slice(0, 3).map(s => `${s.by} כבר הזמין/ה מ${G.name} ${ago(s.at)}:\n${linesText(s)}`).join('\n\n') + '\n\nלשלוח בכל זאת?');
}
function renderTotals(m) {
  const gs = lastGroups = groups();
  m.innerHTML = `<h2>להזמנה</h2><p class="mut">כל הרשימות הפתוחות, מחוברות לפי ספק. אחרי שליחה הן יורדות מכאן ונשמרות בהיסטוריה.</p>
  ${notifyCard()}
  ${ntfyCard()}
  ${heldCard()}
  ${gs.length ? gs.map((G, gi) => {
    const ppl = [...new Set(G.orders.map(o => o.who))], ph = phoneId(G.v?.phone), via = G.v?.via || 'whatsapp';
    const rec = recentSends(G), last = vendorSends(G)[0];
    const hit = new Map(); for (const s of [...rec].reverse()) for (const L of s.lines || []) hit.set(L.name, s);
    return `<div class="card vcard"><div class="chead"><h3>${esc(G.name)}</h3><span class="mut small">${plural(G.list.length, 'פריט אחד', 'פריטים')} · מ${ppl.map(esc).join(', ')}</span></div>
    ${rec.length ? `<div class="warn" role="note"><b>⚠ כבר הוזמן מ${esc(G.name)} ב-12 השעות האחרונות</b>${rec.slice(0, 3).map(s => `<div class="small">${esc(s.by || '')} · ${ago(s.at)}: ${esc(linesText(s))}</div>`).join('')}</div>`
      : last ? `<p class="lastline">הזמנה אחרונה: ${when(last.at)}${last.by ? ' · ' + esc(last.by) : ''} · <button class="link" data-act="vhist" data-n="${esc(last.vendorName)}">היסטוריה</button></p>` : ''}
    ${G.list.map(L => `<div class="line"><span class="q">${fmt(L.qty)}<span class="un"> ${esc(L.unit)}</span></span><span class="n">${hit.has(L.name) ? `<span class="tag fault">הוזמן ${ago(hit.get(L.name).at)}</span> ` : ''}${esc(L.name)}${ppl.length > 1 ? `<span class="w">${[...L.who].map(([w, q]) => esc(w) + ' ' + fmt(q)).join(' · ')}</span>` : ''}</span><button class="got" data-act="got" data-g="${gi}" data-k="${esc(L.k)}" aria-label="כבר הוזמן: ${esc(L.name)}">הוזמן</button></div>`).join('')}
    ${G.notes.map(n => `<div class="list-note"><b>${esc(n.who)}:</b> ${esc(n.note)}</div>`).join('')}
    <div class="acts">
      ${ph ? `<button class="btn ${via === 'whatsapp' ? 'wa' : ''}" data-act="send" data-g="${gi}">שליחה ב${via === 'sms' ? 'SMS' : 'וואטסאפ'}</button>` : ''}
      ${G.v ? `<button class="btn${ph ? ' ghost' : ''}" data-act="take" data-g="${gi}">הזמן</button>` : ''}
      <button class="btn ghost" data-act="copy" data-g="${gi}">העתקה</button>
      <button class="btn ghost" data-act="ordered" data-g="${gi}">סימון כהוזמן</button>
    </div>
    ${ph ? '' : `<p class="small mut">הוסיפו טלפון ל${esc(G.name)} בניהול כדי לשלוח בוואטסאפ בלחיצה. "הזמן" מעביר את הפריטים להזמנה שלך, להוסיף ולשנות לפני ששולחים.</p>`}
    <div id="cb${gi}"></div>
    <details class="sec"><summary>${plural(G.orders.length, 'רשימה אחת', 'רשימות')} לפי אנשים</summary>${G.orders.map(o => `<div class="who"><div><b>${esc(o.who)}</b> <span class="mut small">· ${when(o.created)}</span><br><span class="small">${itemsText(o.items)}</span></div><button class="mini danger" data-act="delOrder" data-id="${esc(o.id)}">מחיקה</button></div>`).join('')}</details></div>`
  }).join('') : `<div class="empty"><h2>הכל הוזמן</h2><p>כשהצוות ישלח רשימות הן יופיעו כאן, מחוברות לפי ספק ומוכנות לשליחה.</p></div>`}`;
}
function snapOrders(orders) { return orders.map(o => ({ id: o.id, items: o.items || [], doneItems: o.doneItems || [], status: o.status })) }
async function restore_(snap, sendId) {
  await act(async () => {
    const b = writeBatch(fs);
    for (const s of snap) b.update(D('orders', s.id), { items: s.items, doneItems: s.doneItems, status: s.status, orderedAt: deleteField(), orderedBy: deleteField() });
    if (sendId) b.delete(D('sends', sendId));
    await b.commit();
  }, 'בוטל, חזר לרשימה');
}
async function markOrdered(G, via, label) {
  const snap = snapOrders(G.orders), t = Date.now(), b = writeBatch(fs), sref = doc(collection(fs, 'sends'));
  for (const o of G.orders) b.update(D('orders', o.id), { status: 'ordered', orderedAt: t, orderedBy: S.me.name });
  b.set(sref, { vendorId: G.vid || '', vendorName: G.name, via, text: messageText(G.v, G.list), lines: G.list.map(L => ({ name: L.name, unit: L.unit, qty: L.qty, who: [...L.who.keys()] })), orders: G.orders.map(o => ({ id: o.id, who: o.who, note: o.note || '' })), at: t, by: S.me.name });
  await act(() => b.commit(), label || `${G.name} סומן כהוזמן`, () => restore_(snap, sref.id));
}
async function gotLine(G, k) {
  const touched = G.orders.filter(o => (o.items || []).some(it => lineKey(it) === k));
  const L = G.lines.get(k), snap = snapOrders(touched), t = Date.now(), b = writeBatch(fs), sref = doc(collection(fs, 'sends'));
  for (const o of touched) {
    const keep = o.items.filter(it => lineKey(it) !== k), gone = o.items.filter(it => lineKey(it) === k);
    const upd = { items: keep, doneItems: [...(o.doneItems || []), ...gone.map(it => ({ ...it, at: t }))] };
    if (!keep.length) Object.assign(upd, { status: 'ordered', orderedAt: t, orderedBy: S.me.name });
    b.update(D('orders', o.id), upd);
  }
  b.set(sref, { vendorId: G.vid || '', vendorName: G.name, via: 'item', text: lineText(L), lines: [{ name: L.name, unit: L.unit, qty: L.qty, who: [...L.who.keys()] }], orders: touched.map(o => ({ id: o.id, who: o.who, note: '' })), at: t, by: S.me.name });
  await act(() => b.commit(), `${L?.name || 'פריט'} ירד מהרשימה`, () => restore_(snap, sref.id));
}

// "הזמן": a manager takes a vendor's open lists into their own draft on "הזמנה", to change and add to them
// and send them as one list. The lists leave "להזמנה" (status 'taken'), so nobody orders them twice, and other
// managers see whose draft holds them. Sending the draft marks them 'merged'; clearing the draft gives them back.
const draftOf = vid => ({ cart: { ...(S.cart[vid] || {}) }, extra: (S.extra[vid] || []).map(x => ({ ...x })), note: S.note[vid], taken: [...(S.taken[vid] || [])] });
function setDraft(vid, d) {
  for (const [k, val] of [['cart', d.cart], ['extra', d.extra], ['note', d.note], ['taken', d.taken]]) {
    if (val === undefined || (Array.isArray(val) ? !val.length : typeof val === 'object' && !Object.keys(val).length)) delete S[k][vid]; else S[k][vid] = val;
  }
  saveDraft();
}
async function takeToDraft(G) {
  const vid = G.vid, v = vById(vid); if (!v) return toast('הספק הזה כבר לא קיים');
  const prev = draftOf(vid), d = draftOf(vid), t = Date.now(), b = writeBatch(fs);
  for (const L of G.list) {
    if (S.products.some(p => p.id === L.k && p.vendorId === vid)) d.cart[L.k] = (d.cart[L.k] || 0) + L.qty;
    else {
      const name = L.unit ? `${L.name} (${L.unit})` : L.name, same = d.extra.find(x => x.name.trim().toLowerCase() === name.trim().toLowerCase());
      if (same) same.qty += L.qty; else d.extra.push({ name, qty: L.qty });
    }
  }
  const names = [...new Set(G.orders.map(o => o.who).filter(Boolean))];
  d.note = [(prev.note || '').trim(), names.length ? `מהרשימות של ${names.join(', ')}` : '', ...G.notes.map(n => `${n.who}: ${n.note}`)].filter(Boolean).join('\n');
  d.taken = [...new Set([...d.taken, ...G.orders.map(o => o.id)])];
  for (const o of G.orders) b.update(D('orders', o.id), { status: 'taken', takenAt: t, takenBy: S.me.name, takenById: S.me.id });
  const ok = await act(() => b.commit(), `${plural(G.list.length, 'פריט אחד עבר', 'פריטים עברו')} להזמנה שלך ל${G.name}`, async () => {
    const ub = writeBatch(fs);
    for (const o of G.orders) ub.update(D('orders', o.id), { status: 'open', takenAt: deleteField(), takenBy: deleteField(), takenById: deleteField() });
    if (await act(() => ub.commit(), 'בוטל, חזר ל"להזמנה"')) { setDraft(vid, prev); render(true) }
  });
  if (!ok) return;
  setDraft(vid, d);
  S.vid = vid; S.filter = ''; location.hash = 'order';
}
// Give lists held in a draft back to "להזמנה". Only lists still held are touched.
async function giveBack(ids, ok) {
  const held = ids.filter(id => heldOrders().some(o => o.id === id)); if (!held.length) return true;
  const b = writeBatch(fs);
  for (const id of held) b.update(D('orders', id), { status: 'open', takenAt: deleteField(), takenBy: deleteField(), takenById: deleteField() });
  return act(() => b.commit(), ok);
}
function heldCard() {
  const hs = heldOrders(); if (!hs.length) return '';
  const by = new Map(); for (const o of hs) { const k = (o.takenById || o.takenBy || '') + '|' + (o.vendorName || ''); if (!by.has(k)) by.set(k, []); by.get(k).push(o) }
  return `<div class="card"><h3>בטיוטה אצל מנהל</h3><p class="small mut">רשימות שמנהל לקח להזמנה שלו ועוד לא שלח. "איפוס" בטיוטה מחזיר אותן לכאן.</p>
  ${[...by.values()].map(os => `<div class="who"><div><b>${esc(os[0].vendorName)}</b> <span class="mut small">· ${os[0].takenById === S.me.id ? 'בטיוטה שלך' : 'אצל ' + esc(os[0].takenBy || 'מנהל')} · ${ago(os[0].takenAt || Date.now())}</span><br><span class="small">${os.map(o => `${esc(o.who)}: ${itemsText(o.items)}`).join('<br>')}</span></div>${os[0].takenById === S.me.id ? `<button class="mini" data-act="pick" data-id="${esc(os[0].vendorId)}" data-go="order">לטיוטה</button>` : `<button class="mini" data-act="giveBack" data-ids="${esc(os.map(o => o.id).join(','))}">החזרה</button>`}</div>`).join('')}</div>`;
}

/* ---------- history (admin) ---------- */
function renderHistory(m) {
  const vs = [...new Set(S.sends.map(s => s.vendorName))];
  const list = S.sends.filter(s => !S.hv || s.vendorName === S.hv);
  const byDay = new Map();
  for (const s of list) { const k = new Date(s.at).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' }); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(s) }
  const VIA = { whatsapp: 'וואטסאפ', sms: 'SMS', manual: 'סומן ידנית', item: 'פריט בודד' };
  m.innerHTML = `<h2>היסטוריית הזמנות</h2><p class="mut">כל מה שנשלח לספקים, מהחדש לישן.</p>
  ${vs.length > 1 ? `<label for="hv">ספק</label><select id="hv"><option value="">כל הספקים</option>${vs.map(v => `<option${v === S.hv ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>` : ''}
  ${list.length ? [...byDay].map(([day, ss]) => `<div class="sec"><h3>${esc(day)}</h3>${ss.map(s => `<details class="card"><summary>${esc(s.vendorName)} <span class="mut small">· ${plural((s.lines || []).length, 'פריט אחד', 'פריטים')} · ${new Date(s.at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</span></summary>
    ${(s.lines || []).map(L => `<div class="line"><span class="q">${fmt(L.qty)}<span class="un"> ${esc(L.unit)}</span></span><span class="n">${esc(L.name)}<span class="w">${(L.who || []).map(esc).join(', ')}</span></span></div>`).join('')}
    <p class="small mut">${esc(VIA[s.via] || '')} · ${esc(s.by)}${(s.orders || []).some(o => o.note) ? ' · הערות: ' + s.orders.filter(o => o.note).map(o => esc(o.who) + ': ' + esc(o.note)).join(' | ') : ''}</p>
    <div class="acts"><button class="mini" data-act="again" data-id="${esc(s.id)}">הזמנה חוזרת</button></div></details>`).join('')}</div>`).join('')
    : '<div class="empty"><h2>עוד אין היסטוריה</h2><p>כל הזמנה שתישלח לספק תישמר כאן.</p></div>'}`;
}

/* ---------- shifts ---------- */
const AV = { y: 'יכול', n: 'לא יכול' };
function weekNav() { return `<div class="wk"><button class="mini" data-act="wk" data-d="-7" aria-label="שבוע קודם">→</button><b>שבוע ${weekLabel(S.week)}</b><button class="mini" data-act="wk" data-d="7" aria-label="שבוע הבא">←</button></div>` }
function planText(plan, onlyId) {
  const s = parseKey(S.week), rows = [];
  for (let d = 0; d < 7; d++) {
    const parts = SHIFTS.map(sh => { const ppl = (plan?.days?.[d]?.[sh.k] || []).filter(p => !onlyId || p.id === onlyId); return ppl.length ? (onlyId ? sh.label : `${sh.label}: ${ppl.map(p => p.name).join(', ')}`) : '' }).filter(Boolean);
    if (parts.length) rows.push(`${DAYS[d]} ${dm(addDays(s, d))} – ${parts.join(onlyId ? ' + ' : ' | ')}`);
  }
  return rows;
}
function renderShifts(m) {
  const seg = isAdmin() ? `<div class="seg" role="group" aria-label="משמרות"><button data-act="stab" data-t="build" aria-pressed="${S.stab === 'build'}">סידור</button><button data-act="stab" data-t="mine" aria-pressed="${S.stab === 'mine'}">הזמינות שלי</button></div>` : '';
  if (isAdmin() && S.stab === 'build') { m.innerHTML = seg + weekNav() + buildView(); return }
  const plan = S.plan?.published ? S.plan : null, mine = plan ? planText(plan, S.me.id) : [];
  const d0 = parseKey(S.week), dr = S.avDraft;
  m.innerHTML = `${seg}${weekNav()}
  ${plan ? `<div class="card hot"><h3 style="margin:0 0 6px">הסידור שלך</h3>${mine.length ? mine.map(r => `<div>${esc(r)}</div>`).join('') : '<p class="mut">לא שובצת השבוע.</p>'}
    <details class="sec"><summary>הסידור המלא</summary>${planText(plan).map(r => `<div class="small">${esc(r)}</div>`).join('')}</details></div>` : ''}
  <h2 style="margin-top:18px">מתי אפשר לעבוד?</h2><p class="mut">לחיצה אחת: יכול. שתיים: לא יכול. שלוש: ריק.</p>
  ${dr ? `<div>${DAYS.map((name, d) => `<div class="av"><div class="d">${name}<small>${dm(addDays(d0, d))}</small></div>${SHIFTS.map(sh => { const st = dr.days?.[d]?.[sh.k] || ''; return `<button class="sb ${st}" data-act="av" data-d="${d}" data-s="${sh.k}" aria-label="${name} ${sh.label}: ${AV[st] || 'לא סומן'}">${sh.label}${st ? ' · ' + AV[st] : ''}</button>` }).join('')}</div>`).join('')}</div>
  <div class="acts"><button class="mini" data-act="avall">יכול הכל</button><button class="mini" data-act="avclear">ניקוי</button></div>
  <label for="avn">הערות <span class="mut">(לא חובה)</span></label><textarea id="avn" placeholder="למשל: ביום שלישי רק עד 22:00">${esc(dr.note || '')}</textarea>
  <p><button class="btn wide" data-act="avsave"${S.avDirty ? '' : ' disabled'}>${S.avDirty ? 'שליחת זמינות' : S.myAvail?.updated ? 'נשלח ✓' : 'שליחת זמינות'}</button></p>
  ${S.myAvail?.updated ? `<p class="small mut">עודכן ${when(S.myAvail.updated)}</p>` : ''}` : '<p class="mut">טוען…</p>'}`;
}
function buildView() {
  const users = S.users, d0 = parseKey(S.week);
  const av = new Map(S.allAvail.map(a => [a.id, a]));
  const st = (u, d, k) => av.get(u.id)?.days?.[d]?.[k] || '';
  const plan = S.plan || { days: {} };
  const assigned = (d, k, id) => (plan.days?.[d]?.[k] || []).some(p => p.id === id);
  const answered = S.allAvail.length;
  const notes = S.allAvail.filter(a => a.note);
  const table = `<div class="tbl"><table><thead><tr><th>שם</th>${DS.map((n, d) => `<th>${n}<br><span class="mut">${dm(addDays(d0, d))}</span></th>`).join('')}</tr></thead><tbody>
    ${users.map(u => `<tr><td>${esc(u.name)}${av.has(u.id) ? '' : ' <span class="mut">·</span>'}</td>${DS.map((_, d) => `<td>${SHIFTS.map(sh => `<span class="dot ${st(u, d, sh.k)}" title="${sh.label}">${sh.label[0]}</span>`).join('')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="legend"><span><span class="dot y">פ</span> יכול</span><span><span class="dot n">פ</span> לא יכול</span><span><span class="dot">פ</span> לא ענה</span><span>${SHIFTS.map(s => s.label[0] + ' = ' + s.label).join(' · ')}</span></div>`;
  const people = (d, k) => [...users].sort((a, b) => { const r = x => ({ y: 0, '': 1, n: 2 })[st(x, d, k)]; return r(a) - r(b) });
  const pub = S.plan?.published;
  return `<h2>זמינות הצוות</h2><p class="mut">${answered} מתוך ${users.length} שלחו זמינות לשבוע הזה.</p>${table}
  ${notes.length ? `<div class="sec"><h3>הערות</h3>${notes.map(a => `<div class="list-note"><b>${esc(a.name)}:</b> ${esc(a.note)}</div>`).join('')}</div>` : ''}
  <h2 style="margin-top:28px">בניית סידור</h2><p class="mut">לוחצים על שם כדי לשבץ. מילוי בהיר = משובץ. מסגרת ירוקה = יכול, אדומה = לא יכול.</p>
  ${DAYS.map((name, d) => `<div class="card"><h3 style="margin:0">${name} ${dm(addDays(d0, d))}</h3>${SHIFTS.map(sh => `<div class="shift"><b>${sh.label}</b><div class="chips">${people(d, sh.k).map(u => `<button class="pc ${st(u, d, sh.k)}${assigned(d, sh.k, u.id) ? ' on' : ''}" data-act="assign" data-d="${d}" data-s="${sh.k}" data-id="${esc(u.id)}">${esc(u.name)}</button>`).join('')}</div></div>`).join('')}</div>`).join('')}
  <div class="card hot"><h3 style="margin:0 0 6px">שליחה לצוות</h3><p class="small mut">${pub ? `פורסם ${when(S.plan.publishedAt)}. שינויים נשמרים ומתעדכנים לכולם.` : 'הצוות יראה את הסידור באפליקציה אחרי פרסום.'}</p>
  <div class="acts"><button class="btn" data-act="publish">${pub ? 'עדכון ופרסום' : 'פרסום לצוות'}</button><button class="btn wa" data-act="sendgroup">שליחה לקבוצה בוואטסאפ</button></div>
  <details class="sec"><summary>שליחה אישית לכל אחד</summary>${users.map(u => { const rows = planText(plan, u.id), ph = phoneId(u.phone); return `<div class="who"><div><b>${esc(u.name)}</b><br><span class="small mut">${rows.length ? rows.map(esc).join('<br>') : 'לא משובץ'}</span></div>${ph && rows.length ? `<a class="mini" target="_blank" rel="noopener" href="https://wa.me/${ph}?text=${encodeURIComponent(`היי ${u.name}, המשמרות שלך לשבוע ${weekLabel(S.week)}:\n${rows.join('\n')}`)}">וואטסאפ</a>` : ''}</div>` }).join('')}</details></div>`;
}

/* ---------- manage (admin) ---------- */
const prodSum = (v, ps) => `· ${ps.length} מוצרים${v.phone ? '' : ' · אין טלפון'}`;
const prodRows = ps => ps.map((p, pi) => `<div class="prow"><input aria-label="שם מוצר" data-col="products" data-id="${esc(p.id)}" data-f="name" value="${esc(p.name)}"><input aria-label="יחידה" list="units" data-col="products" data-id="${esc(p.id)}" data-f="unit" value="${esc(p.unit || '')}"><div class="ctl"><button class="mini" data-act="pmove" data-id="${esc(p.id)}" data-d="-1" aria-label="למעלה"${pi ? '' : ' disabled'}>↑</button><button class="mini" data-act="pmove" data-id="${esc(p.id)}" data-d="1" aria-label="למטה"${pi < ps.length - 1 ? '' : ' disabled'}>↓</button><button class="mini danger" data-act="pdel" data-id="${esc(p.id)}" aria-label="מחיקת ${esc(p.name)}">×</button></div></div>`).join('') || '<p class="mut small">אין עדיין מוצרים.</p>';
// Refresh just the product lists while someone types in the "new product" box, so each added product shows up at once
function paintProducts() {
  for (const el of document.querySelectorAll('[data-plist]')) {
    if (el.contains(document.activeElement)) continue;
    const v = vById(el.dataset.plist); if (!v) continue;
    const ps = prodsOf(v.id); el.innerHTML = prodRows(ps);
    const sum = document.querySelector(`[data-psum="${CSS.escape(v.id)}"]`); if (sum) sum.textContent = prodSum(v, ps);
  }
}
function renderManage(m) {
  const tab = S.mtab;
  const seg = `<div class="seg" role="group" aria-label="ניהול"><button data-act="mtab" data-t="vendors" aria-pressed="${tab === 'vendors'}">ספקים ומוצרים</button><button data-act="mtab" data-t="team" aria-pressed="${tab === 'team'}">צוות</button></div>`;
  if (tab === 'team') {
    m.innerHTML = `${seg}<h2 style="margin-top:14px">צוות</h2><p class="mut">כל אחד נכנס עם קוד אישי של 4–6 ספרות. מנהלים רואים הכל, שולחים הזמנות ובונים סידור.</p>
    <form id="uF" class="card"><h3 style="margin:0">הוספת איש צוות</h3><div class="two"><div><label for="un">שם</label><input id="un" required></div><div><label for="up">טלפון <span class="mut">(לוואטסאפ)</span></label><input id="up" type="tel" inputmode="tel" placeholder="050-0000000"></div></div>
    <label for="uk">קוד כניסה <span class="mut">(ריק = קוד אקראי)</span></label><input id="uk" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off" placeholder="4–6 ספרות" style="direction:ltr;text-align:right">
    <label for="ur">תפקיד</label><select id="ur"><option value="crew">צוות: שולח רשימות וזמינות</option><option value="admin">מנהל: גם מזמין, בונה סידור ועורך</option></select>
    <p><button class="btn wide">הוספה</button></p></form>
    <div class="sec">${S.users.map((u, i) => `<div class="who"><div><b>${esc(u.name)}</b> <span class="tag${u.role === 'admin' ? ' adm' : ''}">${u.role === 'admin' ? 'מנהל' : 'צוות'}</span>${u.mustChange ? ' <span class="tag">קוד זמני</span>' : ''}${u.key === S.me.pin ? ' <span class="mut small">(את/ה)</span>' : ''}
      <div class="two" style="margin-top:6px"><div><span class="fl">קוד כניסה</span>${u.key === S.me.pin ? `<b class="code" style="display:block;font-size:18px;padding:9px;margin:0">${esc(u.key)}</b>` : `<input class="small" style="min-height:40px;direction:ltr;text-align:right" inputmode="numeric" maxlength="6" aria-label="קוד כניסה של ${esc(u.name)}" data-upin="${esc(u.key)}" value="${esc(u.mustChange ? u.key : '')}" placeholder="${u.pending ? 'חסר קוד – הוסיפו' : 'קוד אישי מוסתר · הקלידו לאיפוס'}">`}</div>
      <div><span class="fl">טלפון לוואטסאפ</span><input class="small" style="min-height:40px;direction:ltr;text-align:right" type="tel" aria-label="טלפון של ${esc(u.name)}" data-uphone="${esc(u.key)}" value="${esc(u.phone ? phoneShow(u.phone) : '')}" placeholder="טלפון (לוואטסאפ)"></div></div></div>
      ${inviteLink(u)}
      ${u.key === S.me.pin ? '' : `<button class="mini" data-act="role" data-key="${esc(u.key)}">${u.role === 'admin' ? 'להפוך לצוות' : 'להפוך למנהל'}</button><button class="mini danger" data-act="udel" data-key="${esc(u.key)}">הסרה</button>`}</div>`).join('')}</div>`;
    return;
  }
  m.innerHTML = `${seg}<form class="addx" id="vF" style="margin-top:14px"><input id="vn" placeholder="ספק חדש, למשל השוק" aria-label="שם ספק חדש"><button class="btn">הוספה</button></form>
  ${S.vendors.length ? '' : '<p class="mut">הוסיפו ספק ראשון, ואז את המוצרים שלו.</p>'}
  ${S.vendors.map((v, vi) => {
    const ps = prodsOf(v.id); return `<details class="card" data-open="${esc(v.id)}"${S.open[v.id] ? ' open' : ''}><summary>${esc(v.name)} <span class="mut small" data-psum="${esc(v.id)}">${prodSum(v, ps)}</span></summary>
    <label for="vn_${vi}">שם</label><input id="vn_${vi}" data-col="vendors" data-id="${esc(v.id)}" data-f="name" value="${esc(v.name)}">
    <div class="two"><div><label for="vp_${vi}">טלפון להזמנות</label><input id="vp_${vi}" type="tel" inputmode="tel" style="direction:ltr;text-align:right" placeholder="050-0000000" data-col="vendors" data-id="${esc(v.id)}" data-f="phone" value="${esc(v.phone || '')}"></div>
    <div><label for="vv_${vi}">שליחה דרך</label><select id="vv_${vi}" data-col="vendors" data-id="${esc(v.id)}" data-f="via"><option value="whatsapp"${v.via !== 'sms' ? ' selected' : ''}>וואטסאפ</option><option value="sms"${v.via === 'sms' ? ' selected' : ''}>SMS</option></select></div></div>
    <label for="vh_${vi}">פתיחת ההודעה</label><input id="vh_${vi}" data-col="vendors" data-id="${esc(v.id)}" data-f="msgHead" value="${esc(v.msgHead ?? CONFIG.messageHead ?? '')}">
    <label for="vf_${vi}">סיום ההודעה <span class="mut">(לא חובה)</span></label><input id="vf_${vi}" data-col="vendors" data-id="${esc(v.id)}" data-f="msgFoot" placeholder="למשל: תודה! אפשר עד 10:00?" value="${esc(v.msgFoot || '')}">
    <label>מוצרים</label>
    <div data-plist="${esc(v.id)}">${prodRows(ps)}</div>
    <form class="prow" data-form="padd" data-vid="${esc(v.id)}"><input name="n" placeholder="מוצר חדש" aria-label="שם מוצר חדש"><input name="u" list="units" placeholder="יחידה" aria-label="יחידה"><button class="btn" style="min-height:44px;padding:0 14px" aria-label="הוספת מוצר">+</button></form>
    <details class="sec"><summary>הדבקת הרבה מוצרים בבת אחת</summary><p class="mut small">מוצר בכל שורה. יחידה אחרי פסיק: <i>עגבניות, ק"ג</i></p><textarea data-bulk="${esc(v.id)}" aria-label="מוצרים להוספה"></textarea><p><button class="btn ghost" data-act="bulk" data-vid="${esc(v.id)}">הוספת הכל</button></p></details>
    <div class="acts"><button class="mini" data-act="vmove" data-id="${esc(v.id)}" data-d="-1"${vi ? '' : ' disabled'}>להזיז למעלה</button><button class="mini" data-act="vmove" data-id="${esc(v.id)}" data-d="1"${vi < S.vendors.length - 1 ? '' : ' disabled'}>להזיז למטה</button><button class="mini danger" data-act="vdel" data-id="${esc(v.id)}">מחיקת ספק</button></div>
  </details>`}).join('')}
  <datalist id="units">${UNITS.map(u => `<option value="${esc(u)}">`).join('')}</datalist>`;
}
function inviteLink(u) {
  const ph = phoneId(u.phone); if (!ph || u.pending) return '';
  const txt = `היי ${u.name}! זה הקישור ל${CONFIG.title || 'הזמנות'} – הזמנות ומשמרות:\n${URL_APP}\n${u.mustChange ? `קוד כניסה זמני: ${u.key}\nבכניסה הראשונה תתבקש/י לבחור קוד אישי.` : 'נכנסים עם הקוד האישי שלך.'}`;
  return `<a class="mini" href="https://wa.me/${ph}?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener">שליחת קישור</a>`;
}
async function move(col, list, id, d) {
  const i = list.findIndex(x => x.id === id), j = i + d; if (i < 0 || j < 0 || j >= list.length) return;
  const a = list[i], b = list[j]; let sa = b.sort ?? j, sb = a.sort ?? i; if (sa === sb) { sa = j; sb = i }
  const bt = writeBatch(fs); bt.update(D(col, a.id), { sort: sa }); bt.update(D(col, b.id), { sort: sb });
  await act(() => bt.commit());
}
async function rekeyUser(u, newPin) {
  const id = String(newPin || '').replace(/\D/g, '');
  if (!pinOk(id)) { render(true); return toast('הקוד צריך להיות 4–6 ספרות') }
  if (id === u.key) return;
  try { if ((await getDoc(D('users', id))).exists()) { render(true); return toast('הקוד הזה תפוס, בחרו אחר') } } catch { }
  const { key, pending, mustChange, ...data } = u, b = writeBatch(fs);
  b.set(D('users', id), { ...data, hidden: false, mustChange: true });
  b.delete(D('users', key));
  await act(() => b.commit(), `הקוד של ${u.name} נשמר`);
}

/* ---------- events ---------- */
const main = $('#main');
main.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, c = S.cart[S.vid] || {};
  if (a === 'pick') { S.vid = b.dataset.id; S.filter = ''; if (b.dataset.go && location.hash !== '#order') { location.hash = 'order'; return } render(true); scrollTo(0, 0) }
  else if (a === 'vback') { S.vid = null; render(true); scrollTo(0, 0) }
  else if (a === 'tick') setQty(b.dataset.pid, c[b.dataset.pid] ? 0 : 1);
  else if (a === 'inc') setQty(b.dataset.pid, (c[b.dataset.pid] || 0) + 1);
  else if (a === 'dec') setQty(b.dataset.pid, Math.max(0, (c[b.dataset.pid] || 0) - 1));
  else if (a === 'xinc' || a === 'xdec') { const x = S.extra[S.vid], i = +b.dataset.i; x[i].qty += a === 'xinc' ? 1 : -1; if (x[i].qty <= 0) x.splice(i, 1); saveDraft(); paintExtras(); paintFoot() }
  else if (a === 'delOrder') { if (!arm(b)) return; await act(() => deleteDoc(D('orders', b.dataset.id)), 'הרשימה נמחקה') }
  else if (a === 'logout') logout();
  else if (a === 'kp') { const i = $('#lc'), k = b.dataset.k; if (k === 'del') i.value = i.value.slice(0, -1); else if (i.value.length < 6) i.value += k; $('#lerr').textContent = '' }
  else if (a === 'setup') { S.setup = true; render(true) }
  else if (a === 'nosetup') { S.setup = false; render(true) }
  else if (a === 'notify') await askNotify(b);
  else if (a === 'ntfyNew') await ntfyNew(b);
  else if (a === 'ntfyCopy') { try { await navigator.clipboard.writeText(S.ntfy); toast('שם הערוץ הועתק') } catch { toast('לא הצלחתי להעתיק. אפשר לסמן ולהעתיק ידנית.') } }
  else if (a === 'ntfyTest') { b.disabled = true; const ok = await pushNtfy('בדיקה מ' + (CONFIG.title || 'האפליקציה'), 'ככה תיראה התראה על רשימה חדשה מהצוות.'); b.disabled = false; toast(ok ? 'נשלחה התראת בדיקה' : 'השליחה ל-ntfy נכשלה. בדקו את החיבור.') }
  else if (a === 'trep') { S.trep = b.dataset.r; b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)) }
  else if (a === 'ttab') { S.ttab = b.dataset.t; ls.set('po.ttab', S.ttab); render(true) }
  else if (a === 'speriod') { S.speriod = b.dataset.p; render(true) }
  else if (a === 'cdone' || a === 'cundo') await tickCheck(b.dataset.id, a === 'cdone');
  else if (a === 'cup' || a === 'cdown') await moveCheck(b.dataset.id, a === 'cup' ? -1 : 1);
  else if (a === 'cdel') { if (!arm(b, '?')) return; await act(() => deleteDoc(D('checks', b.dataset.id)), 'הפריט נמחק') }
  else if (a === 'tdone') await doneTodo(b.dataset.id);
  else if (a === 'tundo') await act(() => untickLogged('task', b.dataset.id, undoneFields(), todoById(b.dataset.id)?.doneAt), 'חזר לרשימה');
  else if (a === 'tdel') { if (!arm(b, '?')) return; await act(() => deleteDoc(D('todos', b.dataset.id)), 'המשימה נמחקה') }
  else if (a === 'tclear') {
    if (!arm(b, 'למחוק הכל?')) return; const ids = S.todosDone.filter(t => !REPEAT[t.repeat]).map(t => t.id); if (!ids.length) return;
    await act(async () => { const bt = writeBatch(fs); ids.forEach(id => bt.delete(D('todos', id))); await bt.commit() }, plural(ids.length, 'משימה אחת נמחקה', 'משימות נמחקו'));
  }
  else if (a === 'btab') location.hash = 'board/' + b.dataset.t;
  else if (a === 'postdel') { if (!arm(b, '?')) return; await act(() => deleteDoc(D(POST_COL[b.dataset.k], b.dataset.id)), 'נמחק') }
  else if (a === 'rdone') await doneReq(b.dataset.id);
  else if (a === 'rundo') await act(() => updateDoc(D('requests', b.dataset.id), reopenFields()), 'חזר לפתוחות');
  else if (a === 'rdel') { if (!arm(b, '?')) return; await act(() => deleteDoc(D('requests', b.dataset.id)), 'הבקשה נמחקה') }
  else if (a === 'rclear') {
    if (!arm(b, 'למחוק הכל?')) return; const ids = S.reqsDone.map(r => r.id); if (!ids.length) return;
    await act(async () => { const bt = writeBatch(fs); ids.forEach(id => bt.delete(D('requests', id))); await bt.commit() }, plural(ids.length, 'בקשה אחת נמחקה', 'בקשות נמחקו'));
  }
  else if (a === 'mtab') { S.mtab = b.dataset.t; render(true) }
  else if (a === 'stab') { S.stab = b.dataset.t; render(true) }
  else if (a === 'send') {
    const G = lastGroups[+b.dataset.g], ph = phoneId(G.v?.phone), txt = messageText(G.v, G.list);
    if (!dupOk(G)) return;
    if (G.v?.via === 'sms') location.href = `sms:+${ph}?&body=${encodeURIComponent(txt)}`;
    else window.open(`https://wa.me/${ph}?text=${encodeURIComponent(txt)}`, '_blank', 'noopener');
    await markOrdered(G, G.v?.via || 'whatsapp', `נשלח ל${G.name} ונשמר בהיסטוריה`);
  }
  else if (a === 'take') { const G = lastGroups[+b.dataset.g]; if (G) { b.disabled = true; await takeToDraft(G); b.disabled = false } }
  else if (a === 'giveBack') { if (!arm(b, 'להחזיר?')) return; await giveBack(b.dataset.ids.split(','), 'חזר ל"להזמנה"') }
  else if (a === 'copy') {
    const G = lastGroups[+b.dataset.g], txt = messageText(G.v, G.list);
    try { await navigator.clipboard.writeText(txt); toast('הועתק. אפשר להדביק בהודעה לספק.') }
    catch { const box = $('#cb' + b.dataset.g); box.innerHTML = '<textarea class="copybox" readonly aria-label="רשימה להעתקה"></textarea>'; const ta = box.firstChild; ta.value = txt; ta.focus(); ta.select() }
  }
  else if (a === 'vhist') { S.hv = b.dataset.n; location.hash = '#history' }
  else if (a === 'ordered') { if (!arm(b) || !dupOk(lastGroups[+b.dataset.g])) return; await markOrdered(lastGroups[+b.dataset.g], 'manual') }
  else if (a === 'got') { if (!arm(b, 'להוריד?')) return; await gotLine(lastGroups[+b.dataset.g], b.dataset.k) }
  else if (a === 'again') {
    const s = S.sends.find(x => x.id === b.dataset.id); if (!s) return;
    const v = vById(s.vendorId); if (!v) return toast('הספק הזה כבר לא קיים');
    // Adds to whatever is already in the draft; it never replaces an unsent draft.
    const c2 = S.cart[v.id] || (S.cart[v.id] = {}), ex = S.extra[v.id] || (S.extra[v.id] = []);
    for (const L of s.lines || []) {
      const p = prodsOf(v.id).find(p => p.name === L.name), same = !p && ex.find(x => x.name.trim().toLowerCase() === String(L.name).trim().toLowerCase());
      if (p) c2[p.id] = (c2[p.id] || 0) + L.qty; else if (same) same.qty += L.qty; else ex.push({ name: L.name, qty: L.qty });
    }
    saveDraft(); S.vid = v.id; location.hash = 'order';
  }
  else if (a === 'pdel') { if (!arm(b, '?')) return; await act(() => deleteDoc(D('products', b.dataset.id))) }
  else if (a === 'pmove') { const p = S.products.find(x => x.id === b.dataset.id); if (p) await move('products', prodsOf(p.vendorId), p.id, +b.dataset.d) }
  else if (a === 'vmove') await move('vendors', S.vendors, b.dataset.id, +b.dataset.d);
  else if (a === 'vdel') { if (!arm(b)) return; const id = b.dataset.id; await act(async () => { const bt = writeBatch(fs); for (const p of prodsOf(id)) bt.delete(D('products', p.id)); bt.delete(D('vendors', id)); await bt.commit() }, 'הספק נמחק') }
  else if (a === 'bulk') {
    const vid = b.dataset.vid, ta = document.querySelector(`textarea[data-bulk="${CSS.escape(vid)}"]`);
    const rows = ta.value.split('\n').map(s => s.trim()).filter(Boolean); if (!rows.length) return;
    ta.value = ''; let t = Date.now(); const bt = writeBatch(fs);
    for (const r of rows.slice(0, 400)) { const [n, ...u] = r.split(','); bt.set(doc(collection(fs, 'products')), { vendorId: vid, name: n.trim(), unit: u.join(',').trim(), sort: t++ }) }
    await act(() => bt.commit(), `נוספו ${Math.min(rows.length, 400)} מוצרים`);
  }
  else if (a === 'role') { const u = S.users.find(x => x.key === b.dataset.key); if (u) await act(() => updateDoc(D('users', u.key), { role: u.role === 'admin' ? 'crew' : 'admin' }), `${u.name} עכשיו ${u.role === 'admin' ? 'צוות' : 'מנהל'}`) }
  else if (a === 'udel') { if (!arm(b)) return; const u = S.users.find(x => x.key === b.dataset.key); if (u) await act(() => deleteDoc(D('users', u.key)), `${u.name} הוסר/ה`) }
  else if (a === 'wk') { S.week = dkey(addDays(parseKey(S.week), +b.dataset.d)); subscribeWeek(); render(true) }
  else if (a === 'av' || a === 'avall' || a === 'avclear') {
    const dr = S.avDraft; if (!dr) return; dr.days = dr.days || {};
    if (a === 'av') { const d = b.dataset.d, k = b.dataset.s, cur = dr.days[d]?.[k] || ''; const nx = { '': 'y', y: 'n', n: '' }[cur]; dr.days[d] = { ...(dr.days[d] || {}), [k]: nx }; if (!nx) delete dr.days[d][k] }
    else if (a === 'avall') { for (let d = 0; d < 7; d++) { dr.days[d] = {}; for (const sh of SHIFTS) dr.days[d][sh.k] = 'y' } }
    else dr.days = {};
    S.avDirty = true; render(true);
  }
  else if (a === 'avsave') {
    const dr = S.avDraft; b.disabled = true;
    const ok = await act(() => setDoc(D('avail', S.week, 'people', S.me.id), { userId: S.me.id, name: S.me.name, week: S.week, days: dr.days || {}, note: (dr.note || '').trim(), updated: Date.now() }), 'הזמינות נשלחה');
    if (ok) { S.avDirty = false; render(true) } else b.disabled = false;
  }
  else if (a === 'assign') {
    const d = b.dataset.d, k = b.dataset.s, id = b.dataset.id, u = S.users.find(x => x.id === id);
    const cur = S.plan?.days?.[d]?.[k] || [], next = cur.some(p => p.id === id) ? cur.filter(p => p.id !== id) : [...cur, { id, name: u?.name || '' }];
    b.classList.toggle('on');
    await act(() => setDoc(D('plans', S.week), { week: S.week, days: { [d]: { [k]: next } }, updated: Date.now() }, { merge: true }));
  }
  else if (a === 'publish') { await act(() => setDoc(D('plans', S.week), { week: S.week, published: true, publishedAt: Date.now() }, { merge: true }), 'הסידור פורסם לצוות') }
  else if (a === 'sendgroup') {
    const rows = planText(S.plan); if (!rows.length) return toast('עוד לא שובץ אף אחד');
    window.open(`https://wa.me/?text=${encodeURIComponent(`סידור משמרות לשבוע ${weekLabel(S.week)}:\n${rows.join('\n')}`)}`, '_blank', 'noopener');
    if (!S.plan?.published) await act(() => setDoc(D('plans', S.week), { week: S.week, published: true, publishedAt: Date.now() }, { merge: true }));
  }
});
main.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'npF') return changeOwnPin(f);
  if (f.id === 'loginF') {
    const pin = $('#lc').value.replace(/\D/g, ''), err = $('#lerr');
    if (!pinOk(pin)) { err.textContent = 'הקוד הוא 4–6 ספרות.'; return }
    const btn = f.querySelector('button'); btn.disabled = true; err.textContent = '';
    try {
      const u = await getDoc(D('users', pin));
      if (!u.exists()) { err.textContent = 'קוד שגוי. בדקו עם מנהל.'; btn.disabled = false; $('#lc').value = ''; return }
      await setDoc(D('sessions', uid), { pin, at: Date.now() });
      document.activeElement?.blur(); setMe(pin, u.data());
    } catch (e2) { console.error(e2); err.textContent = errMsg(e2); btn.disabled = false }
  }
  else if (f.id === 'setupF') {
    const name = $('#sn').value.trim(), ph = phoneId($('#sp').value), pin = $('#sk').value.replace(/\D/g, '');
    if (!name) return; if (!pinOk(pin)) return toast('הקוד צריך להיות 4–6 ספרות');
    const now = Date.now(), b = writeBatch(fs);
    b.set(D('users', pin), { id: rid(), name, phone: ph, role: 'admin', hidden: false, created: now });
    b.set(D('sessions', uid), { pin, at: now });
    b.set(D('meta', 'setup'), { pin, at: now });
    try { await b.commit(); S.setup = false; document.activeElement?.blur(); const u = await getDoc(D('users', pin)); setMe(pin, u.data()); toast('ברוכים הבאים! הוסיפו את הצוות בניהול → צוות') }
    catch (e2) { console.error(e2); toast(e2.code === 'permission-denied' ? 'האפליקציה כבר הוגדרה. בקשו ממנהל להוסיף אתכם.' : errMsg(e2)) }
  }
  else if (f.id === 'tF') await addTodo();
  else if (f.id === 'rF') await addReq();
  else if (f.id === 'bF') await addPost('brief');
  else if (f.id === 'mF') await addPost('msg');
  else if (f.id === 'cF') await addCheck();
  else if (f.id === 'xF') {
    const n = $('#xn').value.trim(); if (!n) return;
    const q = parseFloat($('#xq').value.replace(',', '.')) || 1;
    (S.extra[S.vid] || (S.extra[S.vid] = [])).push({ name: n, qty: q }); saveDraft();
    $('#xn').value = ''; $('#xq').value = '1'; paintExtras(); paintFoot(); $('#xn').focus();
  }
  else if (f.id === 'vF') {
    const n = $('#vn').value.trim(); if (!n) return; $('#vn').value = ''; document.activeElement?.blur();
    const ref = doc(collection(fs, 'vendors')); S.open[ref.id] = true;
    await act(() => setDoc(ref, { name: n, phone: '', via: 'whatsapp', msgHead: CONFIG.messageHead || '', msgFoot: '', sort: Date.now() }), 'הספק נוסף');
  }
  else if (f.dataset.form === 'padd') {
    const n = f.n.value.trim(); if (!n) return; const u = f.u.value.trim(); f.n.value = ''; f.n.focus();
    await act(() => setDoc(doc(collection(fs, 'products')), { vendorId: f.dataset.vid, name: n, unit: u, sort: Date.now() }));
  }
  else if (f.id === 'uF') {
    const name = $('#un').value.trim(), ph = phoneId($('#up').value); if (!name) return;
    let pin = $('#uk').value.replace(/\D/g, '');
    if (pin && !pinOk(pin)) return toast('הקוד צריך להיות 4–6 ספרות');
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      if (pin && (await getDoc(D('users', pin))).exists()) { btn.disabled = false; return toast('הקוד הזה תפוס, בחרו אחר') }
      if (!pin) do { pin = genPin() } while ((await getDoc(D('users', pin))).exists());
    } catch { }
    await act(async () => {
      await setDoc(D('users', pin), { id: rid(), name, phone: ph, role: $('#ur').value, hidden: false, mustChange: true, created: Date.now() });
      document.activeElement?.blur(); f.reset();
    }, `${name} נוסף/ה עם הקוד ${pin}`);
    btn.disabled = false; render(true);
  }
});
main.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'flt') { S.filter = t.value; applyFilter() }
  else if (t.id === 'note' && S.vid) { S.note[S.vid] = t.value; saveDraft() }
  else if (t.id === 'avn' && S.avDraft) { S.avDraft.note = t.value; if (!S.avDirty) { S.avDirty = true; const sb = main.querySelector('[data-act=avsave]'); if (sb) { sb.disabled = false; sb.textContent = 'שליחת זמינות' } } }
});
main.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'hv') { S.hv = t.value; render(true); return }
  if (t.dataset.upin) { const u = S.users.find(x => x.key === t.dataset.upin); if (u) { t.blur(); await rekeyUser(u, t.value) } return }
  if (t.dataset.uphone) { const u = S.users.find(x => x.key === t.dataset.uphone); if (u) await act(() => updateDoc(D('users', u.key), { phone: phoneId(t.value) }), 'נשמר'); return }
  if (!t.dataset.col) return;
  const v = t.value.trim(); if (t.dataset.f === 'name' && !v) { render(true); return }
  await act(() => updateDoc(D(t.dataset.col, t.dataset.id), { [t.dataset.f]: v }), 'נשמר');
});
main.addEventListener('toggle', e => { const d = e.target; if (d.dataset?.open) S.open[d.dataset.open] = d.open }, true);
$('#sendBtn').addEventListener('click', sendList);
$('#clearBtn').addEventListener('click', async e => {
  if (!arm(e.currentTarget, 'לאפס הכל?')) return;
  const vid = S.vid, tk = S.taken[vid] || [];
  if (tk.length && !await giveBack(tk, 'ההזמנה אופסה והרשימות חזרו ל"להזמנה"')) return;
  delete S.cart[vid]; delete S.extra[vid]; delete S.note[vid]; delete S.taken[vid]; saveDraft(); render(true);
  if (!tk.length) toast('ההזמנה אופסה');
});
$('#me').addEventListener('click', e => { if (arm(e.currentTarget, 'לחצו שוב ליציאה')) logout() });

function route() { const [h, t] = location.hash.slice(1).split('/'); S.view = ['order', 'totals', 'tasks', 'board', 'shifts', 'history', 'manage'].includes(h) ? h : 'order'; if (h === 'board' && BTABS[t]) S.btab = t; render(true); scrollTo(0, 0) }
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => { if (S.view === 'board' && document.visibilityState === 'visible') paintBoard() });
route();
