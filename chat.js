/* تطبيق محادثات البنات: شاشة واتساب وشاشة ماسنجر وإنستا، رد على الزباين، وإشعارات */
(() => {
'use strict';
const CFG = window.SABER_CONFIG || {};
const sb = window.supabase.createClient(CFG.url, CFG.key);
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'هلأ' : m < 60 ? `${m} د` : m < 1440 ? `${Math.round(m / 60)} س` : new Date(t).toLocaleDateString('ar-JO', {day: 'numeric', month: 'short'}); };
const tm = t => t ? new Date(t).toLocaleTimeString('ar-JO', {hour: '2-digit', minute: '2-digit'}) : '';
const plain = t => String(t ?? '').replace(/\[صورة\] https?:\/\/\S+/g, '📷 صورة');
const msgHtml = t => esc(String(t ?? '').replace(/\[صورة\] https?:\/\/\S+/g, '\u0001$&\u0001')).replace(/\u0001\[صورة\] (https?:\/\/[^\u0001]+)\u0001/g, (_, u) => `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="صورة"></a>`);
const COLORS = ['#0f766e', '#7c3aed', '#c2410c', '#1d4ed8', '#be123c', '#15803d', '#a16207'];
const color = s => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const kindOf = c => c.channel === 'واتساب' ? 'wa' : 'meta';
const waiting = c => c.bot_handoff && c.last_dir === 'in';
// عالقة: آخر رسالة من الزبون وما حدا رد عليه (لا البوت ولا البنات) من أكتر من 3 دقائق
const BYE = /^[\s.!🌹❤️👍🙏]*(تمام|تم|اوك|ok|okay|ماشي|شكرا|شكراً|مشكور[ةه]?|يعطيك العافيه|يعطيكي العافيه|الله يعطيك العافيه|ان شاء الله|إن شاء الله|انشالله|بإذن الله|تسلم[يي]?|حبيبي|حبيبتي|👍|🌹|❤️|🙏)[\s.!🌹❤️👍🙏]*$/i;
const stuck = c => c.last_dir === 'in' && Date.now() - Date.parse(c.last_at || 0) > 3 * 60000 && !BYE.test(String(c.last_text || '').trim());

let toastT;
function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, bad ? 5000 : 2500); }
async function rpc(fn, args = {}) { const {data, error} = await sb.rpc(fn, args); if (error) throw new Error(error.message); return data; }
async function invoke(name, body) {
  const {data, error} = await sb.functions.invoke(name, {body});
  if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch { /* */ } throw new Error(m); }
  if (data?.error) throw new Error(data.error);
  return data;
}

const S = {q: '', me: null, kind: localStorage.getItem('chat_kind') || 'wa', flt: localStorage.getItem('chat_flt') ?? 'handoff', all: [], conv: null, msgs: [], msgsKey: ''};

/* ================= الدخول ================= */
async function boot() {
  const {data: {session}} = await sb.auth.getSession();
  $('#boot').hidden = true;
  if (!session) { $('#login').hidden = false; return; }
  try { S.me = await rpc('bot_me'); } catch { S.me = null; }
  if (!S.me?.perm) { $('#noperm').hidden = false; return; }
  $('#app').hidden = false;
  const h = location.hash.slice(1).split('/');
  if (h[0] === 'wa' || h[0] === 'meta') S.kind = h[0];
  paintTabs(); await loadList(); if (h[1]) openConv(h[1]);
  bellState();
  setInterval(() => { if (!document.hidden) loadList(); }, 10000);
  setInterval(() => { if (!document.hidden && S.conv) loadMsgs(false); }, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadList(); if (S.conv) loadMsgs(false); } });
}
$('#lform').addEventListener('submit', async e => {
  e.preventDefault();
  const {error} = await sb.auth.signInWithPassword({email: $('#lemail').value.trim().toLowerCase(), password: $('#lpass').value});
  if (error) { $('#lerr').textContent = 'الإيميل أو كلمة السر غلط'; $('#lerr').hidden = false; return; }
  location.reload();
});

/* ================= القائمة ================= */
function paintTabs() {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.id === S.kind));
  document.querySelectorAll('.chip').forEach(b => b.classList.toggle('on', b.dataset.id === S.flt));
}
async function loadList() {
  if (S.q) return searchList();
  try { S.all = await rpc('bot_convs', {q: '', lim: 200, pg: null, st: null}); } catch (e) { toast(e.message, true); return; }
  for (const k of ['wa', 'meta']) { const n = S.all.filter(c => kindOf(c) === k && waiting(c)).length; const b = $('#b' + k); b.textContent = n; b.hidden = !n; }
  const nStuck = S.all.filter(c => kindOf(c) === S.kind && stuck(c)).length; const bs = $('#bstuck'); bs.textContent = nStuck; bs.hidden = !nStuck;
  const list = S.all.filter(c => kindOf(c) === S.kind && (!S.flt || (S.flt === 'stuck' ? stuck(c) : c.bot_handoff)))
    .sort((a, b) => (waiting(b) - waiting(a)) || (Date.parse(b.last_at || 0) - Date.parse(a.last_at || 0)));
  $('#list').innerHTML = list.map(c => `<div class="it ${S.conv === c.id ? 'sel' : ''}" data-act="open" data-id="${c.id}">
      <div class="av" style="background:${color(c.customer || c.id)}">${esc((c.customer || 'ز').trim()[0] || 'ز')}</div>
      <div class="c"><b>${esc(c.customer || 'زبون')}</b><span>${esc(plain(c.last_text))}</span></div>
      <div class="r">${ago(c.last_at)}<br>${waiting(c) || stuck(c) ? '<span class="wait">مستني رد</span>' : c.bot_handoff ? '<span class="wait" style="background:#eef1ee;color:#3c4741">محوّلة</span>' : `<small>${esc(c.channel === 'إنستغرام' ? 'إنستا' : c.channel === 'ماسنجر' ? 'ماسنجر' : '')}</small>`}</div></div>`).join('')
    || `<div class="empty">${S.flt === 'stuck' ? '👌 ما في زباين عالقين<br><small>كل زبون بعت رسالة انرد عليه.</small>' : S.flt ? '👌 ما في زباين محوّلين هلأ<br><small>البوت شغّال على الباقي. لما يحوّل حدا رح يطلع هون ويجيكي إشعار.</small>' : 'ما في محادثات بآخر 7 أيام'}</div>`;
}


/* ================= البحث برقم أو اسم ================= */
let qT;
async function searchList() {
  const q = S.q; let list;
  try { list = await rpc('chat_search', {q}); } catch (e) { toast(e.message, true); return; }
  if (q !== S.q) return;
  $('#list').innerHTML = list.map(c => `<div class="it ${S.conv === c.id ? 'sel' : ''}" data-act="openAny" data-id="${c.id}" data-k="${kindOf(c)}">
      <div class="av" style="background:${color(c.customer || c.id)}">${esc((c.customer || 'ز').trim()[0] || 'ز')}</div>
      <div class="c"><b>${esc(c.customer || 'زبون')}</b><span>${esc(plain(c.last_text))}</span></div>
      <div class="r">${ago(c.last_at)}<br><small>${esc(c.channel === 'إنستغرام' ? 'إنستا' : c.channel || '')}</small></div></div>`).join('')
    || '<div class="empty">ما لقيت زبون بهالرقم أو الاسم<br><small>جرّبي آخر 6 أرقام من الرقم</small></div>';
}
document.addEventListener('input', e => {
  if (e.target.id !== 'q') return;
  clearTimeout(qT);
  qT = setTimeout(() => { S.q = e.target.value.trim(); document.querySelector('.chips').hidden = !!S.q; if (S.q.length === 1) return; loadList(); }, 400);
});

/* ================= المحادثة ================= */
async function openConv(id) {
  S.conv = id; S.msgsKey = ''; history.replaceState(null, '', '#' + S.kind + '/' + id);
  $('#body').classList.add('open');
  document.querySelectorAll('.it').forEach(x => x.classList.toggle('sel', x.dataset.id === id));
  $('#chatp').innerHTML = '<div class="empty"><div class="spin"></div></div>';
  await loadMsgs(true);
}
async function loadMsgs(first) {
  const id = S.conv; if (!id) return;
  let msgs, c;
  try { [msgs, [c]] = await Promise.all([rpc('bot_conv_msgs', {cid: id}), rpc('bot_convs', {q: '', lim: 1, cid: id})]); } catch (e) { if (first) toast(e.message, true); return; }
  if (S.conv !== id) return;
  c = c || {};
  const key = msgs.length + ':' + (msgs.at(-1)?.id || '') + ':' + c.bot_handoff + ':' + c.bot_paused_until;
  if (!first && key === S.msgsKey) return;
  S.msgsKey = key;
  const box = $('#msgs'), atEnd = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const draft = $('#reply')?.value || '';
  const paused = c.bot_handoff || (c.bot_paused_until && Date.parse(c.bot_paused_until) > Date.now());
  $('#chatp').innerHTML = `<div class="chead"><button class="btn sm back" data-act="back">→</button>
      <div class="av" style="width:38px;height:38px;font-size:15px;background:${color(c.customer || id)}">${esc((c.customer || 'ز').trim()[0] || 'ز')}</div>
      <div class="c"><b>${esc(c.customer || 'زبون')}</b><small>${esc(c.channel || '')}${c.page_name ? ' · ' + esc(c.page_name) : ''}${c.phone ? ' · ' + esc(c.phone) : ''}</small></div>
      ${paused ? `<button class="btn sm ok" data-act="resume">▶ رجّعي البوت</button>` : '<small class="m">🤖 البوت شغّال</small>'}</div>
    ${c.bot_handoff ? '<div class="hint">البوت حوّل هالزبون إلكم ووقف عنه. ردّي عليه، ولما تخلصي اكبسي «رجّعي البوت».</div>' : ''}
    <div class="msgs" id="msgs">${msgs.map(m => {
      const cls = m.dir === 'in' ? 'in' : m.dir === 'note' ? 'note' : m.by === 'البوت' ? 'bot' : 'hum';
      return `<div class="bub ${cls}">${msgHtml(m.text)}<small>${cls === 'bot' ? '🤖 البوت · ' : cls === 'hum' ? esc(m.by || 'موظفة') + ' · ' : ''}${tm(m.at)}</small></div>`;
    }).join('') || '<div class="empty">ما في رسائل</div>'}</div>
    <div class="bar"><textarea id="reply" rows="1" placeholder="اكتبي ردك…"></textarea><button class="send" data-act="send" title="إرسال">➤</button></div>`;
  const ta = $('#reply'); ta.value = draft;
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; });
  const nb = $('#msgs'); if (first || atEnd) nb.scrollTop = nb.scrollHeight;
  S.cur = c;
}

/* ================= الإشعارات ================= */
const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(ch => ch.charCodeAt(0))); };
let swReg = null;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('chat-sw.js', {scope: './chat'}).then(r => { swReg = r; bellState(); }).catch(() => {});
async function bellState() {
  const b = $('#bellBtn'); if (!b) return;
  if (!('PushManager' in window) || !('Notification' in window)) { b.textContent = '🔕 الإشعارات'; b.title = 'على الآيفون: نزّلي التطبيق على الشاشة الرئيسية أول'; return; }
  const sub = await swReg?.pushManager.getSubscription().catch(() => null);
  if (sub && Notification.permission === 'granted') { b.textContent = '🔔'; b.title = 'الإشعارات شغّالة'; rpc('push_save', {s: sub.toJSON(), k: ['wa', 'meta']}).catch(() => {}); }
  else b.textContent = '🔔 فعّلي الإشعارات';
}
async function enablePush() {
  if (!('PushManager' in window)) return toast('على الآيفون: من Safari اكبسي مشاركة ← «إضافة إلى الشاشة الرئيسية»، وافتحي التطبيق من هناك وفعّلي', true);
  const p = await Notification.requestPermission();
  if (p !== 'granted') return toast('لازم تسمحي بالإشعارات من إعدادات المتصفح', true);
  const reg = swReg || await navigator.serviceWorker.ready;
  const {key} = await invoke('bot-agent', {action: 'push_key'});
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: b64(key)});
  await rpc('push_save', {s: sub.toJSON(), k: ['wa', 'meta']});
  toast('✅ تمام، رح يجيكي إشعار لما البوت يحوّل زبون أو يبعت زبون محوّل');
  bellState();
}

/* ================= التثبيت ================= */
let installEv = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEv = e; $('#installBtn').hidden = false; });
window.addEventListener('appinstalled', () => { $('#installBtn').hidden = true; });

/* ================= الأزرار ================= */
const A = {
  tab: k => { S.kind = k; localStorage.setItem('chat_kind', k); S.conv = null; $('#body').classList.remove('open'); $('#chatp').innerHTML = '<div class="empty">اختاري محادثة</div>'; history.replaceState(null, '', '#' + k); paintTabs(); loadList(); },
  flt: f => { S.flt = f; localStorage.setItem('chat_flt', f); paintTabs(); loadList(); },
  open: id => openConv(id),
  openAny: (id, el) => { if (el.dataset.k !== S.kind) { S.kind = el.dataset.k; localStorage.setItem('chat_kind', S.kind); paintTabs(); } openConv(id); },
  back: () => { S.conv = null; $('#body').classList.remove('open'); history.replaceState(null, '', '#' + S.kind); loadList(); },
  send: async (_, el) => {
    const ta = $('#reply'), text = ta?.value.trim(); if (!text) return;
    const c = S.cur || {}; el.disabled = true;
    try {
      if (c.channel === 'واتساب') await invoke('bot-agent', {action: 'wa_send', conv_id: S.conv, text});
      else await invoke('meta-send', {conv_id: S.conv, text});
      ta.value = ''; await loadMsgs(true); loadList();
    } catch (e) { toast(e.message, true); }
    el.disabled = false;
  },
  resume: async () => { await rpc('bot_conv_pause', {cid: S.conv, mins: 0}); toast('البوت رجع يرد على هالزبون'); await loadMsgs(true); loadList(); },
  bell: () => enablePush(),
  install: async () => { if (!installEv) return; installEv.prompt(); await installEv.userChoice.catch(() => 0); installEv = null; $('#installBtn').hidden = true; },
  logout: async () => { const sub = await swReg?.pushManager.getSubscription().catch(() => null); if (sub) { await sb.from('push_subs').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe().catch(() => 0); } await sb.auth.signOut(); location.reload(); },
};
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const f = A[el.dataset.act]; if (!f) return;
  e.preventDefault();
  try { await f(el.dataset.id, el); } catch (er) { toast(String(er?.message || er), true); }
});
document.addEventListener('keydown', e => { if (e.target.id === 'reply' && e.key === 'Enter' && !e.shiftKey && matchMedia('(min-width:900px)').matches) { e.preventDefault(); document.querySelector('[data-act="send"]')?.click(); } });
// الإشعار انكبس والتطبيق مفتوح: افتح المحادثة
navigator.serviceWorker?.addEventListener('message', e => { const h = String(e.data?.open || '').split('#')[1]?.split('/'); if (h?.[1]) { S.kind = h[0]; paintTabs(); loadList(); openConv(h[1]); } });

boot();
})();
