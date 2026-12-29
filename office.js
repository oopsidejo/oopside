/* 🏢 مكتب وليد 3D: موظفين الذكاء الاصطناعي بمكان واحد.
   المكتب بيتبنى من جدول office_staff: كل موظف جديد بياخد مكتب لحاله، والمكان بيكبر ويصغر. */
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {CSS2DRenderer, CSS2DObject} from 'three/addons/renderers/CSS2DRenderer.js';

const CFG = window.SABER_CONFIG || {};
const sb = window.supabase.createClient(CFG.url, CFG.key);
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const n2 = x => x == null || isNaN(x) ? '—' : (Math.round(Number(x) * 100) / 100).toLocaleString('en');
const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'هلأ' : m < 60 ? `قبل ${m} د` : m < 1440 ? `قبل ${Math.round(m / 60)} س` : new Date(t).toLocaleDateString('ar-JO', {day: 'numeric', month: 'short'}); };
const pct = (a, b) => b ? Math.round(100 * a / b) : null;
let toastT;
function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, bad ? 6000 : 3000); }
async function rpc(fn, args = {}) { const {data, error} = await sb.rpc(fn, args); if (error) throw new Error(error.message); return data; }
async function invoke(body) {
  const {data, error} = await sb.functions.invoke('bot-agent', {body});
  if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch { /* */ } throw new Error(m); }
  if (data?.error) throw new Error(data.error);
  return data;
}
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const S = {me: null, ov: null, sel: null, admin: false, reports: [], rep: null, vf: '', poll: null, meet: null, meets: [], mPoll: null, rec: null};

/* ================= الدخول ================= */
async function boot() {
  const {data: {session}} = await sb.auth.getSession();
  $('#boot').hidden = true;
  if (!session) { $('#login').hidden = false; return; }
  try { S.me = await rpc('bot_me'); } catch { S.me = null; }
  S.admin = S.me?.perm === 'edit';
  if (!(S.admin || (S.me?.roles || []).includes('ads'))) { $('#noperm').hidden = false; return; }
  $('#hud').hidden = false; $('#hint').hidden = false; $('#bAdd').hidden = !S.admin; $('#bMeet').hidden = !S.admin; $('#bBoard').hidden = !S.admin; $('#bLaunch').hidden = !S.admin; $('#bToday').hidden = !S.admin; $('#bMic').hidden = !S.admin; $('#bArr').hidden = !S.admin; if (S.admin) autoToday();
  initScene();
  await refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 20000);
  setTimeout(() => $('#hint').hidden = true, 9000);
}
$('#lform').addEventListener('submit', async e => {
  e.preventDefault();
  const {error} = await sb.auth.signInWithPassword({email: $('#lemail').value.trim().toLowerCase(), password: $('#lpass').value});
  if (error) { $('#lerr').textContent = 'الإيميل أو كلمة السر غلط'; $('#lerr').hidden = false; return; }
  location.reload();
});

async function refresh() {
  try { S.ov = await rpc('office_overview'); } catch (x) { return toast(x.message, true); }
  try { S.rw = await rpc('office_rewards'); } catch { S.rw = S.rw || {by: {}, lessons: []}; }
  if (S.admin) { rpc('office_stale').catch(() => {}); try { S.costs = await rpc('office_costs'); } catch { S.costs = S.costs || {}; } try { S.learn = await rpc('office_learn'); } catch { S.learn = S.learn || {}; } }
  if (S.admin) { const {data} = await sb.from('office_meetings').select('id,status,attendees,created_at').eq('status', 'running').order('id', {ascending: false}).limit(1); S.meet = data?.[0] && Date.now() - Date.parse(data[0].created_at) < 15 * 60e3 ? data[0] : null; }
  const staff = S.ov.staff || [];
  build(staff);
  const cost = Object.values(S.ov.stats || {}).reduce((t, x) => t + Number(x?.cost || 0), 0) + Object.entries(S.costs || {}).filter(([k]) => !['sales', 'ads'].includes(k)).reduce((t, [, x]) => t + Number(x?.cost || 0), 0);
  $('#hStaff').innerHTML = `👥 <b>${staff.filter(x => x.active && !x.planned).length}</b> شغّالين · ${staff.filter(x => x.planned).length} قيد التجهيز`;
  $('#hCost').innerHTML = `💵 كلفة الشهر <b>$${n2(cost)}</b>`;
  if (S.sel && !['__new', '__meet', '__board', '__launch', '__today'].includes(S.sel) && drawerKey() !== S.dKey) await keepDrawer(paintDrawer);   // بيتحدّث بس إذا في إشي تغيّر
  if (S.sel === '__board') await keepDrawer(paintBoard);
  if (meetSign) meetSign.element.innerHTML = S.meet ? '🔴 اجتماع شغّال هلأ' : '🗣 غرفة الاجتماعات';
}

/* التحديث التلقائي ما بيمسح اللي عم تكتبه ولا بيرجّع الصفحة لفوق */
const drawerKey = () => { const id = S.sel; return JSON.stringify([id, (S.ov?.staff || []).find(x => x.id === id), S.ov?.stats?.[id], S.rw?.by?.[id], S.rw?.star, S.costs?.[id], S.meet?.id, S.learn?.[id]]); };
async function keepDrawer(paint) {
  const box = $('#drawer'); if (!box) return paint();
  if (S.busy) return;   // عم يستنى رد (محادثة أو طلب): ما بنحدّث
  const act = document.activeElement;
  if (act && box.contains(act) && /^(INPUT|TEXTAREA|SELECT)$/.test(act.tagName)) return;   // عم تكتب هلأ: ما بنحدّث
  const vals = {};
  box.querySelectorAll('input[id],textarea[id],select[id]').forEach(el => { if (el.type === 'file') return; vals[el.id] = el.type === 'checkbox' ? el.checked : el.value; });
  const sc = [...box.querySelectorAll('*')].filter(el => el.scrollTop > 0).map(el => [el, el.id, el.scrollTop]);
  const top = box.scrollTop;
  await paint();
  for (const [id, v] of Object.entries(vals)) { const el = document.getElementById(id); if (!el || !box.contains(el)) continue; if (el.type === 'checkbox') el.checked = v; else if (v !== '' && el.value !== v) el.value = v; }
  box.scrollTop = top;
  for (const [el, id, t] of sc) { const n = id ? document.getElementById(id) : (box.contains(el) ? el : null); if (n) n.scrollTop = t; }
}

/* ================= حالة كل موظف ================= */
function stateOf(p) {
  const st = S.ov?.stats?.[p.id] || {};
  if (!p.active) return {k: 'off', t: '⏸ موقف'};
  if (S.meet && p.id !== 'sales' && (!S.meet.attendees?.length || S.meet.attendees.includes(p.id) || p.id === 'manager')) return {k: 'run', t: '🗣 بالاجتماع'};
  if (p.planned) return {k: 'planned', t: '🛠 مكتبه جاهز، الشغل قيد التجهيز'};
  if (p.id === 'sales') {
    if (st.on === false) return {k: 'off', t: '⏸ البوت موقف'};
    const l = st.last; const fresh = l && Date.now() - Date.parse(l.at) < 5 * 60e3;
    return fresh ? {k: 'run', t: `${l.action === 'order' ? '🛒 ثبّتت طلب' : l.action === 'handoff' ? '🙋 حوّلت للبنات' : '💬 بترد على'} ${l.customer || ''}`} : {k: 'on', t: `☕ فاضية · ${st.today?.orders ?? 0} طلب اليوم`};
  }
  if (p.id === 'ops') {
    if (st.on === false) return {k: 'off', t: '⏸ موقف عن جروب التوصيل'};
    const l = st.last; const fresh = l && Date.now() - Date.parse(l.at) < 5 * 60e3;
    return fresh ? {k: 'run', t: '📦 ' + String(l.note || '').slice(0, 40)} : {k: 'on', t: `${st.today?.parcels ?? 0} طرد اليوم${st.cases ? ` · ${st.cases} متابعة مفتوحة` : ''}`};
  }
  if (p.id === 'ads') {
    const l = st.last;
    if (l?.status === 'running' && Date.now() - Date.parse(l.at) < 15 * 60e3) return {k: 'run', t: '🔎 ' + (l.progress || 'عم يحلل الإعلانات…')};
    return {k: 'on', t: l ? `📄 آخر تقرير ${ago(l.at)}` : '☕ جاهز لأول تقرير'};
  }
  const c = S.costs?.[p.id];
  if (c?.open) return {k: 'run', t: '⚙️ ' + (c.last || 'عم يشتغل على مهمة')};
  if (c?.review) return {k: 'on', t: `📬 ${c.review} شغل بانتظارك`};
  return {k: 'on', t: c?.done ? `☕ خلّص ${c.done} مهمة هالشهر` : '☕ جاهز'};
}

/* ================= المشهد 3D ================= */
let scene, camera, renderer, labels, controls, clock, floor, walls = [], world, desksG;
const avatars = {};          // id → {g, body, head, arm1, arm2, screen, tag, deskPos}
const pickables = [];
let camGoal = null, tourI = -1, tourT = null, meetSign = null;
const MAT = (c, o = {}) => new THREE.MeshStandardMaterial({color: c, roughness: 0.7, metalness: 0.05, ...o});
function box(w, h, d, m, x = 0, y = 0, z = 0) { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true; return me; }
function cyl(rt, rb, h, m, seg = 20) { const me = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); me.castShadow = true; me.receiveShadow = true; return me; }
function label(html, cls) { const d = document.createElement('div'); d.className = cls; d.dir = 'rtl'; d.innerHTML = html; return new CSS2DObject(d); }

function initScene() {
  const el = $('#stage');
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe7ef');
  scene.fog = new THREE.Fog('#dfe7ef', 45, 90);
  camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 200);
  camera.position.set(-16, 17, 22);
  renderer = new THREE.WebGLRenderer({antialias: true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  el.appendChild(renderer.domElement);
  labels = new CSS2DRenderer(); labels.setSize(innerWidth, innerHeight);
  Object.assign(labels.domElement.style, {position: 'absolute', top: '0', left: '0', pointerEvents: 'none', direction: 'ltr'});   // الصفحة RTL بتزيح الأسماء برّا الشاشة
  el.appendChild(labels.domElement);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.46; controls.minDistance = 6; controls.maxDistance = 60;
  controls.target.set(0, 0, 0);
  controls.addEventListener('start', () => { camGoal = null; stopTour(); });
  // الإضاءة: نهار ناعم + شمس من الشباك
  scene.add(new THREE.HemisphereLight('#ffffff', '#94a3b8', 0.9));
  const sun = new THREE.DirectionalLight('#fff7ed', 1.6);
  sun.position.set(-14, 26, 12); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, {left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 80});
  sun.shadow.bias = -0.0004; scene.add(sun);
  world = new THREE.Group(); scene.add(world);
  desksG = new THREE.Group(); scene.add(desksG);
  clock = new THREE.Clock();
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); labels.setSize(innerWidth, innerHeight); });
  // الكبس على موظف
  const ray = new THREE.Raycaster(), mv = new THREE.Vector2(); let down = null;
  // ✋ ترتيب المكاتب: بتسحب المكتب على الأرض، ومكانه بينحفظ
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3(); let drag = null;
  renderer.domElement.addEventListener('pointerdown', e => {
    down = [e.clientX, e.clientY];
    if (!S.arrange) return;
    mv.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(mv, camera);
    const hit = ray.intersectObjects(desksG.children, true)[0];
    let o = hit?.object; while (o && !o.userData.sid) o = o.parent;
    if (o && o.parent === desksG && ray.ray.intersectPlane(plane, hitP)) { drag = {g: o, off: o.position.clone().sub(hitP)}; controls.enabled = false; renderer.domElement.setPointerCapture(e.pointerId); }
  });
  renderer.domElement.addEventListener('pointermove', e => {
    if (!drag) return;
    mv.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(mv, camera);
    if (ray.ray.intersectPlane(plane, hitP)) { const np = hitP.clone().add(drag.off); drag.g.position.set(Math.round(np.x * 4) / 4, 0, Math.round(np.z * 4) / 4); }
  });
  renderer.domElement.addEventListener('pointerup', e => {
    if (drag) { const sid = drag.g.userData.sid, sv = deskSaved(); sv[sid] = [drag.g.position.x, drag.g.position.z]; try { localStorage.setItem('office_desks', JSON.stringify(sv)); } catch {}
      if (avatars[sid]) avatars[sid].deskPos = drag.g.position.clone(); drag = null; controls.enabled = true; return; }
    if (S.arrange) return;
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    mv.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(mv, camera);
    const hit = ray.intersectObjects(pickables, true)[0];
    let o = hit?.object; while (o && !o.userData.sid) o = o.parent;
    if (o) o.userData.sid === '__meet' ? openMeet() : select(o.userData.sid);
  });
  animate();
}

// أماكن المكاتب: المساحة المفتوحة بتكبر حسب عدد الموظفين
function layout(staff) {
  const open = staff.filter(p => (p.zone || 'open') === 'open');
  const cols = Math.max(3, Math.min(5, Math.ceil(Math.sqrt(open.length * 1.6))));
  const rows = Math.max(1, Math.ceil(open.length / cols));
  const dx = 4.2, dz = 4.6;
  const W = Math.max(cols * dx + 2, 14), D = rows * dz + 2;
  const pos = {};
  open.forEach((p, i) => { const c = i % cols, r = Math.floor(i / cols); pos[p.id] = new THREE.Vector3(-W / 2 + 1 + dx / 2 + c * dx, 0, -D / 2 + 1 + dz / 2 + r * dz); });
  return {pos, W, D, cols, rows};
}
let lastKey = '';
function build(staff) {
  const key = staff.map(p => `${p.id}:${p.zone}`).join('|');
  if (key !== lastKey) { lastKey = key; buildRoom(staff); }
  for (const p of staff) {
    const a = avatars[p.id]; if (!a) continue;
    const s = stateOf(p);
    a.state = s.k;
    a.tag.element.className = 'tag ' + (s.k === 'off' ? 'off' : p.planned ? 'planned' : '');
    const rw = S.rw?.by?.[p.id] || {}, star = S.rw?.star === p.id;
    a.tag.element.innerHTML = `<div class="n" style="--c:${esc(p.color || '#64748b')}"><span class="dot ${s.k === 'run' ? 'run' : s.k === 'off' ? 'off' : s.k === 'on' ? 'on' : ''}"></span>${star ? '🏆 ' : ''}${esc(p.emoji || '')} ${esc(p.name)}${rw.level > 1 ? ' ' + '⭐'.repeat(rw.level - 1) : ''}</div><span class="s">${esc(s.t)}</span>`;
    a.trophy.visible = star;
    a.screen.material.emissiveIntensity = s.k === 'off' ? 0 : p.planned ? 0.15 : s.k === 'run' ? 1.3 : 0.6;
    a.g.visible = true;
    a.person.visible = s.k !== 'off';
    a.person.traverse(m => { if (m.material) { m.material.transparent = !!p.planned; m.material.opacity = p.planned ? 0.45 : 1; } });
  }
}
function clearGroup(g) { while (g.children.length) { const c = g.children.pop(); c.traverse(o => { if (o.isCSS2DObject) o.element.remove(); o.geometry?.dispose(); }); } }
function buildRoom(staff) {
  clearGroup(world); clearGroup(desksG); pickables.length = 0; for (const k in avatars) delete avatars[k];
  const L = layout(staff);
  // المخطط: المساحة المفتوحة بالنص، فوقها (لورا) مكتب وليد وغرفة الاجتماعات، وعلى الجنب الكوفي والـ HR
  const backZ = -L.D / 2 - 7.5, totalW = Math.max(L.W, 22) + 10, totalD = L.D + 18;
  const cx = 0, cz = (backZ - 1 + L.D / 2 + 4) / 2;
  floor = box(totalW, 0.2, totalD, MAT('#e9e4dc', {roughness: 0.9}), cx, -0.1, cz); world.add(floor);
  // سجادة المساحة المفتوحة
  world.add(box(L.W, 0.02, L.D, MAT('#cfd8e3', {roughness: 1}), 0, 0.01, 0));
  // الحيطان (واطية عشان نشوف من فوق) والشبابيك
  const wallM = MAT('#f8fafc'), glassM = MAT('#bfdbfe', {transparent: true, opacity: 0.25, roughness: 0.1, metalness: 0.2});
  const zBack = cz - totalD / 2, xL = -totalW / 2, xR = totalW / 2;
  world.add(box(totalW, 2.6, 0.25, wallM, cx, 1.3, zBack));
  world.add(box(0.25, 2.6, totalD, wallM, xL, 1.3, cz));
  for (let z = zBack + 3; z < cz + totalD / 2 - 2; z += 4) world.add(box(0.05, 1.5, 2.6, glassM, xL + 0.15, 1.5, z));
  for (let x = xL + 3; x < xR - 2; x += 4.5) world.add(box(2.8, 1.5, 0.05, glassM, x, 1.5, zBack + 0.15));
  // 👑 مكتب وليد (المالك): غرفة زجاج
  const ow = new THREE.Group(); ow.position.set(-totalW / 2 + 6.5, 0, backZ + 1); world.add(ow);
  ow.add(box(9, 0.03, 7, MAT('#3f3a36', {roughness: 0.6}), 0, 0.02, 0));
  ow.add(box(9, 2.4, 0.08, glassM, 0, 1.2, 3.5)); ow.add(box(0.08, 2.4, 7, glassM, 4.5, 1.2, 0));
  ow.add(box(3.6, 0.12, 1.6, MAT('#1f2937', {metalness: 0.3, roughness: 0.4}), 0, 0.85, -1));
  ow.add(box(0.12, 0.8, 1.4, MAT('#111827'), -1.6, 0.42, -1)); ow.add(box(0.12, 0.8, 1.4, MAT('#111827'), 1.6, 0.42, -1));
  const bigScreen = box(1.6, 0.9, 0.06, MAT('#0f172a', {emissive: '#f59e0b', emissiveIntensity: 0.4}), 0, 1.45, -1.6); ow.add(bigScreen);
  const throne = chair('#b45309'); throne.position.set(0, 0, -2.3); throne.scale.setScalar(1.15); ow.add(throne);
  ow.add(sofa('#e5e7eb', 2.6, 0, 1.6)); ow.add(plant(3.6, -2.8)); ow.add(plant(-3.8, 2.6));
  const os = label('👑 مكتب وليد — المالك', 'sign gold'); os.position.set(0, 2.9, -2.4); ow.add(os);
  // 🗣 غرفة الاجتماعات
  const mt = new THREE.Group(); mt.position.set(totalW / 2 - 7, 0, backZ + 1); world.add(mt);
  mt.add(box(10, 0.03, 7, MAT('#d6d3d1'), 0, 0.02, 0));
  mt.add(box(10, 2.4, 0.08, glassM, 0, 1.2, 3.5)); mt.add(box(0.08, 2.4, 7, glassM, -5, 1.2, 0));
  const tbl = cyl(0.01, 0.01, 0.01, MAT('#fff')); tbl.visible = false; mt.add(tbl);
  mt.add(box(5.2, 0.12, 2.2, MAT('#78350f', {roughness: 0.5}), 0, 0.8, 0)); mt.add(box(0.5, 0.75, 0.5, MAT('#292524'), 0, 0.38, 0));
  for (let i = 0; i < 6; i++) { const c = chair('#475569'); const sx = -2 + (i % 3) * 2, sz = i < 3 ? -1.7 : 1.7; c.position.set(sx, 0, sz); c.rotation.y = i < 3 ? 0 : Math.PI; mt.add(c); }
  mt.add(box(3.2, 1.6, 0.08, MAT('#0f172a', {emissive: '#38bdf8', emissiveIntensity: 0.25}), 0, 1.6, -3.3));
  const ms = label(S.meet ? '🔴 اجتماع شغّال هلأ' : '🗣 غرفة الاجتماعات', 'sign'); ms.position.set(0, 2.9, -2.6); mt.add(ms); meetSign = ms;
  ms.element.style.pointerEvents = 'auto'; ms.element.style.cursor = 'pointer'; ms.element.addEventListener('click', () => openMeet());
  mt.userData.sid = '__meet'; pickables.push(mt);
  // ☕ الكوفي كورنر
  const cf = new THREE.Group(); cf.position.set(xR - 3.5, 0, L.D / 2 + 3); world.add(cf);
  cf.add(box(5, 1, 1.1, MAT('#44403c'), 0, 0.5, 0)); cf.add(box(5.1, 0.08, 1.2, MAT('#e7e5e4'), 0, 1.04, 0));
  cf.add(box(0.6, 0.6, 0.5, MAT('#111827', {metalness: 0.5}), -1.5, 1.38, 0));
  for (let i = 0; i < 3; i++) { const st = cyl(0.25, 0.25, 0.08, MAT('#b45309')); st.position.set(-1.5 + i * 1.5, 0.75, 1.1); cf.add(st); const lg = cyl(0.05, 0.05, 0.75, MAT('#1f2937')); lg.position.set(-1.5 + i * 1.5, 0.37, 1.1); cf.add(lg); }
  cf.add(plant(2.8, -0.4));
  const cs = label('☕ الكوفي', 'sign'); cs.position.set(0, 2.2, 0); cf.add(cs);
  // نباتات وزينة على الأطراف
  world.add(plant(xL + 1, cz + totalD / 2 - 1.5)); world.add(plant(xR - 1, zBack + 1.2)); world.add(plant(-L.W / 2 - 1, L.D / 2 + 0.5));
  // لوحة الشركة
  const logo = label('🏢 مكتب وليد · Oopside', 'sign'); logo.position.set(0, 3.1, zBack + 0.3); world.add(logo);
  // المكاتب الخاصة: مدير المكتب قدام مكتب وليد، والـ HR جنبه
  const fixed = {manager: new THREE.Vector3(-totalW / 2 + 6.5, 0, backZ + 6.6), hr: new THREE.Vector3(((-totalW / 2 + 11) + (totalW / 2 - 12)) / 2, 0, backZ + 1.2)};   // المدير قدام مكتب وليد، والـ HR بين مكتب وليد والاجتماعات
  for (const p of staff) {
    const z = p.zone || 'open';
    const sv = deskSaved()[p.id];
    const pos = sv ? new THREE.Vector3(sv[0], 0, sv[1]) : z === 'open' ? L.pos[p.id] : (fixed[z] || L.pos[p.id] || new THREE.Vector3(0, 0, 0));
    if (!pos) continue;
    addDesk(p, pos, z !== 'open');
  }
  // الكاميرا: بتشوف المكتب كله
  const span = Math.max(totalW, totalD);
  const k = Math.max(1, Math.sqrt(1.3 / camera.aspect));   // الموبايل (شاشة طويلة): الكاميرا بتبعد عشان يبين المكتب كله
  controls.target.set(0, 0, cz - 1); camera.position.set(-span * 0.42 * k, span * 0.5 * k, cz + span * 0.58 * k); controls.update();
}
function chair(c) {
  const g = new THREE.Group(), m = MAT(c, {roughness: 0.5});
  g.add(box(0.6, 0.1, 0.6, m, 0, 0.5, 0)); g.add(box(0.6, 0.7, 0.1, m, 0, 0.9, 0.28));
  const p = cyl(0.04, 0.04, 0.45, MAT('#334155', {metalness: 0.6})); p.position.y = 0.25; g.add(p);
  const b = cyl(0.3, 0.3, 0.04, MAT('#334155', {metalness: 0.6})); b.position.y = 0.03; g.add(b);
  return g;
}
function sofa(c, x, z, w = 2.4) { const g = new THREE.Group(), m = MAT(c, {roughness: 0.95}); g.position.set(x, 0, z); g.rotation.y = -Math.PI / 2; g.add(box(w, 0.45, 0.9, m, 0, 0.25, 0)); g.add(box(w, 0.6, 0.2, m, 0, 0.6, 0.4)); return g; }
function plant(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const pot = cyl(0.32, 0.25, 0.5, MAT('#e7e5e4')); pot.position.y = 0.25; g.add(pot);
  const lm = MAT('#16a34a', {roughness: 0.8});
  for (let i = 0; i < 5; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.32 - i * 0.03, 10, 8), lm); l.position.set(Math.sin(i * 1.7) * 0.15, 0.7 + i * 0.2, Math.cos(i * 1.7) * 0.15); l.castShadow = true; g.add(l); }
  return g;
}
function addDesk(p, pos, special) {
  const g = new THREE.Group(); g.position.copy(pos); g.userData.sid = p.id; desksG.add(g); pickables.push(g);
  const col = new THREE.Color(p.color || '#64748b');
  // الطاولة والشاشة
  g.add(box(2.4, 0.08, 1.2, MAT(special ? '#3f3f46' : '#f5f5f4', {roughness: 0.4}), 0, 0.78, 0));
  g.add(box(0.06, 0.76, 1.1, MAT('#9ca3af', {metalness: 0.5}), -1.1, 0.38, 0)); g.add(box(0.06, 0.76, 1.1, MAT('#9ca3af', {metalness: 0.5}), 1.1, 0.38, 0));
  g.add(box(1.2, 0.04, 0.4, MAT('#1f2937'), 0, 0.83, 0.25));   // كيبورد
  const screen = box(1.1, 0.65, 0.05, MAT('#0f172a', {emissive: col, emissiveIntensity: 0.6}), 0, 1.28, -0.35); g.add(screen);
  g.add(box(0.08, 0.3, 0.08, MAT('#374151'), 0, 0.95, -0.35));
  g.add(box(0.15, 0.2, 0.15, MAT(col.clone().offsetHSL(0, 0, 0.2)), 0.85, 0.92, -0.2));   // كاسة
  // لوح بلون الموظف (هويته)
  g.add(box(2.4, 0.5, 0.04, MAT(col, {roughness: 0.6}), 0, 0.5, -0.58));
  const ch = chair('#1e293b'); ch.position.set(0, 0, 0.95); ch.rotation.y = Math.PI; g.add(ch);
  // 🏆 كاس موظف الشهر على الطاولة
  const trophy = new THREE.Group(), gold = MAT('#f59e0b', {metalness: 0.85, roughness: 0.25, emissive: '#78350f', emissiveIntensity: 0.25});
  const tb = cyl(0.12, 0.14, 0.08, gold); tb.position.y = 0.86; trophy.add(tb);
  const ts = cyl(0.03, 0.03, 0.14, gold); ts.position.y = 0.97; trophy.add(ts);
  const tc = cyl(0.16, 0.07, 0.2, gold); tc.position.y = 1.14; trophy.add(tc);
  trophy.position.set(-0.85, 0, -0.15); trophy.visible = false; g.add(trophy);
  // الموظف: جسم وراس وإيدين بلونه
  const person = new THREE.Group(); person.position.set(0, 0, 0.95); g.add(person);
  const bodyM = MAT(col, {roughness: 0.6}), skin = MAT('#e8b98f', {roughness: 0.8}), hair = MAT(['#1f2937', '#3f2a1d', '#111827', '#5b3a29'][p.name.length % 4]);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.5, 6, 12), bodyM); body.position.y = 1.05; body.castShadow = true; person.add(body);
  const head = new THREE.Group(); head.position.y = 1.62; person.add(head);
  const hd = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), skin); hd.castShadow = true; head.add(hd);
  const hr = new THREE.Mesh(new THREE.SphereGeometry(0.235, 18, 14, 0, Math.PI * 2, 0, Math.PI / 2.1), hair); hr.rotation.x = 0.25; head.add(hr);
  const arm = side => { const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.42, 4, 8), bodyM); a.position.set(side * 0.3, 1.12, -0.25); a.rotation.x = -1.2; a.castShadow = true; person.add(a); return a; };
  const arm1 = arm(-1), arm2 = arm(1);
  const tag = label('', 'tag'); tag.position.set(0, 2.35, 0.95); g.add(tag);
  tag.element.addEventListener('click', () => select(p.id));
  avatars[p.id] = {g, person, body, head, arm1, arm2, screen, tag, trophy, deskPos: pos.clone(), phase: Math.random() * 6, state: 'on'};
}
function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  for (const id in avatars) {
    const a = avatars[id];
    const busy = a.state === 'run', idle = a.state === 'on' || a.state === 'planned';
    // عم يشتغل: إيدين بتطبع وراس بيتحرك، فاضي: تنفّس ولف راس خفيف
    const sp = busy ? 14 : 2.2;
    a.arm1.rotation.x = -1.2 + Math.sin(t * sp + a.phase) * (busy ? 0.18 : 0.03);
    a.arm2.rotation.x = -1.2 + Math.sin(t * sp + a.phase + 1.6) * (busy ? 0.18 : 0.03);
    a.head.rotation.y = busy ? Math.sin(t * 1.3 + a.phase) * 0.15 : Math.sin(t * 0.5 + a.phase) * 0.35;
    a.head.rotation.x = busy ? 0.12 : 0;
    a.body.position.y = 1.05 + Math.sin(t * 1.6 + a.phase) * 0.012;
    if (a.trophy?.visible) a.trophy.rotation.y = t * 0.8;
    if (busy) a.screen.material.emissiveIntensity = 1.1 + Math.sin(t * 9 + a.phase) * 0.25;
    else if (idle && a.screen.material.emissiveIntensity > 0.9) a.screen.material.emissiveIntensity = 0.6;
  }
  if (camGoal) {
    camera.position.lerp(camGoal.pos, 0.06); controls.target.lerp(camGoal.tgt, 0.08);
    if (camera.position.distanceTo(camGoal.pos) < 0.05) camGoal = null;
  }
  controls.update(); renderer.render(scene, camera); labels.render(scene, camera);
}
function flyTo(id) {
  const a = avatars[id]; if (!a) return;
  const w = new THREE.Vector3(); a.g.getWorldPosition(w);
  camGoal = {tgt: w.clone().add(new THREE.Vector3(0, 1, 0)), pos: w.clone().add(new THREE.Vector3(-4.5, 5, 6.5))};
}
function stopTour() { clearInterval(tourT); tourT = null; tourI = -1; $('#bTour').textContent = '🎥 جولة'; }
$('#bTour').addEventListener('click', () => {
  if (tourT) return stopTour();
  const ids = (S.ov?.staff || []).map(p => p.id);
  $('#bTour').textContent = '⏹ وقّف الجولة';
  const step = () => { tourI = (tourI + 1) % ids.length; flyTo(ids[tourI]); };
  step(); tourT = setInterval(step, 3500);
});

/* ================= بطاقة الموظف ================= */
function select(id) { S.sel = id; stopTour(); flyTo(id); $('#drawer').classList.add('open'); paintDrawer(); if (id === 'ads') loadReports().then(paintDrawer); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });
function closeDrawer() { S.sel = null; $('#drawer').classList.remove('open'); stopRec(); }
const NEED = {
  video: ['بتعمل فيديو من صورة المنتج الحقيقية، من 2 لـ 15 ثانية (موديل Wan على حسابك بعلي بابا)، مع نص الإعلان وفحص جودة. اكتب المدة بالمهمة (متل «فيديو 10 ثواني» أو «ربع دقيقة»)، وإذا بدك موسيقى اكتب «بصوت». إذا ما حكيت مدة بيطلع 5 ثواني بدون صوت.'],
  design: ['بتعمل صورة إعلان من صورة المنتج الحقيقية (المنتج بيضل نفسه) مع نص الإعلان. اعطي المهمة لسامي.'],
  manager: ['بتحكيله المهمة، وهو بيقسّمها على الموظفين وبيجمعلك النتيجة، وأي إشي بيطلع برّا بيرجعلك للموافقة.'],
  hr: ['بتحكيلها «بدنا موظف لكذا»، وهي بتجرّب كل الموديلات على نفس المهمة وبتقارن الجودة والسرعة والكلفة، وبترشحلك الأحسن.'],
  creative: ['بيقرأ تقارير مازن (خبير الإعلانات) وبيطلع أفكار وزوايا ونصوص جديدة للمنتجات.'],
  call: ['بتأكد الطلبات وبتتابع العالق على الواتساب، بعد ما يزبط رقم الواتساب الجديد والقوالب.'],
};
function paintDrawer() {
  S.dKey = drawerKey();
  const p = (S.ov?.staff || []).find(x => x.id === S.sel); if (!p) return closeDrawer();
  const st = S.ov.stats?.[p.id] || {}, s = stateOf(p);
  $('#dh').innerHTML = `<div class="av" style="background:${esc(p.color || '#64748b')}">${esc(p.emoji || '🙂')}</div>
    <div><h2>${esc(p.name)}</h2><small class="m">${esc(p.role)}</small></div><button class="btn sm x" id="dx">✕</button>`;
  $('#dx').onclick = closeDrawer;
  let perf = '';
  if (p.id === 'sales') {
    const t = st.today || {}, m = st.month || {};
    perf = `<div class="kpis"><div class="kpi"><b>${t.orders ?? 0}</b><span>طلبات اليوم</span></div><div class="kpi"><b>${t.convs ?? 0}</b><span>محادثات جديدة اليوم</span></div>
      <div class="kpi"><b>${t.replies ?? 0}</b><span>ردود اليوم</span></div><div class="kpi"><b>${t.handoffs ?? 0}</b><span>حوّلت للبنات</span></div>
      <div class="kpi"><b>${m.orders ?? 0}</b><span>طلبات الشهر</span></div><div class="kpi"><b>${pct(m.orders, m.convs) ?? '—'}%</b><span>تحويل الشهر (طلب ÷ محادثة)</span></div>
      <div class="kpi"><b>$${n2(st.cost)}</b><span>كلفتها الشهر</span></div><div class="kpi"><b>$${m.orders ? n2(st.cost / m.orders) : '—'}</b><span>كلفة الطلب عليها</span></div></div>
      ${perfBar('الأداء (تحويل المحادثات لطلبات)', pct(m.orders, m.convs), 25)}`;
  } else if (p.id === 'ops') {
    const t = st.today || {}, m = st.month || {}, rate = pct(m.delivered, (m.delivered || 0) + (m.rejected || 0));
    perf = `<div class="kpis"><div class="kpi"><b>${t.parcels ?? 0}</b><span>طرود اليوم</span></div><div class="kpi"><b>${t.bot ?? 0}</b><span>دخّلها البوت</span></div>
      <div class="kpi"><b>${t.out ?? 0}</b><span>طلعت للتوصيل اليوم</span></div><div class="kpi"><b>${st.cases ?? 0}</b><span>متابعات مفتوحة</span></div>
      <div class="kpi"><b>${m.delivered ?? 0}</b><span>انسلّم الشهر</span></div><div class="kpi"><b>${m.rejected ?? 0}</b><span>رفض الشهر</span></div></div>
      ${perfBar('نسبة التسليم هالشهر', rate, 100)}${st.last ? `<p class="m">آخر حركة: ${esc(st.last.note || '')} · ${esc(st.last.actor || '')} · ${ago(st.last.at)}</p>` : ''}`;
  } else if (p.id === 'ads') {
    perf = `<div class="kpis"><div class="kpi"><b>${st.month?.reports ?? 0}</b><span>تقارير الشهر</span></div><div class="kpi"><b>$${n2(st.cost)}</b><span>كلفته الشهر</span></div>
      <div class="kpi"><b>${st.auto ? 'شغّال' : 'مطفي'}</b><span>التقارير التلقائية</span></div></div>
      ${st.last?.headline ? `<div class="box"><h3>آخر خلاصة</h3>${esc(st.last.headline)}</div>` : ''}<div id="adsbox"></div>`;
  } else if (p.planned) {
    perf = `<div class="box"><h3>🛠 قيد التجهيز</h3>${(NEED[p.id] || ['مكتبه جاهز، والشغل رح ينضاف.']).map(x => `<p style="margin:4px 0">${esc(x)}</p>`).join('')}</div>`;
  } else {
    const c = S.costs?.[p.id] || {};
    perf = `<div class="kpis"><div class="kpi"><b>${c.done ?? 0}</b><span>مهام خلصت هالشهر</span></div><div class="kpi"><b>${c.open ?? 0}</b><span>عم يشتغل عليها</span></div><div class="kpi"><b>${c.review ?? 0}</b><span>بانتظار مراجعتك</span></div><div class="kpi"><b>$${n2(c.cost)}</b><span>كلفته هالشهر</span></div></div>${NEED[p.id] ? `<p class="m">${esc(NEED[p.id][0])}</p>` : ''}`;
  }
  const core = ['sales', 'ops', 'ads'].includes(p.id);
  $('#db').innerHTML = `<div class="row"><span class="pill ${s.k === 'off' ? 'p-off' : p.planned ? 'p-pl' : 'p-on'}">${s.k === 'off' ? '⏸ موقف' : p.planned ? '🛠 قيد التجهيز' : '● شغّال'}</span>
      <small class="m">${esc(s.t)}</small></div>
    <div class="row sec"><small class="m">الموديل: <b>${esc(p.model || 'لسا ما انختار (HR بتختاره)')}</b></small>${p.monthly_cap ? `<small class="m">· حد الصرف $${n2(p.monthly_cap)}/شهر</small>` : ''}</div>
    ${S.admin ? `<div class="row sec">${p.active ? `<button class="btn bad sm" id="tOff">⏸ إيقاف</button>` : `<button class="btn ok sm" id="tOn">▶ تشغيل</button>`}
      <label class="row" style="gap:4px"><small>حد الصرف $</small><input id="cap" type="number" min="0" step="1" value="${p.monthly_cap ?? ''}" style="width:90px"></label><button class="btn sm" id="capS">حفظ</button>
      ${!core ? `<button class="btn sm" id="rm">شيل الموظف</button>` : ''}</div>` : ''}
    ${S.admin && p.id === 'manager' ? managerBox() + '<div id="waBox"></div>' : ''}${S.admin && p.id === 'hr' ? hrBox() + '<div id="humBox"></div>' : ''}${S.admin && !p.planned ? dutyBox(p) + learnBox(p) : ''}${S.admin && p.active && ['design', 'video'].includes(p.id) ? makeBox(p) : ''}${S.admin && !p.planned && !['manager', 'hr', 'sales', 'ops'].includes(p.id) ? `<div class="sec box"><label class="row" style="gap:8px"><input type="checkbox" id="autoT" ${p.auto ? 'checked' : ''}> <b>🤖 ${esc(p.name)} بيشتغل لحاله</b></label><small class="m">نتايجه بتخلص لحالها بدون ما تراجعها. اللي بيطلع برّا (إعلان، رسالة، فلوس، مخزون) بيضل يستنى موافقتك دايماً. شغّلها لما تشوف إنه تعلّم منيح.</small></div>` : ''}${S.admin && p.skill === 'warehouse' ? '<div id="whBox"></div>' : ''}${S.admin && !['sales', 'ops', 'ads', 'manager', 'hr', 'design', 'video', 'call'].includes(p.id) && !p.planned ? runBox(p) : ''}
    ${S.admin && p.id === 'ads' ? `<div class="sec"><h3>✋ بستنى موافقتك</h3><div id="apprBox"><p class="m">…</p></div></div>` : ''}
    ${S.admin && p.active ? `<div class="sec"><h3>💬 احكي مع ${esc(p.name)}</h3><div class="box" id="chatBox" style="height:${(()=>{try{return Number(localStorage.getItem('office_chat_h'))||480}catch{return 480}})()}px;min-height:200px;overflow:auto;resize:vertical"><p class="m">…</p></div>
      <div class="row" style="margin-top:6px;flex-wrap:nowrap"><input id="chatIn" placeholder="اكتبله…" style="flex:1">${p.id === 'ads' ? `<label class="btn sm" title="ارفع فيديوهات أو صور للإعلان (لحد 50 ميغا للملف)">📎<input id="chatFile" type="file" multiple accept="video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp" style="display:none"></label>` : ''}<button class="btn pri sm" id="chatGo">ابعت</button></div><div id="chatUp" class="m"></div></div>` : ''}
    <div class="sec"><h3>📈 الأداء</h3>${perf || '<p class="m">ما في أرقام لسا.</p>'}</div>
    ${S.admin ? `<div class="sec"><h3>📋 مهامه</h3><div id="taskBox"><p class="m">…</p></div></div>` : ''}${rewardBox(p)}`;
  if (S.admin) {
    const tog = async on => {
      if (!on && p.id === 'sales' && !confirm('إيقاف لينا يعني البوت رح يوقف عن الرد على كل الزباين. متأكد؟')) return;
      if (!on && p.id === 'ops' && !confirm('إيقاف خالد يعني البوت ما رح يقرأ جروب التوصيل ولا يرد عليه. متأكد؟')) return;
      try { await rpc('office_staff_toggle', {sid: p.id, on_: on}); toast(on ? `▶ ${p.name} رجع يشتغل` : `⏸ ${p.name} وقف`); await refresh(); } catch (x) { toast(x.message, true); }
    };
    $('#tOff') && ($('#tOff').onclick = () => tog(false)); $('#tOn') && ($('#tOn').onclick = () => tog(true));
    $('#capS').onclick = async () => { try { await rpc('office_staff_cap', {sid: p.id, cap: $('#cap').value === '' ? null : Number($('#cap').value)}); toast('انحفظ حد الصرف'); await refresh(); } catch (x) { toast(x.message, true); } };
    $('#rm') && ($('#rm').onclick = async () => { if (!confirm(`تشيل ${p.name} من المكتب؟`)) return; try { await rpc('office_staff_remove', {sid: p.id}); closeDrawer(); toast('انشال، والمكتب صغر'); await refresh(); } catch (x) { toast(x.message, true); } });
  }
  bindReward(p);
  if (S.admin && p.id === 'manager') loadWaBox();
  if (S.admin) { loadChat(p); loadTasks(p.id); bindManagerHr(p); if (p.active && ['design', 'video'].includes(p.id)) bindMake(p); if (!['sales', 'ops', 'ads', 'manager', 'hr', 'design', 'video', 'call'].includes(p.id) && !p.planned) bindRun(p); if (p.skill === 'warehouse') loadWh(p); if (!p.planned) bindDuty(p); if (p.id === 'hr') loadHumans(); $('#autoT') && ($('#autoT').onchange = async e => { try { await rpc('office_staff_auto', {sid: p.id, on_: e.target.checked}); toast(e.target.checked ? `🤖 ${p.name} صار يشتغل لحاله` : `${p.name} رجع يستنى مراجعتك`); await refresh(); } catch (x) { toast(x.message, true); e.target.checked = !e.target.checked; } }); }
  if (p.id === 'ads') paintAds();
}
const perfBar = (t, v, good) => v == null ? '' : `<div class="box"><div class="row" style="justify-content:space-between"><b>${t}</b><b>${v}%</b></div><div class="bar"><i style="width:${Math.min(100, v / good * 100)}%;background:${v >= good * 0.8 ? '#16a34a' : v >= good * 0.5 ? '#f59e0b' : '#ef4444'}"></i></div></div>`;

/* ================= موظف جديد: المكتب بيكبر لحاله ================= */
$('#bAdd').addEventListener('click', () => {
  S.sel = '__new'; $('#drawer').classList.add('open');
  $('#dh').innerHTML = `<div class="av" style="background:#4f46e5">➕</div><div><h2>موظف جديد</h2><small class="m">بياخد مكتب لحاله والمكتب بيكبر</small></div><button class="btn sm x" id="dx">✕</button>`;
  $('#dx').onclick = closeDrawer;
  $('#db').innerHTML = `<label class="fld">الاسم<input id="nName" placeholder="مثلاً: رامي"></label>
    <label class="fld">الدور (شو شغله)<input id="nRole" placeholder="مثلاً: كاتب نصوص إعلانات بلهجة أردنية"></label>
    <div class="row"><label class="fld" style="flex:1">رمز<input id="nEmoji" value="🙂"></label><label class="fld" style="flex:1">اللون<input id="nColor" type="color" value="#0ea5e9" style="height:40px"></label></div>
    <label class="fld">الموديل (اختياري، HR بتختاره بعدين)<input id="nModel" placeholder="qwen4-max"></label>
    <button class="btn pri" id="nGo">أضيفه للمكتب</button>`;
  $('#nGo').onclick = async () => {
    const v = k => $('#n' + k).value.trim();
    if (!v('Name') || !v('Role')) return toast('حط الاسم والدور', true);
    try { const id = await rpc('office_staff_add', {p: {name: v('Name'), role: v('Role'), emoji: v('Emoji'), color: $('#nColor').value, model: v('Model'), planned: true}}); toast(`أهلاً ${v('Name')} 👋 انضاف مكتب جديد`); await refresh(); select(id); } catch (x) { toast(x.message, true); }
  };
});



/* ================= 🏆 التقييم والمكافآت ================= */
const LVL = ['', '🌱 جديد', '⭐ محترف', '⭐⭐ خبير'];
const TRUST = {1: '🔒 كل إشي بموافقتي', 2: '🤝 موثوق: بيبعت تقاريره وملخصاته لحاله', 3: '🚀 مستقل بالأشياء البسيطة'};
function rewardBox(p) {
  const r = S.rw?.by?.[p.id] || {up: 0, dn: 0, up_m: 0, dn_m: 0, level: 1, trust: p.trust || 1};
  const les = (S.rw?.lessons || []).filter(x => x.sid === p.id);
  return `<div class="sec"><h3>🏆 التقييم والمكافآت</h3>
    ${S.rw?.star === p.id ? '<div class="box" style="background:#fffbeb;border-color:#fcd34d"><b>🏆 موظف الشهر!</b> أكتر واحد خد 👍 هالشهر.</div>' : ''}
    <div class="kpis"><div class="kpi"><b>${LVL[r.level] || LVL[1]}</b><span>المستوى</span></div><div class="kpi"><b>👍 ${r.up_m} · 👎 ${r.dn_m}</b><span>هالشهر</span></div><div class="kpi"><b>👍 ${r.up} · 👎 ${r.dn}</b><span>من الأول</span></div></div>
    ${S.admin ? `<div class="box"><h3>قيّم شغله</h3><textarea id="fbNote" placeholder="ملاحظة (اختياري، بس هي اللي بتخليه يتحسّن): شو عجبك أو شو لا يعيده"></textarea>
      <div class="row" style="margin-top:6px"><button class="btn ok sm" id="fbUp">👍 ممتاز</button><button class="btn bad sm" id="fbDn">👎 مش هيك</button></div></div>
      <div class="box"><h3>مستوى الثقة</h3><select id="trust" style="width:100%">${[1, 2, 3].map(k => `<option value="${k}" ${Number(p.trust || 1) === k ? 'selected' : ''}>${TRUST[k]}</option>`).join('')}</select>
      <small class="m">كل ما زادت الثقة، بيعمل أشياء أكتر لحاله. الأشياء الحسّاسة (فلوس، إعلانات، رسائل للزباين) بتضل بموافقتك دايماً.</small></div>` : ''}
    ${les.length ? `<div class="box"><h3>🧠 دروسه (بيقرأها قبل ما يشتغل)</h3>${les.map(x => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:4px 0"><span>${x.rating > 0 ? '✅' : '⛔'} ${esc(x.note)}</span>${S.admin ? `<button class="btn sm" data-lesoff="${x.id}">✕</button>` : ''}</div>`).join('')}</div>` : ''}</div>`;
}
async function rate(sid, v, note, kind = 'general', ref = null) {
  try { await rpc('office_rate', {sid_: sid, rating_: v, note_: note || null, kind_: kind, ref_: ref}); S.rw = await rpc('office_rewards'); toast(v > 0 ? '👍 انحفظ، وصار درس عنده' : '👎 انحفظ، رح ينتبه'); build(S.ov.staff); return true; }
  catch (x) { toast(x.message, true); return false; }
}
function bindReward(p) {
  if (!S.admin) return;
  const go = async v => { if (await rate(p.id, v, $('#fbNote').value.trim())) paintDrawer(); };
  $('#fbUp') && ($('#fbUp').onclick = () => go(1)); $('#fbDn') && ($('#fbDn').onclick = () => go(-1));
  $('#trust') && ($('#trust').onchange = async e => { try { await rpc('office_trust', {sid_: p.id, lvl: Number(e.target.value)}); toast('انحفظ مستوى الثقة'); await refresh(); paintDrawer(); } catch (x) { toast(x.message, true); } });
}
document.addEventListener('click', async e => {
  const l = e.target.closest('[data-lesoff]');
  if (l) { try { await rpc('office_lesson_off', {fid: Number(l.dataset.lesoff)}); S.rw = await rpc('office_rewards'); paintDrawer(); } catch (x) { toast(x.message, true); } return; }
  const r = e.target.closest('[data-rate]');
  if (r) {   // 👍/👎 على شغل محدد (إعلان بتقرير، أو كلام بالاجتماع)
    const [sid, v, kind, ref, ctx] = r.dataset.rate.split('|');
    const note = prompt(Number(v) > 0 ? 'شو عجبك؟ (اختياري)' : 'شو الغلط؟ شو لازم يعمل بدل هيك؟ (اختياري)', '');
    if (note === null) return;
    await rate(sid, Number(v), (ctx ? ctx + ': ' : '') + note.trim(), kind, Number(ref) || null);
  }
});
const rateBtns = (sid, kind, ref, ctx = '') => S.admin ? `<span class="row" style="gap:4px"><button class="btn sm" data-rate="${esc(sid)}|1|${kind}|${ref}|${esc(ctx)}" title="ممتاز">👍</button><button class="btn sm" data-rate="${esc(sid)}|-1|${kind}|${ref}|${esc(ctx)}" title="مش هيك">👎</button></span>` : '';


/* ================= 💬 المحادثة، 📋 المهام، 👥 التوظيف ================= */
const TS = {todo: ['بالدور', 'p-pl'], doing: ['عم يشتغل', 'p-pl'], review: ['بانتظار مراجعتك', 'p-on'], approval: ['✋ بدها موافقتك', 'p-pl'], done: ['خلصت', 'p-on'], rejected: ['مرفوضة', 'p-off'], error: ['ما زبطت', 'p-off']};
async function loadChat(p) {
  const {data} = await sb.from('office_chat').select('who,text,created_at').eq('sid', p.id).order('id', {ascending: false}).limit(30);
  const box = $('#chatBox'); if (!box) return;
  try { new ResizeObserver(() => { if (box.offsetHeight > 150) localStorage.setItem('office_chat_h', box.offsetHeight); }).observe(box); } catch { /* */ }
  const list = (data || []).reverse();
  box.innerHTML = list.map(m => chatBub(m.who, m.text, p)).join('') || `<p class="m">احكي مع ${esc(p.name)} عن شغله، اسأله، أو اعطيه ملاحظة.</p>`;
  box.scrollTop = 1e6;
  const go = async () => {
    const t = $('#chatIn').value.trim(); if (!t) return;
    $('#chatIn').value = ''; box.insertAdjacentHTML('beforeend', chatBub('owner', t, p) + `<p class="m" id="typing">${esc(p.name)} ${p.id === 'ads' ? 'عم يسحب أرقام ميتا ويقرأها… (نص دقيقة تقريباً)' : 'عم يكتب…'}</p>`); box.scrollTop = 1e6;
    S.busy = true;
    try { const r = await invoke({action: 'office_chat', sid: p.id, text: t}); $('#typing')?.remove(); const b2 = $('#chatBox') || box; b2.insertAdjacentHTML('beforeend', chatBub('staff', r.reply, p)); b2.scrollTop = 1e6; if (r.tid) setTimeout(() => loadTasks(p.id), 1500); }
    catch (x) { $('#typing')?.remove(); toast(x.message, true); }
    finally { S.busy = false; }
  };
  $('#chatGo').onclick = go; $('#chatIn').onkeydown = e => { if (e.key === 'Enter') go(); };
  // 📎 مازن: الملفات بترتفع، وروابطها بتنزاد عالرسالة (هو بيرفعها على حساب الإعلانات)
  const cf = $('#chatFile');
  if (cf) cf.onchange = async e => {
    const fs = [...(e.target.files || [])]; e.target.value = ''; if (!fs.length) return;
    const st = $('#chatUp'); let n = 0;
    for (const f of fs) {
      const vid = /^video\//.test(f.type);
      if (f.size > 50 * 1024 * 1024) { toast(`«${f.name}» أكبر من 50 ميغا`, true); continue; }
      st.textContent = `⏳ عم يرفع ${++n}/${fs.length}: ${f.name}…`;
      try {
        const url = await upBlob(f, (f.name.split('.').pop() || (vid ? 'mp4' : 'jpg')).toLowerCase(), f.type);
        const cnt = ($('#chatIn').value.match(/📎/g) || []).length + 1;
        $('#chatIn').value = ($('#chatIn').value ? $('#chatIn').value + ' ' : '') + `📎 ${vid ? 'فيديو' : 'صورة'} ${cnt}: ${url}`;
      } catch (x) { toast(x.message, true); }
    }
    st.textContent = '✅ انرفعوا. اكتب شو بدك (المنتج، النص، الميزانية، الصفحة) وابعت.';
  };
}
// 📋 كشف مازن: جدول مرتب، وبينحفظ صورة
const TBL = [];
function tblHtml(t) {
  const i = TBL.push(t) - 1;
  const cell = (v, j) => { const n = typeof v === 'number'; const neg = n && v < 0 && /ربح/.test(t.cols[j] || ''); return `<td style="${n ? 'text-align:center;' : ''}${neg ? 'color:#b91c1c;font-weight:600' : ''}">${esc(String(v))}</td>`; };
  return `<div class="ktbl"><div class="row" style="justify-content:space-between;margin:6px 0"><b>${esc(t.title)}</b><button class="btn sm" data-tblimg="${i}">📷 صورة</button></div>
    <div style="overflow:auto"><table><thead><tr>${t.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r, k) => `<tr class="${r[0] === 'المجموع' ? 'tot' : ''}">${r.map(cell).join('')}</tr>`).join('')}</tbody></table></div>${t.note ? `<small class="m">${esc(t.note)}</small>` : ''}</div>`;
}
function tblPng(t) {
  const f = '14px Tahoma, Arial', pad = 10, rh = 30, cv = document.createElement('canvas'), g = cv.getContext('2d');
  g.font = f;
  const all = [t.cols, ...t.rows].map(r => r.map(v => String(v)));
  const w = t.cols.map((_, j) => Math.min(260, Math.max(...all.map(r => g.measureText(r[j] ?? '').width)) + pad * 2));
  const W = w.reduce((a, b) => a + b, 0) + 20, H = rh * (all.length + 1) + 30;
  cv.width = W * 2; cv.height = H * 2; g.scale(2, 2);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.direction = 'rtl'; g.textBaseline = 'middle';
  g.font = 'bold 16px Tahoma, Arial'; g.fillStyle = '#0f172a'; g.textAlign = 'right'; g.fillText(t.title, W - 10, 20);
  all.forEach((r, i) => {
    const y = 36 + i * rh; let x = W - 10;
    g.fillStyle = i === 0 ? '#14532d' : r[0] === 'المجموع' ? '#e2e8f0' : i % 2 ? '#fff' : '#f1f5f9'; g.fillRect(10, y, W - 20, rh);
    r.forEach((v, j) => {
      const neg = i > 0 && /ربح/.test(t.cols[j] || '') && Number(v) < 0;
      g.font = i === 0 || r[0] === 'المجموع' ? 'bold ' + f : f; g.fillStyle = i === 0 ? '#fff' : neg ? '#b91c1c' : '#0f172a';
      let s2 = v; while (g.measureText(s2).width > w[j] - pad * 2 && s2.length > 3) s2 = s2.slice(0, -2) + '…';
      g.textAlign = 'center'; g.fillText(s2, x - w[j] / 2, y + rh / 2); x -= w[j];
    });
  });
  const a2 = document.createElement('a'); a2.download = (t.title || 'كشف').replace(/[\\/:*?"<>|]/g, '-') + '.png'; a2.href = cv.toDataURL('image/png'); a2.click();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-tblimg]'); if (b) tblPng(TBL[Number(b.dataset.tblimg)]); });
const staffTxt = text => {
  const [t, j] = String(text ?? '').split('\n<<T>>');
  let tb = ''; try { if (j) tb = tblHtml(JSON.parse(j)); } catch { /* نص بس */ }
  return `<span style="white-space:pre-wrap">${esc(t)}</span>${tb}`;
};
const chatBub = (who, text, p) => who === 'owner'
  ? `<div class="bub owner"><div class="av2" style="background:#b45309">👑</div><div class="tx"><b>وليد</b>${esc(text)}</div></div>`
  : `<div class="bub${String(text).includes('<<T>>') ? ' wide' : ''}"><div class="av2" style="background:${esc(p.color || '#64748b')}">${esc(p.emoji || '')}</div><div class="tx"><b>${esc(p.name)}</b>${staffTxt(text)}</div></div>`;
async function loadTasks(sid) {
  const {data: all0} = await sb.from('office_tasks').select('*').eq('sid', sid).order('id', {ascending: false}).limit(15);
  const box = $('#taskBox'); if (!box) return;
  if (sid === 'ads') await loadAppr();
  const data = sid === 'ads' ? (all0 || []).filter(t => !(t.status === 'approval' && t.action?.type === 'ads')) : all0;   // موافقات الإعلانات بالجدول فوق
  const html = (data || []).map(taskCard).join('') || '<p class="m">ما في مهام لسا. اعطي مهمة لسامي وهو بيوزّعها.</p>';
  if (box.dataset.h !== html) { const st = box.scrollTop; box.innerHTML = html; box.dataset.h = html; box.scrollTop = st; }   // ما بنرسم إذا ما تغيّر إشي (الفيديو اللي عم يشتغل ما بيوقف)
  pollVideos(data || []);
  clearTimeout(S.tT);
  if ((data || []).some(t => ['doing', 'todo'].includes(t.status))) S.tT = setTimeout(() => { if (S.sel === sid) loadTasks(sid); }, 8000);   // عم يشتغل: بنتابع لحد ما يخلص
}
function hrView(t) {
  let j = null; try { j = JSON.parse(t.result); } catch { return ''; }
  if (!j?.hr) return '';
  const sc = Object.fromEntries((j.scores || []).map(x => [x.model, x]));
  return `<div class="box"><b>👥 نتيجة المقابلات:</b> ${esc(j.role || '')}
    ${(j.answers || []).map(a => `<details style="margin-top:6px"><summary><b>${esc(a.model)}</b> ${a.model === j.pick ? '🏆' : ''} — ${sc[a.model] ? `<b>${n2(sc[a.model].score)}/10</b>` : ''} · $${n2(a.cost)} · ${Math.round((a.ms || 0) / 1000)} ث ${a.err ? '· ❌ ما جاوب' : ''}</summary>
      ${sc[a.model]?.why ? `<p class="m">${esc(sc[a.model].why)}</p>` : ''}<div style="white-space:pre-wrap;font-size:13.5px">${esc(a.text || a.err || '')}</div></details>`).join('')}
    <p><b>ترشيح ريم: ${esc(j.pick)}</b> — ${esc(j.reason || '')}</p>
    ${t.action?.hired ? `<p>✅ انوظّف: <button class="btn sm" data-gostaff="${esc(t.action.hired)}">افتح مكتبه</button></p>`
      : S.admin && t.action?.type !== 'hire' && t.status !== 'approval' && t.status !== 'rejected' ? `<button class="btn sm pri" data-hirenew="${t.id}">➕ وظّفه بمكتب جديد على ${esc(j.pick)}</button>` : ''}</div>`;
}
// بطاقة المهمة: مين، شو، شو المطلوب منك، الخلاصة، والتفاصيل لما تفتحها
/* ✋ موافقات مازن: جدول، كل سطر إله ✅/✕ لحاله */
async function loadAppr() {
  const box = $('#apprBox'); if (!box) return;
  const {data} = await sb.from('office_tasks').select('id,title,result,action,created_at').eq('sid', 'ads').eq('status', 'approval').order('id', {ascending: false}).limit(40);
  const L = (data || []).filter(t => t.action?.type === 'ads');
  if (!L.length) { box.innerHTML = '<p class="m">ما في إشي بستنى موافقتك ✅</p>'; return; }
  const OP = {pause: '⏸ وقّف', activate: '▶ شغّل', budget: '💰 ميزانية', new_ad: '🆕 إعلان جديد'}, LV = {ad: 'إعلان', adset: 'مجموعة', campaign: 'حملة'};
  const ago = d => { const m = Math.round((Date.now() - Date.parse(d)) / 60000); return m < 60 ? m + ' د' : Math.round(m / 60) + ' س'; };
  const why = t => t.action.why || String(t.result || '').split('\n').find(l => l.startsWith('ليش:'))?.replace('ليش:', '').trim() || '—';
  const n = v => v == null ? '—' : v;
  box.innerHTML = `<div class="ktbl"><div style="overflow:auto"><table><thead><tr><th>#</th><th>شو</th><th>على</th><th>صرف $</th><th>رسائل</th><th>طلبات</th><th>ربح د</th><th>ليش</th><th>من</th><th></th></tr></thead><tbody>${L.map(t => { const a = t.action, sn = a.snap || {};
    return `<tr><td>${t.id}</td><td><b>${esc(OP[a.op] || a.op)}</b>${a.op === 'budget' ? ' → ' + esc(String(a.value)) : ''}</td><td style="white-space:normal;min-width:140px">${esc(LV[a.level] || '')} «${esc(a.name || a.id)}»${sn.campaign && sn.campaign !== a.name ? `<br><small class="m">${esc(sn.campaign)}</small>` : ''}</td>
      <td style="text-align:center">${n(sn.spend)}</td><td style="text-align:center">${n(sn.msgs)}</td><td style="text-align:center">${n(sn.orders)}</td><td style="text-align:center;${sn.profit < 0 ? 'color:#b91c1c;font-weight:600' : ''}">${n(sn.profit)}</td>
      <td style="white-space:normal;min-width:180px">${esc(why(t))}</td><td><small class="m">${ago(t.created_at)}</small></td>
      <td style="white-space:nowrap"><button class="btn ok sm" data-appr="${t.id}|1" title="وافق ونفّذ">✅</button> <button class="btn bad sm" data-appr="${t.id}|0" title="ارفض">✕</button></td></tr>`; }).join('')}</tbody></table></div>
    <small class="m">الأرقام وقت ما انعمل الاقتراح. «✅» بينفّذ على ميتا هلأ، «✕» بيشيله.</small></div>`;
}
function taskCard(t) {
  const st = TS[t.status] || [t.status, ''];
  const isHr = String(t.result || '').startsWith('{"hr"');
  const media = (t.media || []).map(m => m.type === 'video' ? `<video src="${esc(m.url)}" controls playsinline style="width:100%;border-radius:10px;margin-top:6px;background:#000"></video>` : `<a href="${esc(m.url)}" target="_blank"><img src="${esc(m.url)}" style="width:100%;border-radius:10px;margin-top:6px" alt=""></a>`).join('');
  const who = t.sid === 'owner' ? {emoji: '📎', name: 'ملف منك'} : byId(t.sid) || (t.sid ? {emoji: '🙂', name: t.sid} : {emoji: '🧑‍💼', name: 'سامي'});
  const full = String(t.result || '');
  const brief = isHr ? '' : (t.brief || (full.length > 320 ? full.slice(0, 300).replace(/\s+\S*$/, '') + '…' : full));
  const need = t.status === 'approval' ? `<div class="need ap">✋ <b>بده موافقتك:</b> ${esc(t.needs_approval || 'نفّذ؟')}</div>`
    : t.status === 'review' ? '<div class="need rv">👀 <b>جاهزة:</b> شوفها، وإذا تمام اكبس «تمام»</div>'
    : t.status === 'error' ? '<div class="need er">⚠️ <b>ما زبطت.</b> جرّب كمان مرة أو شيلها</div>'
    : ['doing', 'todo'].includes(t.status) ? '<div class="need dg">⏳ عم يشتغل عليها…</div>' : '';
  return `<div class="box tcard s-${esc(t.status)}"><div class="row" style="justify-content:space-between;gap:6px"><span class="m" style="font-size:12.5px">${esc(who.emoji || '')} ${esc(who.name)} · #${t.id}${t.parent_id ? ` · من مهمة سامي #${t.parent_id}` : ''}</span><span class="pill ${st[1]}">${st[0]}</span></div>
    <div style="font-weight:700;margin-top:4px">${esc(t.title)}</div>
    ${need}
    ${isHr ? hrView(t) : brief ? `<div style="white-space:pre-wrap;font-size:14px;margin-top:6px">${esc(brief)}</div>` : ''}
    ${!isHr && full && brief !== full ? `<details style="margin-top:6px"><summary class="m" style="cursor:pointer">التفاصيل الكاملة</summary><div style="white-space:pre-wrap;font-size:14px;margin-top:6px">${esc(full)}</div></details>` : ''}${media}
    ${S.admin && (t.media || []).length ? `<div class="row" style="margin-top:6px">${(t.media || []).slice(0, 1).map(m => m.type === 'video'
      ? `<button class="btn sm" data-edit="video|video|${esc(m.url)}">✏️ فيديو جديد من لقطة منه (نور)</button>`
      : `<button class="btn sm" data-edit="design|image|${esc(m.url)}">✏️ عدّل الصورة (سلمى)</button><button class="btn sm" data-edit="video|image|${esc(m.url)}">🎬 اعمل منها فيديو (نور)</button>`).join('')}</div>` : ''}
    ${t.ref_kind === 'report' ? `<button class="btn sm" data-goads="${t.ref_id}" style="margin-top:6px">📊 افتح التقرير</button>` : ''}
    ${S.admin && ['review', 'approval'].includes(t.status) ? `<div class="row" style="margin-top:8px"><button class="btn ok sm" data-appr="${t.id}|1">${t.status === 'approval' ? '✅ موافق، نفّذ' : '✅ تمام'}</button><button class="btn bad sm" data-appr="${t.id}|0">✕ ارفض</button>${t.sid && t.sid !== 'owner' ? rateBtns(t.sid, 'task', t.id, 'مهمة «' + String(t.title).slice(0, 30).replace(/[|]/g, ' ') + '»') : ''}</div>` : ''}
    ${S.admin && t.status === 'error' ? `<div class="row" style="margin-top:8px">${t.sid && !['manager', 'hr', 'owner'].includes(t.sid) ? `<button class="btn sm pri" data-retry="${t.id}">🔁 جرّب كمان مرة</button>` : ''}<button class="btn sm" data-appr="${t.id}|0">✕ شيلها</button></div>` : ''}
    <small class="m">${ago(t.created_at)}${t.cost ? ` · $${n2(t.cost)}` : ''}</small></div>`;
}
let vPoll = null;
function pollVideos(list) {
  const ids = list.filter(t => t.status === 'doing' && t.action?.dash === 'video').map(t => t.id);
  if (!ids.length || vPoll) return;
  vPoll = setTimeout(async () => { vPoll = null; for (const tid of ids) { try { await invoke({action: 'office_task_poll', tid}); } catch { /* */ } } if (S.sel === '__board') keepDrawer(paintBoard); else if (S.sel && !['__new', '__meet', '__launch', '__today'].includes(S.sel)) keepDrawer(paintDrawer); }, 15000);
}
document.addEventListener('click', async e => {
  const a = e.target.closest('[data-appr]');
  if (a) { const [tid, ok] = a.dataset.appr.split('|'); a.disabled = true; try { const r = await invoke({action: 'office_approve', tid: Number(tid), ok: ok === '1'}); toast(r?.hired ? `👋 أهلاً ${r.hired.name}! انضاف مكتب جديد` : r?.exec ? '✅ ' + r.exec : ok === '1' ? '✅ تم' : 'انرفضت'); await refresh(); if (r?.hired) { select(r.hired.id); return; } if (S.sel === '__board') paintBoard(); else { S.dKey = null; paintDrawer(); } } catch (x) { toast(x.message, true); a.disabled = false; } return; }
  const hn = e.target.closest('[data-hirenew]');
  if (hn) {
    const name = prompt('شو اسم الموظف الجديد؟ (فاضي = اسم من عندي)', ''); if (name === null) return;
    hn.disabled = true;
    try { const r = await invoke({action: 'office_hire_new', tid: Number(hn.dataset.hirenew), name}); toast(`👋 أهلاً ${r.name}! انضاف مكتب جديد`); await refresh(); select(r.id); } catch (x) { toast(x.message, true); hn.disabled = false; }
    return;
  }
  const gs = e.target.closest('[data-gostaff]');
  if (gs) { select(gs.dataset.gostaff); return; }
  const rt = e.target.closest('[data-retry]');
  if (rt) { rt.disabled = true; try { await invoke({action: 'office_retry', tid: Number(rt.dataset.retry)}); toast('🔁 رجع يشتغل عليها'); setTimeout(() => { if (S.sel === '__board') paintBoard(); else if (S.sel) loadTasks(S.sel); }, 1200); } catch (x) { toast(x.message, true); rt.disabled = false; } return; }
  const ed = e.target.closest('[data-edit]');
  if (ed) { const [sid, type, ...u] = ed.dataset.edit.split('|'); const url = u.join('|'); S.make = type === 'video' ? {sid, video: url, remote: true} : {sid, img: url, preview: url, src: true}; select(sid); setTimeout(() => $('#mkBox')?.scrollIntoView({behavior: 'smooth', block: 'start'}), 400); return; }
  const g = e.target.closest('[data-goads]');
  if (g) { select('ads'); setTimeout(() => openRep(Number(g.dataset.goads)), 600); }
});
function managerBox() {
  return `<div class="sec box" style="border-color:#c7d2fe;background:#eef2ff"><h3>📋 اعطي سامي مهمة</h3>
    <textarea id="taskIn" placeholder="مثلاً: بدنا نخلّص كمية رول الوبر هالأسبوع: حللوا الإعلانات، طلعولي 3 أفكار إعلان، وصورة وفيديو للرول"></textarea>
    <button class="btn pri sm" id="taskGo" style="margin-top:6px">ابعت المهمة</button><small class="m"> سامي بيقسّمها على الموظفين، وكل نتيجة بترجعلك للمراجعة.</small></div>`;
}
function hrBox() {
  const staff = (S.ov?.staff || []).filter(p => !['hr', 'sales', 'design', 'video'].includes(p.id));   // سلمى ونور موديلات صور وفيديو، ولينا موديلها من إعدادات البوت
  return `<div class="sec box" style="border-color:#fbcfe8;background:#fdf2f8"><h3>👥 مقابلات: مين أحسن موديل؟</h3>
    <label class="fld">للوظيفة<select id="hrSid"><option value="">— وظيفة جديدة (اكتبها تحت) —</option>${staff.map(p => `<option value="${esc(p.id)}">${esc(p.emoji || '')} ${esc(p.name)}: ${esc(String(p.role).slice(0, 40))}</option>`).join('')}</select></label>
    <label class="fld">وصف الوظيفة (إذا جديدة)<input id="hrRole" placeholder="مثلاً: كاتب نصوص إعلانات بلهجة أردنية"></label>
    <label class="fld">مهمة التجربة (نفسها لكل الموديلات)<textarea id="hrTest" placeholder="مثلاً: اكتبلي نص إعلان قصير لرول إزالة الوبر، 10 حبات بـ 10 دنانير"></textarea></label>
    <button class="btn pri sm" id="hrGo">ابدأ المقابلات</button><small class="m"> بتجرّب: Qwen4-Max، Claude Haiku، Claude Sonnet، وبتقارن الجودة والكلفة.</small></div>`;
}
function bindManagerHr(p) {
  if (p.id === 'manager' && $('#taskGo')) $('#taskGo').onclick = async () => {
    const t = $('#taskIn').value.trim(); if (!t) return toast('اكتب المهمة', true);
    $('#taskGo').disabled = true;
    try { await invoke({action: 'office_task', text: t}); toast('📋 سامي استلم المهمة وعم يوزّعها…'); $('#taskIn').value = ''; setTimeout(() => openBoard(), 800); } catch (x) { toast(x.message, true); }
    $('#taskGo').disabled = false;
  };
  if (p.id === 'hr' && $('#hrGo')) $('#hrGo').onclick = async () => {
    const sid = $('#hrSid').value, role = $('#hrRole').value.trim(), test = $('#hrTest').value.trim();
    if (!test || (!sid && !role)) return toast('اختار الوظيفة (أو اكتبها) واكتب مهمة التجربة', true);
    $('#hrGo').disabled = true;
    try { await invoke({action: 'office_hr', sid, role, test}); toast('👥 ريم بلّشت المقابلات… دقيقة تقريباً'); setTimeout(() => loadTasks('hr'), 1500); } catch (x) { toast(x.message, true); }
    $('#hrGo').disabled = false;
  };
}
/* ================= 📱 سامي على الواتساب + حدود مازن على الإعلانات ================= */
async function loadWaBox() {
  const el = $('#waBox'); if (!el) return;
  let c; try { c = await rpc('office_wa_cfg'); } catch (x) { el.innerHTML = `<div class="sec box"><h3>📱 الواتساب</h3><p class="m">${/function|exist/i.test(x.message) ? 'شغّل ملف office_wa.sql بالـ SQL Editor.' : esc(x.message)}</p></div>`; return; }
  el.innerHTML = `<div class="sec box" style="border-color:#bbf7d0;background:#f0fdf4"><h3>📱 سامي على الواتساب</h3>
    <p style="margin:0 0 6px">${c.group ? '✅ جروب «' + esc(c.name) + '» مربوط' : `⏳ لسا ما لقيت جروب «${esc(c.name)}». اعمله على الواتساب وضيف رقم البرنامج عليه، وبيترابط لحاله خلال دقيقة.`}
    · البرنامج على كمبيوتر المكتب: ${c.bridge ? '🟢 شغّال' : '🔴 مش شغّال'}</p>
    <label class="fld">أرقامك (سامي ما بيرد على غيرها)<input id="waPh" value="${esc(c.phones || '')}"></label>
    <label class="row" style="gap:6px"><input type="checkbox" id="waNt" ${c.notify ? 'checked' : ''}> 🔔 ابعتلي كل النتايج والتقارير والموافقات على الجروب</label>
    <h3 style="margin-top:10px">⚙️ حدود مازن على الإعلانات</h3>
    <p class="m" style="margin:0 0 6px">مازن بيجهّز بس، وما بيتنفّذ إشي إلا بموافقتك. والحدود هاي بتنفحص وقت التنفيذ كمان.</p>
    <div class="row"><label class="fld" style="flex:1">أقصى زيادة ميزانية بالمرة %<input id="waCap" type="number" min="0" max="100" value="${esc(c.cap_pct ?? 30)}"></label>
    <label class="fld" style="flex:1">أقصى ميزانية يومية (فاضي = بدون)<input id="waMax" type="number" min="0" step="1" value="${c.max_daily ?? ''}"></label></div>
    <div class="row"><button class="btn pri sm" id="waSave">حفظ</button>${c.group ? '<button class="btn sm" id="waReset">ربط جروب تاني</button>' : ''}<button class="btn sm" id="waPerm">🔑 افحص صلاحيات الحسابات</button></div><div id="permOut"></div></div>`;
  $('#waSave').onclick = async () => { try { await rpc('office_wa_cfg', {p: {phones: $('#waPh').value, notify: $('#waNt').checked, cap_pct: Number($('#waCap').value || 30), max_daily: $('#waMax').value}}); toast('انحفظ'); loadWaBox(); } catch (x) { toast(x.message, true); } };
  $('#waPerm').onclick = async () => {
    const o = $('#permOut'); o.innerHTML = '<p class="m">⏳ عم يفحص…</p>';
    try { const r = await invoke({action: 'office_ads_perms'});
      o.innerHTML = `<div class="box" style="margin-top:8px"><div style="margin-bottom:6px">${r.ads_management ? '✅ <b>التوكن</b> فيه صلاحية تعديل (ads_management)' : `🔒 <b>التوكن</b> ما فيه صلاحية تعديل (ads_management). صلاحياته: ${esc((r.scopes || []).join('، ') || 'ما قدرت أقرأها')}`}</div>${(r.accounts || []).map(a => `<div>${a.err ? '⚠️' : a.edit ? '✅' : '🔒'} <b>${esc(a.name)}</b> — ${a.err ? esc(a.err) : a.edit ? 'مازن بيقدر ينفّذ التعديلات (بعد موافقتك)' : 'قراءة بس: عيّن oopside بصلاحية «إدارة الحملات» على هالحساب'}</div>`).join('') || 'ما في حسابات مربوطة'}</div>`;
    } catch (x) { o.innerHTML = `<p class="m">${esc(x.message)}</p>`; }
  };
  $('#waReset') && ($('#waReset').onclick = async () => { if (!confirm('أفك الربط مع الجروب الحالي؟ البرنامج بيدوّر على الجروب بالاسم من جديد.')) return; try { await rpc('office_wa_cfg', {p: {reset: true}}); loadWaBox(); } catch (x) { toast(x.message, true); } });
}

/* ================= 📅 شغله اليومي + 🧠 سجل التعلّم + 👥 الموظفين البشر ================= */
const HOURS = Array.from({length: 16}, (_, i) => i + 7);
function dutyBox(p) {
  const mgr = p.id === 'manager';
  return `<div class="sec box" style="border-color:#fde68a;background:#fffbeb"><h3>📅 شغل ${esc(p.name)} اليومي</h3>
    ${mgr ? '<p class="m" style="margin:0 0 6px">سامي بيبعتلك <b>ملخص الصبح</b> كل يوم الساعة 10:15 على الواتساب: أرقام مبارح، شو عمل كل موظف، وشو بستناك.</p>' : ''}
    <textarea id="dutyIn" placeholder="كل سطر مهمة، مثلاً:\nراجع إعلانات مبارح\nطلّع 3 أفكار إعلان جديدة">${esc(p.duties || '')}</textarea>
    <div class="row" style="margin-top:6px;gap:8px;flex-wrap:wrap">
      ${mgr ? '' : `<label class="row" style="gap:4px"><input type="checkbox" id="dutyOn" ${p.daily ? 'checked' : ''}> كل يوم الساعة</label><select id="dutyH">${HOURS.map(h => `<option value="${h}" ${Number(p.duty_hour ?? 9) === h ? 'selected' : ''}>${h > 12 ? h - 12 : h}${h >= 12 ? ' م' : ' ص'}</option>`).join('')}</select>`}
      <button class="btn pri sm" id="dutySave">حفظ</button><button class="btn sm" id="dutyAuto">✨ اقترحلي</button><button class="btn sm" id="dutyNow">▶ ${mgr ? 'ابعت الملخص هلأ' : 'اشتغل عليها هلأ'}</button></div>
    <small class="m">${['design', 'video'].includes(p.id) ? 'سلمى ونور بيكلّفوا مع كل صورة/فيديو، فشغّل اليومي بس إذا بدك. ' : ''}النتيجة بتوصلك على «📋 مهامه» وعلى الجروب، وبتطلع بملخص الصبح.</small></div>`;
}
function bindDuty(p) {
  if (!$('#dutySave')) return;
  $('#dutySave').onclick = async () => { try { await rpc('office_staff_duty', {sid: p.id, p: {duties: $('#dutyIn').value, ...(($('#dutyH')) ? {hour: Number($('#dutyH').value), daily: $('#dutyOn').checked} : {})}}); toast('انحفظ'); await refresh(); } catch (x) { toast(x.message, true); } };
  $('#dutyAuto').onclick = async () => { $('#dutyAuto').disabled = true; S.busy = true;
    try { const r = await invoke({action: 'office_duty_suggest', sid: p.id}); $('#dutyIn').value = r.duties || ''; if ($('#dutyH') && r.hour) $('#dutyH').value = r.hour; if ($('#dutyOn')) $('#dutyOn').checked = true; toast('✨ هاي اقتراحات، عدّل وبعدين «حفظ»'); }
    catch (x) { toast(x.message, true); } S.busy = false; $('#dutyAuto').disabled = false; };
  $('#dutyNow').onclick = async () => { $('#dutyNow').disabled = true;
    try { await invoke({action: 'office_daily_now', sid: p.id}); toast(p.id === 'manager' ? '☀️ الملخص عم يتجهّز وبيوصلك على الجروب' : `▶ ${p.name} بلّش`); setTimeout(() => loadTasks(p.id), 1500); }
    catch (x) { toast(x.message, true); } $('#dutyNow').disabled = false; };
}
function learnBox(p) {
  const l = S.learn?.[p.id]; if (!l || ['manager'].includes(p.id)) return '';
  const ready = Number(l.streak) >= 8;
  return `<div class="sec box"><h3>🧠 سجل التعلّم <small class="m">(آخر 14 يوم)</small></h3>
    <div class="row" style="gap:12px;flex-wrap:wrap;font-size:14px"><span>✅ ${l.ok} وافقت</span><span>✕ ${l.rej} رفضت</span><span>⚠️ ${l.err} ما زبطت</span><span>👍 ${l.up}</span><span>👎 ${l.dn}</span><span>📚 ${l.lessons} درس</span></div>
    <p style="margin:8px 0 0">${p.auto ? '🤖 شغّال لحاله' : ready ? `<b style="color:var(--good)">جاهز يشتغل لحاله ✅</b> (${l.streak} موافقة ورا بعض). شغّل «🤖 بيشتغل لحاله» تحت.` : `لسا بيتعلّم: ${l.streak}/8 موافقات ورا بعض. كل 👍/👎 مع ملاحظة بيعلّمه أسرع.`}</p>
    ${(l.last_lessons || []).length ? `<details><summary class="m">شو تعلّم منك</summary><ul style="margin:4px 0">${l.last_lessons.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}</div>`;
}
async function loadHumans() {
  const el = $('#humBox'); if (!el) return;
  let rows = []; try { rows = await rpc('office_humans', {days: 7}) || []; } catch (x) { el.innerHTML = `<div class="sec box"><p class="m">${/function|exist/i.test(x.message) ? 'شغّل office_daily.sql' : esc(x.message)}</p></div>`; return; }
  el.innerHTML = `<div class="sec box"><h3>👥 الموظفين البشر <small class="m">(آخر 7 أيام)</small></h3>
    <div style="overflow:auto"><table class="tbl" style="width:100%;font-size:13px"><tr><th>مين</th><th>ردود</th><th>محادثات</th><th>اليوم</th><th>متوسط الرد</th></tr>
    ${rows.map(h => `<tr><td>${esc(h.name)}</td><td>${h.replies}</td><td>${h.convs}</td><td>${h.today}</td><td>${h.avg_min != null ? h.avg_min + ' د' : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="m">ما في ردود بشرية</td></tr>'}</table></div>
    <small class="m">من المحادثات نفسها. «صندوق الصفحة» = ردود من فيسبوك مباشرة (ما بنعرف مين). ريم بتراجعهم كل يوم.</small></div>`;
}

/* ================= ☀️ اليوم: أول شاشة كل يوم ================= */
$('#bToday').addEventListener('click', () => openToday());
async function openToday() {
  S.sel = '__today'; stopTour(); $('#drawer').classList.add('open');
  $('#dh').innerHTML = `<div class="av" style="background:#f59e0b">☀️</div><div><h2>اليوم</h2><small class="m">${new Date().toLocaleDateString('ar-JO', {weekday: 'long', day: 'numeric', month: 'long'})}</small></div><button class="btn sm x" id="dx">✕</button>`;
  $('#dx').onclick = closeDrawer;
  $('#db').innerHTML = '<p class="m">⏳ …</p>';
  const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const [br, tk, st, hm] = await Promise.all([
    sb.from('office_tasks').select('result,created_at').eq('sid', 'manager').like('title', '☀️ ملخص الصبح%').order('id', {ascending: false}).limit(1),
    sb.from('office_tasks').select('id,status,sid').in('status', ['approval', 'review', 'error', 'doing', 'todo']).neq('sid', 'owner').limit(200),
    rpc('bot_stock').catch(() => []), rpc('office_humans', {days: 1}).catch(() => [])]);
  const T = (tk.data || []).filter(t => t.sid && t.sid !== 'manager'), c = k => T.filter(t => k.includes(t.status)).length;
  const neg = (st || []).filter(x => x.stock != null && Number(x.stock) < 0), buy = (st || []).filter(x => Number(x.to_buy) > 0);
  const b = br.data?.[0], fresh = b && b.created_at.slice(0, 10) >= day.slice(0, 10);
  const ov = S.ov?.stats || {};
  if (S.sel !== '__today') return;
  $('#db').innerHTML = `<div class="kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px">
      <button class="box" data-go="board" style="text-align:center;cursor:pointer"><div style="font-size:24px;font-weight:800;color:var(--warn)">${c(['approval'])}</div><small>✋ بدها موافقتك</small></button>
      <button class="box" data-go="board" style="text-align:center;cursor:pointer"><div style="font-size:24px;font-weight:800;color:var(--info)">${c(['review'])}</div><small>👀 جاهزة تشوفها</small></button>
      <div class="box" style="text-align:center"><div style="font-size:24px;font-weight:800">${ov.sales?.today?.orders ?? '—'}</div><small>🛒 طلبات اليوم</small></div>
      <div class="box" style="text-align:center"><div style="font-size:24px;font-weight:800">${ov.ops?.today?.parcels ?? '—'}</div><small>📦 طرود اليوم</small></div></div>
    ${neg.length || buy.length || c(['error']) ? `<div class="sec box" style="border-color:#fecaca;background:#fef2f2"><h3>⚠️ انتبه</h3><ul style="margin:0">
      ${buy.length ? `<li>لازم تشتري: ${buy.slice(0, 5).map(x => `${esc(x.name)} (${x.to_buy})`).join('، ')}</li>` : ''}
      ${neg.length ? `<li>مخزون بالسالب (جرد قديم أو شراء ما انسجّل): ${neg.map(x => esc(x.name)).join('، ')}</li>` : ''}
      ${c(['error']) ? `<li>${c(['error'])} مهمة ما زبطت</li>` : ''}</ul></div>` : ''}
    <div class="sec box"><h3>☀️ ملخص الصبح من سامي</h3>${b ? `<div style="white-space:pre-wrap;font-size:14px">${esc(String(b.result || '').replace(/\*/g, ''))}</div><small class="m">${ago(b.created_at)}</small>` : '<p class="m">لسا ما انعمل.</p>'}
      <div class="row" style="margin-top:8px"><button class="btn sm" id="tdBrief">${fresh ? '🔁 حدّثه' : '☀️ اعمله هلأ'}</button></div></div>
    ${(hm || []).length ? `<div class="sec box"><h3>👥 البنات اليوم</h3>${hm.map(h => `<div>${esc(h.name)}: ${h.today} رد${h.avg_min != null ? ` · متوسط الرد ${h.avg_min} د` : ''}</div>`).join('')}</div>` : ''}
    <div class="row sec" style="gap:8px"><button class="btn pri" data-go="board">📋 المهام</button><button class="btn" data-go="launch">🚀 منتج جديد</button><button class="btn" data-go="manager">💬 احكي مع سامي</button></div>`;
  $('#tdBrief').onclick = async () => { $('#tdBrief').disabled = true; try { await invoke({action: 'office_standup_now'}); toast('☀️ جاهز، وانبعت على الجروب'); openToday(); } catch (x) { toast(x.message, true); $('#tdBrief').disabled = false; } };
  $('#db').querySelectorAll('[data-go]').forEach(x => x.onclick = () => { const g = x.dataset.go; g === 'board' ? openBoard() : g === 'launch' ? openLaunch() : select(g); });
}
// أول ما تفتح المكتب كل يوم: «اليوم» بينفتح لحاله
function autoToday() { try { const d = new Date().toDateString(); if (localStorage.getItem('office_today') !== d) { localStorage.setItem('office_today', d); setTimeout(() => { if (!S.sel) openToday(); }, 1200); } } catch { /* */ } }

/* ================= 🚀 منتج جديد: الفريق بيبحث ويسعّر ويجهّز الحملة ================= */
$('#bLaunch').addEventListener('click', () => openLaunch());
function openLaunch() {
  S.sel = '__launch'; stopTour(); $('#drawer').classList.add('open'); S.lImg = null;
  $('#dh').innerHTML = `<div class="av" style="background:#ea580c">🚀</div><div><h2>منتج جديد</h2><small class="m">ابعت الصنف، والفريق بيشتغل عليه متل موظفين حقيقيين</small></div><button class="btn sm x" id="dx">✕</button>`;
  $('#dx').onclick = closeDrawer;
  $('#db').innerHTML = `<div class="box"><label class="fld">شو المنتج؟<input id="lName" placeholder="مثلاً: مكنسة سيارة لاسلكية"></label>
    <label class="fld">كلفة الحبة عليك (دينار، اختياري)<input id="lCost" type="number" step="0.01" inputmode="decimal" placeholder="إذا بتعرفها، الربح بيطلع أدق"></label>
    <label class="fld">صورة المنتج (اختياري، بس مع الصورة سلمى بتعمل صور إعلان)<input id="lFile" type="file" accept="image/jpeg,image/png,image/webp"></label><div id="lPrev"></div>
    <button class="btn pri" id="lGo" style="margin-top:8px">🚀 ابدأ</button></div>
    <div class="box sec"><h3>شو رح يصير</h3><ol style="margin:0;padding-inline-start:20px;line-height:1.9">
      <li>🔎 <b>يزن</b> بيبحث بالإنترنت: شو المنتج، أسعاره بالسوق، سعر المورد، وأقوى زوايا البيع</li>
      <li>🎬 <b>نور</b> بتجيبلك روابط أحسن فيديوهات للمنتج</li>
      <li>💰 <b>مازن</b> بيحسب السعر المقترح وربحك بالطلب، من أرقام إعلاناتك الحقيقية</li>
      <li>📣 <b>مازن</b> بيجهّز خطة الحملة و3 نصوص إعلان</li>
      <li>🎨 <b>سلمى</b> بتعمل صور إعلان (إذا رفعت صورة)</li>
      <li>✅ المنتج بيتجهّز للسستم، وبينضاف <b>مخفي</b> بس بعد موافقتك</li></ol>
      <small class="m">دقيقتين تقريباً، وبتوصلك رسالة وحدة على الواتساب فيها كل إشي. على الجروب كمان: «منتج جديد: اسم المنتج، كلفته 3».</small></div>`;
  $('#lFile').onchange = async e => {
    const f = e.target.files?.[0]; if (!f) return;
    $('#lPrev').innerHTML = '<p class="m">⏳ عم ترفع الصورة…</p>';
    try { const bmp = await createImageBitmap(f); const blob = await toJpeg(bmp, bmp.width, bmp.height); S.lImg = await upBlob(blob, 'jpg', 'image/jpeg');
      $('#lPrev').innerHTML = `<img src="${URL.createObjectURL(blob)}" style="width:100%;max-height:220px;object-fit:contain;border-radius:10px;margin-top:6px" alt="">`; }
    catch (x) { $('#lPrev').innerHTML = ''; toast(x.message, true); }
  };
  $('#lGo').onclick = async () => {
    const text = $('#lName').value.trim(); if (!text && !S.lImg) return toast('اكتب اسم المنتج أو ارفع صورته', true);
    $('#lGo').disabled = true;
    try { const r = await invoke({action: 'office_launch', text, cost: Number($('#lCost').value) || 0, img: S.lImg || ''}); toast(`🚀 بلّشنا (#${r.id})، دقيقتين وبيجهز`); openBoard(); }
    catch (x) { toast(x.message, true); $('#lGo').disabled = false; }
  };
}

/* ================= 📦 دانا: المخزون الآن + رواجع وجرد من المكتب ================= */
async function loadWh(p) {
  const el = $('#whBox'); if (!el) return;
  let rows = [];
  try { rows = await rpc('bot_stock') || []; } catch (x) { el.innerHTML = `<div class="sec box"><p class="m">${esc(x.message)}</p></div>`; return; }
  const f = v => v == null ? '؟' : Math.round(Number(v) * 10) / 10;
  const sorted = rows.slice().sort((a, b) => Number(b.to_buy) - Number(a.to_buy) || Number(b.out_today) - Number(a.out_today));
  el.innerHTML = `<div class="sec box" style="border-color:#99f6e4;background:#f0fdfa"><h3>📦 المخزون الآن</h3>
    <div style="overflow:auto"><table class="tbl" style="width:100%;font-size:13px"><tr><th>المنتج</th><th>بالمستودع</th><th>محجوز</th><th>متاح</th><th>طلع اليوم</th><th>لازم تشتري</th></tr>
    ${sorted.map(r => `<tr><td>${esc(r.name)}</td><td><b style="${Number(r.stock) < 0 ? 'color:var(--bad)' : ''}">${f(r.stock)}</b></td><td>${f(r.reserved)}</td><td>${f(r.free)}</td><td>${Number(r.out_today) ? '−' + f(r.out_today) : '—'}</td><td>${Number(r.to_buy) > 0 ? `<b style="color:var(--bad)">${r.to_buy}</b>` : '✓'}</td></tr>`).join('') || '<tr><td colspan="6" class="m">ما في منتجات</td></tr>'}</table></div>
    <small class="m">بالمستودع = آخر جرد + المشتريات − اللي انطبع + الرواجع اللي وصلت. محجوز = طلبات مؤكدة لسا ما انطبعت.</small>
    <h3 style="margin-top:10px">✍️ ابعت لـ${esc(p.name)}</h3>
    <textarea id="whIn" placeholder="رواجع: «رجع 100473 100480 100491»\nجرد: «جرد: رول وبر 45، مكنسة 12»\nبضاعة: «وصلت 100 رول وبر بـ 0.4»"></textarea>
    <div class="row" style="margin-top:6px"><button class="btn pri sm" id="whGo">ابعت</button><small class="m">بتجهّز وبتستنى موافقتك. على الواتساب: ابعت صور البوالص مع كلمة «رواجع».</small></div><div id="whOut"></div></div>`;
  $('#whGo').onclick = async () => {
    const t = $('#whIn').value.trim(); if (!t) return toast('اكتب شو بدك', true);
    $('#whGo').disabled = true; S.busy = true;
    try { const r = await invoke({action: 'office_wh', text: t}); $('#whOut').innerHTML = `<div class="box" style="white-space:pre-wrap;margin-top:8px">${esc(r.reply)}</div>`; $('#whIn').value = ''; setTimeout(() => loadTasks(p.id), 800); }
    catch (x) { toast(x.message, true); }
    S.busy = false; $('#whGo').disabled = false;
  };
}

/* ================= 📝 مهمة مباشرة + تقرير يومي (يزن وأي موظف جديد) ================= */
function runBox(p) {
  return `<div class="sec box" style="border-color:#bae6fd;background:#f0f9ff"><h3>📝 اعطي ${esc(p.name)} مهمة مباشرة</h3>
    ${p.notes ? `<p class="m" style="margin:0 0 6px"><b>شغله:</b> ${esc(String(p.notes).slice(0, 300))}</p>` : ''}
    <textarea id="runIn" placeholder="${p.skill === 'warehouse' ? 'مثلاً: شو لازم نشتري هالأسبوع؟ وأي منتج بطيء؟' : /توصيل|شحن|شركات/.test(p.role || '') ? 'مثلاً: اعطيني تقرير عن شركات التوصيل آخر أسبوع، مين أحسن ومين لازم نوقف معه' : 'مثلاً: اكتبلي 3 نصوص إعلان لرول الوبر'}"></textarea>
    <div class="row" style="margin-top:6px"><button class="btn pri sm" id="runGo">ابعت</button><small class="m">النتيجة بتوصل لـ «📋 مهامه» تحت. شغله اليومي فوق بـ «📅».</small></div></div>`;
}
function bindRun(p) {
  $('#runGo') && ($('#runGo').onclick = async () => {
    const t = $('#runIn').value.trim(); if (!t) return toast('اكتب المهمة', true);
    $('#runGo').disabled = true;
    try { await invoke({action: 'office_run', sid: p.id, text: t}); toast(`📝 ${p.name} بلّش`); $('#runIn').value = ''; setTimeout(() => loadTasks(p.id), 1200); } catch (x) { toast(x.message, true); }
    $('#runGo').disabled = false;
  });
}

/* ================= 🎨 سلمى ونور: اشتغل عليها مباشرة (رفع صورة/فيديو، منتج، أو تعديل نتيجة) ================= */
let PRODS = null;
async function loadProds() { if (PRODS) return PRODS; const {data} = await sb.from('bot_products').select('name,images').eq('available', true).order('sort').limit(60); PRODS = (data || []).filter(x => x.name); return PRODS; }
function makeBox(p) {
  const m = S.make?.sid === p.id ? S.make : (S.make = {sid: p.id});
  const vid = p.id === 'video';
  return `<div class="sec box" id="mkBox" style="border-color:#ddd6fe;background:#f5f3ff"><h3>🎨 اشتغل عليها مباشرة</h3>
    <p class="m" style="margin:0 0 8px">${vid ? 'نور بتعمل فيديو بيبلش من صورة: صورة منتج، صورة بترفعها، أو لقطة من فيديو بترفعه.' : 'سلمى بتعمل صورة إعلان من صورة المنتج، أو بتعدّل صورة بترفعها (خلفية، إضاءة، شيل إشي، زيد إشي…).'}</p>
    <label class="fld">المنتج (اختياري)<select id="mkProd"><option value="">— بدون / من الصورة اللي رفعتها —</option></select></label>
    <label class="fld">أو ارفع ${vid ? 'صورة أو فيديو' : 'صورة (أو فيديو وخد منه لقطة)'}<input id="mkFile" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"></label>
    <div id="mkSrc">${makeSrcHtml(m)}</div>
    <label class="fld">شو بدك ${vid ? 'بالفيديو' : 'بالصورة'}؟<textarea id="mkTxt" placeholder="${vid ? 'مثلاً: الكاميرا بتلف حوالين الرول على طاولة خشب، إضاءة دافية، بعدين لقطة قريبة على الورق' : 'مثلاً: حط المنتج على طاولة مطبخ نظيفة بإضاءة الصبح، وخلّي الخلفية فاتحة'}"></textarea></label>
    ${vid ? `<div class="row"><label class="fld" style="flex:1">المدة<select id="mkDur">${[3, 5, 8, 10, 12, 15].map(d => `<option value="${d}" ${d === 5 ? 'selected' : ''}>${d} ثواني</option>`).join('')}</select></label>
      <label class="row" style="gap:6px;margin-top:18px"><input type="checkbox" id="mkAud"> 🎵 بصوت (موسيقى خلفية)</label></div>
      <small class="m">تقريباً $0.05 للثانية (أكتر بالصوت). أطول من 5 ثواني بيطلع كذا لقطة.</small>` : '<small class="m">تقريباً $0.03 للصورة.</small>'}
    <div class="row" style="margin-top:8px"><button class="btn pri sm" id="mkGo">${vid ? '🎬 اعمل الفيديو' : '🎨 اعمل الصورة'}</button></div>
    <small class="m">النتيجة بتوصل لـ «📋 مهامه» تحت للمراجعة.</small></div>`;
}
function makeSrcHtml(m) {
  if (m.busy) return `<p class="m">⏳ ${esc(m.busy)}</p>`;
  if (m.video && !m.img) return `<div class="box"><video id="mkVid" src="${esc(m.video)}" ${m.remote ? 'crossorigin="anonymous"' : ''} controls playsinline muted style="width:100%;border-radius:10px;background:#000"></video>
    <p class="m" style="margin:6px 0">وقّف الفيديو عند اللقطة اللي بدك تبلّش منها، وبعدين:</p><div class="row"><button class="btn sm pri" id="mkShot">📸 خد هاللقطة</button><button class="btn sm" id="mkClr">✕ شيله</button></div></div>`;
  if (m.img) return `<div class="box"><img src="${esc(m.preview || m.img)}" style="width:100%;max-height:260px;object-fit:contain;border-radius:10px;background:#fff" alt="">
    <div class="row" style="justify-content:space-between"><small class="m">${m.src ? 'نتيجة قديمة: رح نشتغل عليها' : m.shot ? 'لقطة من الفيديو' : 'الصورة اللي رفعتها'} ✓</small><button class="btn sm" id="mkClr">✕ شيلها</button></div></div>`;
  return '';
}
const upName = ext => `upload/${today()}/${crypto.randomUUID()}.${ext}`;
async function upBlob(blob, ext, type) {
  const path = upName(ext);
  const {error} = await sb.storage.from('office-media').upload(path, blob, {contentType: type, upsert: false});
  if (error) throw new Error(/row-level|policy|security/i.test(error.message) ? 'الرفع ممنوع: شغّل ملف office_upload.sql بالـ SQL Editor' : /size|large/i.test(error.message) ? 'الملف كبير (الحد 50 ميغا)' : error.message);
  return sb.storage.from('office-media').getPublicUrl(path).data.publicUrl;
}
// الصورة بتصغر لـ 2048 بكسل وبتتحوّل JPEG قبل الرفع (أسرع وأرخص، والموديلات بتقبلها)
function toJpeg(source, w, h) {
  const k = Math.min(1, 2048 / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.max(240, Math.round(w * k)); c.height = Math.max(240, Math.round(h * k));
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(source, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('ما قدرت أقرأ الصورة')), 'image/jpeg', 0.9));
}
function bindMake(p) {
  const m = S.make;
  const repaintSrc = () => { const el = $('#mkSrc'); if (el) { el.innerHTML = makeSrcHtml(m); bindSrc(); } const go = $('#mkGo'); if (go) go.disabled = !!m.busy; };
  loadProds().then(ps => { const sel = $('#mkProd'); if (!sel) return; sel.insertAdjacentHTML('beforeend', ps.map(x => `<option ${m.product === x.name ? 'selected' : ''}>${esc(x.name)}</option>`).join('')); }).catch(() => {});
  $('#mkProd').onchange = e => { m.product = e.target.value; const pr = (PRODS || []).find(x => x.name === m.product); if (pr?.images?.[0] && !m.img && !m.video) { m.preview = pr.images[0]; } };
  $('#mkFile').onchange = async e => {
    const f = e.target.files?.[0]; if (!f) return;
    if (f.size > 50 * 1024 * 1024) { e.target.value = ''; return toast('الملف كبير. الحد 50 ميغا', true); }
    Object.assign(m, {img: null, preview: null, video: null, remote: false, src: false, shot: false});
    if (f.type.startsWith('video/')) { m.video = URL.createObjectURL(f); repaintSrc(); return; }
    m.busy = 'عم يرفع الصورة…'; repaintSrc();
    try {
      const bmp = await createImageBitmap(f).catch(() => { throw new Error('ما قدرت أفتح الصورة. جرّب JPG أو PNG'); });
      const blob = await toJpeg(bmp, bmp.width, bmp.height);
      m.img = await upBlob(blob, 'jpg', 'image/jpeg'); m.preview = URL.createObjectURL(blob);
    } catch (x) { toast(x.message, true); }
    m.busy = null; e.target.value = ''; repaintSrc();
  };
  const bindSrc = () => {
    $('#mkShot') && ($('#mkShot').onclick = async () => {
      const v = $('#mkVid'); if (!v?.videoWidth) return toast('شغّل الفيديو شوي ووقّفه عند اللقطة', true);
      v.pause(); m.busy = 'عم ياخد اللقطة ويرفعها…';
      let blob; try { blob = await toJpeg(v, v.videoWidth, v.videoHeight); } catch { m.busy = null; repaintSrc(); return toast('ما قدرت آخد لقطة من هالفيديو', true); }
      repaintSrc();
      try { m.img = await upBlob(blob, 'jpg', 'image/jpeg'); m.preview = URL.createObjectURL(blob); m.shot = true; } catch (x) { toast(x.message, true); }
      m.busy = null; repaintSrc();
    });
    $('#mkClr') && ($('#mkClr').onclick = () => { Object.assign(m, {img: null, preview: null, video: null, src: false, shot: false}); repaintSrc(); });
  };
  bindSrc();
  $('#mkGo').onclick = async () => {
    const text = $('#mkTxt').value.trim(), product = $('#mkProd').value;
    if (m.busy) return toast('استنى يخلص الرفع', true);
    if (m.video && !m.img) return toast('خد لقطة من الفيديو الأول (📸)', true);
    if (!text && !m.img) return toast('اكتب شو بدك، أو ارفع صورة', true);
    if (!m.img && !product && p.id === 'video') return toast('اختار منتج أو ارفع صورة: الفيديو لازم يبلّش من صورة', true);
    const body = {action: 'office_make', sid: p.id, text, product, img: m.img || '', src: !!m.src};
    if (p.id === 'video') { body.duration = Number($('#mkDur').value); body.audio = $('#mkAud').checked; }
    $('#mkGo').disabled = true; S.busy = true;
    try { await invoke(body); toast(p.id === 'video' ? '🎬 نور بلّشت، الفيديو بياخد دقايق' : '🎨 سلمى بلّشت، دقيقة تقريباً'); S.make = {sid: p.id}; $('#mkTxt').value = ''; }
    catch (x) { toast(x.message, true); }
    S.busy = false; S.dKey = null; await keepDrawer(paintDrawer); setTimeout(() => loadTasks(p.id), 1200);
  };
}

// 📋 لوحة المهام: كل المهام اللي إجت من وليد وتوزيعها
$('#bBoard').addEventListener('click', () => openBoard());
async function openBoard() { S.sel = '__board'; stopTour(); $('#drawer').classList.add('open'); delete $('#db').dataset.board; await paintBoard(); }
// لوحة المهام مرتبة حسب شو مطلوب منك: موافقة، مراجعة، عم يشتغلوا، ما زبطت، خلصت
async function paintBoard() {
  if (S.sel !== '__board') return;
  const {data} = await sb.from('office_tasks').select('*').order('id', {ascending: false}).limit(120);
  const all = data || [];
  const launches = all.filter(t => !t.parent_id && t.action?.type === 'launch').slice(0, 5);
  const parents = all.filter(t => !t.parent_id && (!t.sid || t.sid === 'manager') && t.action?.type !== 'launch');
  const work = all.filter(t => t.sid && t.sid !== 'manager');
  const by = st => work.filter(t => st.includes(t.status));
  const ap = by(['approval']), rv = by(['review']), dg = by(['doing', 'todo']), er = by(['error']), dn = by(['done', 'rejected']).slice(0, 25);
  $('#dh').innerHTML = `<div class="av" style="background:#4f46e5">📋</div><div><h2>المهام</h2><small class="m">${ap.length ? `✋ ${ap.length} بدها موافقتك` : ''}${ap.length && rv.length ? ' · ' : ''}${rv.length ? `👀 ${rv.length} جاهزة تشوفها` : ''}${!ap.length && !rv.length ? 'ما في إشي بستناك' : ''}</small></div><button class="btn sm x" id="dx">✕</button>`;
  $('#dx').onclick = closeDrawer;
  const sec = (title, list, extra = '', open = true) => list.length ? `<div class="sec">${open ? `<h3>${title} <small class="m">(${list.length})</small></h3>${extra}${list.map(taskCard).join('')}` : `<details><summary><b>${title}</b> <small class="m">(${list.length})</small></summary>${list.map(taskCard).join('')}</details>`}</div>` : '';
  const kidsOf = id => all.filter(k => k.parent_id === id);
  const parentRow = t => { const ks = kidsOf(t.id), d = ks.filter(k => ['done', 'rejected'].includes(k.status)).length;
    return `<div class="box"><div class="row" style="justify-content:space-between"><b>👑 ${esc(t.title)}</b><small class="m">#${t.id} · ${d}/${ks.length} خلصت · ${ago(t.created_at)}</small></div>
      ${t.result ? `<details><summary class="m" style="cursor:pointer">خطة سامي</summary><p style="margin:6px 0 0;white-space:pre-wrap">${esc(t.result)}</p></details>` : ''}
      ${ks.length ? `<div class="m" style="font-size:13px;margin-top:4px">${ks.map(k => `${esc(byId(k.sid)?.emoji || '🙂')} ${esc(byId(k.sid)?.name || k.sid)}: ${esc((TS[k.status] || [k.status])[0])}`).join(' · ')}</div>` : ''}</div>`; };
  const html = (S.admin ? managerBox() : '')
    + (launches.length ? `<div class="sec"><h3>🚀 منتجات جديدة</h3>${launches.map(t => { const ks = kidsOf(t.id);
        return `<div class="box" style="border-color:#fdba74"><div class="row" style="justify-content:space-between"><b>${esc(t.title)}</b><small class="m">#${t.id} · ${ago(t.created_at)}</small></div>
          <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">${ks.map(k => `<span class="pill ${(TS[k.status] || ['', ''])[1]}" title="${esc((TS[k.status] || [k.status])[0])}">${esc(k.title)} ${k.status === 'done' || k.status === 'review' ? '✓' : k.status === 'approval' ? '✋' : k.status === 'error' ? '⚠️' : '⏳'}</span>`).join('')}</div></div>`; }).join('')}<small class="m">كل خطوة بتلاقيها تحت بمكانها (جاهزة / بدها موافقتك).</small></div>` : '')
    + sec('✋ بدها موافقتك', ap)
    + sec('👀 جاهزة تشوفها', rv, S.admin && rv.length > 1 ? `<button class="btn sm" id="bulkDone" style="margin-bottom:6px">✅ خلّص كل الجاهزة (${rv.length})</button><small class="m"> اللي ما بتراجعه خلال 3 أيام بيتأرشف لحاله.</small>` : '')
    + sec('⏳ عم يشتغلوا', dg)
    + sec('⚠️ ما زبطت', er)
    + (parents.length ? `<div class="sec"><details><summary><b>👑 مهام سامي</b> <small class="m">(${parents.length})</small></summary>${parents.slice(0, 15).map(parentRow).join('')}</details></div>` : '')
    + sec('✅ خلصت', dn, '', false)
    + (!all.length ? '<p class="m sec">لسا ما في مهام. اكتب مهمة فوق.</p>' : '');
  const db = $('#db');
  if (db.dataset.board === html) { pollVideos(all); return schedBoard(all); }   // ما تغيّر إشي: ما بنرسم (الفيديو ما بيوقف)
  const tv = $('#taskIn')?.value || '';
  db.innerHTML = html; db.dataset.board = html; if (tv && $('#taskIn')) $('#taskIn').value = tv;
  if (S.admin) bindManagerHr({id: 'manager'});
  $('#bulkDone') && ($('#bulkDone').onclick = async () => {
    if (!confirm(`أخلّص ${rv.length} مهمة جاهزة؟ (المهام اللي بدها موافقة ما بتتأثر)`)) return;
    $('#bulkDone').disabled = true;
    for (const t of rv) { try { await rpc('office_task_set', {tid: t.id, st: 'done'}); } catch { /* */ } }
    toast('✅ خلصوا'); delete db.dataset.board; paintBoard();
  });
  pollVideos(all);
  schedBoard(all);
}
function schedBoard(all) {
  clearTimeout(S.bT);
  if (all.some(t => ['doing', 'todo'].includes(t.status))) S.bT = setTimeout(() => { if (S.sel === '__board') keepDrawer(paintBoard); }, 6000);
}

/* ================= 🗣 غرفة الاجتماعات ================= */
$('#bMeet').addEventListener('click', () => openMeet());
function deskSaved() { try { return JSON.parse(localStorage.getItem('office_desks') || '{}') || {}; } catch { return {}; } }
$('#bArr').addEventListener('click', () => {
  S.arrange = !S.arrange; $('#bArr').classList.toggle('on', S.arrange);
  $('#bArr').textContent = S.arrange ? '✅ خلصت ترتيب' : '✋ رتّب المكاتب';
  toast(S.arrange ? 'اسحب أي مكتب وحطه وين ما بدك. لما تخلص اكبس «خلصت ترتيب».' : 'انحفظ ترتيب المكاتب');
});
// 💬 فقاعة كلام فوق الموظف (أو فوق مكتب وليد)
function say(sid, text, me = false) {
  const a = sid && avatars[sid]; const host = a ? a.g : null;
  const d = document.createElement('div'); d.className = 'say' + (me ? ' me' : ''); d.textContent = String(text).replace(/\*\*/g, '').slice(0, 260) + (String(text).length > 260 ? '…' : '');
  const o = new CSS2DObject(d);
  if (host) { o.position.set(0, 3.2, 0.9); host.add(o); } else { o.position.set(0, 4, 0); scene.add(o); }
  setTimeout(() => { o.element.remove(); o.parent?.remove(o); }, Math.min(16000, 5000 + String(text).length * 60));
}
// 🎙 احكي بالمكتب: بتسجّل، الكلام بيتحوّل نص، وبيروح للموظف اللي ذكرت اسمه (أو للمدير)
let micRec = null;
$('#bMic').addEventListener('click', async () => {
  const b = $('#bMic');
  if (micRec) { micRec.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio: true});
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
    const mr = new MediaRecorder(stream, type ? {mimeType: type} : {}), chunks = []; let sec = 0;
    const tm = setInterval(() => { sec++; b.textContent = `⏹ وقّف (${sec} ث)`; if (sec >= 55) mr.stop(); }, 1000);
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      clearInterval(tm); stream.getTracks().forEach(t => t.stop()); micRec = null; b.classList.remove('rec'); b.textContent = '⏳ عم يسمعك…';
      try {
        const blob = new Blob(chunks, {type: mr.mimeType || 'audio/webm'});
        const audio = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(blob); });
        S.busy = true;
        const r = await invoke({action: 'office_voice', audio});
        say(null, '👑 ' + r.text, true);
        for (const x of r.replies || []) { say(x.sid, x.reply); }
        if (S.sel && (r.replies || []).some(x => x.sid === S.sel)) { const p = (S.ov?.staff || []).find(q => q.id === S.sel); if (p) loadChat(p); }
        toast(`🎙 «${r.text.slice(0, 80)}» ← ${(r.replies || []).map(x => x.name).join('، ') || 'ما حدا'}`);
      } catch (x) { toast(x.message, true); }
      finally { S.busy = false; b.textContent = '🎙 احكي'; }
    };
    mr.start(); micRec = mr; b.classList.add('rec'); b.textContent = '⏹ وقّف (0 ث)';
  } catch (x) { toast('ما قدرت أفتح المايك: ' + x.message, true); }
});
async function loadMeets() { const {data} = await sb.from('office_meetings').select('*').order('id', {ascending: false}).limit(15); S.meets = data || []; }
async function openMeet(id) {
  if (!S.admin) return toast('الاجتماعات للمدير بس', true);
  S.sel = '__meet'; stopTour(); $('#drawer').classList.add('open');
  const mt = desksG.parent && world.children.find(g => g.userData.sid === '__meet');
  if (mt) { const w = new THREE.Vector3(); mt.getWorldPosition(w); camGoal = {tgt: w.clone().add(new THREE.Vector3(0, 1, 0)), pos: w.clone().add(new THREE.Vector3(-6, 7, 8))}; }
  await loadMeets();
  S.mSel = id || (S.meets[0]?.status === 'running' ? S.meets[0].id : S.mSel);
  paintMeet();
}
function paintMeet() {
  if (S.sel !== '__meet') return;
  const staff = (S.ov?.staff || []).filter(p => p.active && p.id !== 'manager');
  const running = S.meets.find(m => m.status === 'running' && Date.now() - Date.parse(m.created_at) < 15 * 60e3);
  const cur = S.meets.find(m => m.id === S.mSel);
  const mgr = (S.ov?.staff || []).find(p => p.id === 'manager');
  $('#dh').innerHTML = `<div class="av" style="background:#0f172a">🗣</div><div><h2>غرفة الاجتماعات</h2><small class="m">احكي للفريق بفويس أو كتابة، وبيتناقشوا و${esc(mgr?.name || 'المدير')} بيلخّص ويوزّع</small></div><button class="btn sm x" id="dx">✕</button>`;
  $('#dx').onclick = closeDrawer;
  $('#db').innerHTML = `${running ? '' : `<div class="box"><h3>اجتماع جديد</h3>
      <textarea id="mText" placeholder="شو بدك تحكي للفريق؟ (أو سجّل فويس)"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn sm" id="mRec">🎙 سجّل فويس</button><small class="m" id="mRecS"></small></div>
      <div class="sec"><b style="font-size:13.5px">مين يحضر؟</b> <small class="m">(${esc(mgr?.name || 'المدير')} دايماً موجود)</small>
        <div class="row" style="margin-top:6px">${staff.map(p => `<label class="row" style="gap:3px;font-size:13.5px"><input type="checkbox" class="mAtt" value="${esc(p.id)}" checked> ${esc(p.emoji || '')} ${esc(p.name)}</label>`).join('')}</div>
        <small class="m">لينا (المبيعات) بتضل ترد على الزباين عادي وهي بالاجتماع: الاجتماع شغل منفصل وما بيأثر على ردودها.</small></div>
      <button class="btn pri sec" id="mGo">ابدأ الاجتماع</button></div>`}
    ${cur ? `<div id="mView">${meetView(cur)}</div>` : ''}
    <div class="box"><h3>الاجتماعات السابقة</h3><div class="hist">${S.meets.map(m => `<div class="h ${m.id === S.mSel ? 'sel' : ''}" data-meet="${m.id}">
      <span class="pill ${m.status === 'done' ? 'p-on' : m.status === 'error' ? 'p-off' : 'p-pl'}">${m.status === 'done' ? 'خلص' : m.status === 'error' ? 'خطأ' : 'شغّال'}</span>
      <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(String(m.topic || '🎙 فويس').slice(0, 60))}</span><small class="m">${ago(m.created_at)}${m.cost ? ' · $' + n2(m.cost) : ''}</small></div>`).join('') || '<p class="m">لسا ما في اجتماعات.</p>'}</div></div>`;
  if (!running) {
    $('#mRec').onclick = toggleRec;
    $('#mGo').onclick = startMeet;
  } else startMPoll(running.id);
}
const byId = id => (S.ov?.staff || []).find(p => p.id === id);
// الموديل أحياناً بيرجّع القائمة نص بدل قائمة: بنقبل الاثنين
const arr = v => Array.isArray(v) ? v : v == null || v === '' ? [] : typeof v === 'string' ? (() => { try { const j = JSON.parse(v); if (Array.isArray(j)) return j; } catch { /* */ } return v.split(/\n+|(?:^|\s)[•\-]\s+/).map(x => x.trim()).filter(Boolean); })() : [v];
function meetView(m) {
  const bub = x => { const p = x.sid === 'owner' ? {emoji: '👑', color: '#b45309', name: 'وليد'} : byId(x.sid) || {emoji: '🙂', color: '#64748b', name: x.name};
    return `<div class="bub ${x.sid === 'owner' ? 'owner' : ''}"><div class="av2" style="background:${esc(p.color)}">${esc(p.emoji || '')}</div><div class="tx"><b>${esc(x.name)}</b>${esc(x.text)}${x.sid !== 'owner' && m.status === 'done' ? `<div style="margin-top:4px">${rateBtns(x.sid, 'meeting', m.id, 'بالاجتماع')}</div>` : ''}</div></div>`; };
  const s0 = m.summary || {}, s = {decisions: arr(s0.decisions), tasks: arr(s0.tasks).filter(t => t && typeof t === 'object'), approvals: arr(s0.approvals)};
  return `<div class="box"><h3>${m.status === 'running' ? '<span class="dot run"></span> الاجتماع شغّال' : 'الاجتماع'} <small class="m">${ago(m.created_at)}</small></h3>
    ${arr(m.messages).filter(x => x && typeof x === 'object').map(bub).join('') || `<div class="bub owner"><div class="av2" style="background:#b45309">👑</div><div class="tx"><b>وليد</b>${esc(m.topic || '🎙 …')}</div></div>`}
    ${m.status === 'running' ? `<p class="m"><span class="dot run"></span> ${esc(m.progress || '…')}</p>` : ''}
    ${m.status === 'error' ? `<p style="color:var(--bad)">ما زبط: ${esc(m.error || '')}</p>` : ''}
    ${s.decisions?.length ? `<div class="box"><h3>✅ القرارات</h3><ul>${s.decisions.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${s.tasks?.length ? `<div class="box"><h3>📋 المهام</h3><ul>${s.tasks.map(t => `<li><b>${esc(byId(t.who)?.name || t.who)}:</b> ${esc(t.task)}</li>`).join('')}</ul></div>` : ''}
    ${s.approvals?.length ? `<div class="box" style="border-color:#fcd34d;background:#fffbeb"><h3>✋ بدها موافقتك</h3><ul>${s.approvals.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}</div>`;
}
document.addEventListener('click', e => { const m = e.target.closest('[data-meet]'); if (m) { S.mSel = Number(m.dataset.meet); paintMeet(); requestAnimationFrame(() => $('#mView')?.scrollIntoView({behavior: 'smooth', block: 'start'})); } });   // الاجتماع بينفتح فوق: بننقلك لعنده
// 🎙 تسجيل الفويس (لحد دقيقتين)
async function toggleRec() {
  if (S.rec) return stopRec(true);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio: true});
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
    const mr = new MediaRecorder(stream, type ? {mimeType: type} : {}), chunks = [];
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); if (S.recKeep) { S.audio = new Blob(chunks, {type: mr.mimeType || 'audio/webm'}); const b = $('#mRecS'); if (b) b.textContent = `✅ فويس جاهز (${S.recSec} ث) — اكبس «ابدأ الاجتماع»`; } };
    S.rec = mr; S.recSec = 0; S.recKeep = false; S.audio = null; mr.start();
    $('#mRec').classList.add('rec'); $('#mRec').textContent = '⏹ وقّف التسجيل';
    S.recT = setInterval(() => { S.recSec++; const b = $('#mRecS'); if (b) b.textContent = `عم يسجّل… ${S.recSec} ث`; if (S.recSec >= 120) stopRec(true); }, 1000);
  } catch { toast('ما قدرت أفتح المايك: اسمح للمتصفح يستعمله', true); }
}
function stopRec(keep) {
  if (!S.rec) return;
  clearInterval(S.recT); S.recKeep = !!keep; try { S.rec.stop(); } catch { /* */ } S.rec = null;
  const b = $('#mRec'); if (b) { b.classList.remove('rec'); b.textContent = '🎙 سجّل من جديد'; }
}
const toDataUri = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(blob); });
async function startMeet() {
  if (S.rec) stopRec(true);
  await new Promise(r => setTimeout(r, 300));
  const text = $('#mText').value.trim();
  if (!text && !S.audio) return toast('اكتب شو بدك تحكي أو سجّل فويس', true);
  const attendees = [...document.querySelectorAll('.mAtt:checked')].map(x => x.value);
  $('#mGo').disabled = true; $('#mGo').textContent = 'عم يبلّش…';
  try {
    const audio = S.audio ? (await toDataUri(S.audio)).replace(/^data:audio\/webm;codecs=opus/, 'data:audio/webm') : '';
    const r = await invoke({action: 'office_meeting', text, audio, attendees});
    S.audio = null; S.mSel = r.id; toast('🗣 الفريق داخل للاجتماع…');
    await refresh(); await loadMeets(); paintMeet(); startMPoll(r.id);
  } catch (x) { toast(x.message, true); $('#mGo').disabled = false; $('#mGo').textContent = 'ابدأ الاجتماع'; }
}
function startMPoll(id) {
  if (S.mPoll) return;
  S.mPoll = setInterval(async () => {
    const {data} = await sb.from('office_meetings').select('*').eq('id', id).single();
    if (data) { const i = S.meets.findIndex(m => m.id === id); if (i >= 0) S.meets[i] = data; else S.meets.unshift(data); if (S.sel === '__meet' && S.mSel === id) paintMeet(); }
    if (!data || data.status !== 'running') { clearInterval(S.mPoll); S.mPoll = null; await refresh(); if (data?.status === 'done') toast('✅ الاجتماع خلص، شوف القرارات والمهام'); }
  }, 2500);
}

/* ================= مكتب مازن: تقارير الإعلانات ================= */
const V = {scale: '🚀 ارفع الميزانية', keep: '✅ خليه', watch: '👀 استنى وراقب', fix: '🔧 صلّحه', pause: '⏸ وقّفه مؤقتاً', kill: '⛔ طفّيه نهائياً'};
const PER = {'1d': 'أمس', '3d': 'آخر 3 أيام', '7d': 'آخر أسبوع', '10d': 'آخر 10 أيام', '30d': 'آخر شهر', custom: 'فترة مخصصة'};
async function loadReports() {
  const {data} = await sb.from('office_reports').select('id,period,d_from,d_to,status,progress,created_at,created_by,auto,cost,error').eq('agent', 'ads').order('id', {ascending: false}).limit(30);
  S.reports = data || [];
}
async function paintAds() {
  const el = $('#adsbox'); if (!el) return;
  let sch = {};
  try { const {data} = await sb.from('bot_settings').select('office_ads_daily,office_ads_3d,office_ads_weekly').eq('id', 1).single(); sch = data || {}; } catch { /* */ }
  const running = S.reports.find(r => r.status === 'running' && Date.now() - Date.parse(r.created_at) < 15 * 60e3);
  const off = !(S.ov.staff.find(x => x.id === 'ads')?.active);
  el.innerHTML = `<div class="box"><h3>📊 اطلب تقرير</h3><p class="m" style="margin:0 0 8px">بيشوف كل إعلان (الصورة أو الفيديو والنص والأرقام) وبيقارن مع مبيعاتك الحقيقية. <b>قراءة بس.</b></p>
    <div class="row">${Object.entries(PER).filter(([k]) => k !== 'custom').map(([k, t]) => `<button class="btn sm" data-run="${k}" ${running || off ? 'disabled' : ''}>${t}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><input type="date" id="cf" max="${today()}"> → <input type="date" id="ct" max="${today()}"><button class="btn pri sm" data-run="custom" ${running || off ? 'disabled' : ''}>حلّل</button></div>
    <div class="row" style="margin-top:8px"><small><b>تلقائي 10 الصبح:</b></small>
      <label><input type="checkbox" data-sch="d" ${sch.office_ads_daily ? 'checked' : ''}> يومي</label><label><input type="checkbox" data-sch="3" ${sch.office_ads_3d ? 'checked' : ''}> كل 3 أيام</label><label><input type="checkbox" data-sch="w" ${sch.office_ads_weekly ? 'checked' : ''}> أسبوعي</label></div>
    ${running ? `<p id="runbox"><span class="dot run"></span> <b>عم يحلل…</b> ${esc(running.progress || '')}</p>` : ''}${off ? '<p class="m">مازن موقف. شغّله من فوق.</p>' : ''}</div>
    <div class="box"><h3>التقارير</h3><div class="hist">${S.reports.map(r => `<div class="h ${S.rep?.id === r.id ? 'sel' : ''}" data-open="${r.id}">
      <b>${esc(PER[r.period] || r.period)}</b><span class="m">${r.d_from === r.d_to ? r.d_from : `${r.d_from} → ${r.d_to}`}</span>
      <span class="pill ${r.status === 'done' ? 'p-on' : r.status === 'error' ? 'p-off' : 'p-pl'}">${r.status === 'done' ? 'جاهز' : r.status === 'error' ? 'خطأ' : 'عم يحلل'}</span>
      <small class="m">${r.auto ? '🕘 تلقائي' : esc(r.created_by || '')} · ${ago(r.created_at)}${r.cost ? ` · $${n2(r.cost)}` : ''}</small></div>`).join('') || '<p class="m">لسا ما في تقارير.</p>'}</div></div><div id="rep"></div>`;
  if (running) startPoll(running.id);
  if (S.rep) paintReport();
}
document.addEventListener('click', async e => {
  const r = e.target.closest('[data-run]'); if (r) return run(r.dataset.run);
  const o = e.target.closest('[data-open]'); if (o) return openRep(Number(o.dataset.open));
  const f = e.target.closest('[data-vf]'); if (f) { S.vf = S.vf === f.dataset.vf ? '' : f.dataset.vf; return paintReport(); }
});
document.addEventListener('change', async e => {
  if (e.target.dataset.sch === undefined) return;
  const g = k => document.querySelector(`[data-sch="${k}"]`).checked;
  try { await rpc('office_ads_schedule', {daily: g('d'), d3: g('3'), weekly: g('w')}); toast('انحفظ جدول التقارير'); } catch (x) { toast(x.message, true); }
});
async function run(p) {
  const body = {action: 'ads_expert', period: p};
  if (p === 'custom') { body.from = $('#cf').value; body.to = $('#ct').value; if (!body.from || !body.to) return toast('اختار التاريخين', true); }
  try { const r = await invoke(body); toast('مازن بلّش يحلل… دقيقة لـ 3 دقايق'); await loadReports(); await refresh(); paintDrawer(); startPoll(r.id); } catch (x) { toast(x.message, true); }
}
function startPoll(id) {
  if (S.poll) return;
  S.poll = setInterval(async () => {
    const {data} = await sb.from('office_reports').select('id,status,progress,error').eq('id', id).single();
    if (!data || data.status !== 'running') {
      clearInterval(S.poll); S.poll = null; await loadReports(); await refresh();
      if (data?.status === 'done') { toast('✅ تقرير مازن جاهز'); if (S.sel === 'ads') await openRep(id); } else toast('ما زبط التقرير: ' + (data?.error || ''), true);
      return;
    }
    const b = $('#runbox'); if (b) b.innerHTML = `<span class="dot run"></span> <b>عم يحلل…</b> ${esc(data.progress || '')}`;
  }, 4000);
}
async function openRep(id) {
  const {data, error} = await sb.from('office_reports').select('*').eq('id', id).single();
  if (error) return toast(error.message, true);
  S.rep = data; S.vf = ''; await paintAds();
  $('#rep')?.scrollIntoView({behavior: 'smooth'});
}
const trend = (a, b, lowGood) => { if (a == null || b == null || !b) return ''; const d = (a - b) / b * 100; if (Math.abs(d) < 5) return ''; const good = lowGood ? d < 0 : d > 0; return ` <span class="${good ? 'up' : 'dn'}">${d > 0 ? '▲' : '▼'}${Math.round(Math.abs(d))}%</span>`; };
function paintReport() {
  const r = S.rep, el = $('#rep'); if (!r || !el) return;
  if (r.status === 'error') { el.innerHTML = `<div class="box"><h3>التقرير ما زبط</h3><p>${esc(r.error || '')}</p></div>`; return; }
  if (r.status !== 'done') { el.innerHTML = ''; return; }
  const s = r.summary || {}, t = r.totals || {}, ads = r.ads || [];
  const cnt = k => ads.filter(a => a.verdict === k).length, list = ads.filter(a => !S.vf || a.verdict === S.vf);
  el.innerHTML = `<div class="box"><h3>${esc(PER[r.period] || '')}: ${r.d_from === r.d_to ? r.d_from : `${r.d_from} → ${r.d_to}`}</h3>
    ${s.headline ? `<p style="font-weight:700;margin:2px 0 8px">${esc(s.headline)}</p>` : ''}<div class="row" style="margin-bottom:8px"><small class="m">قيّم التقرير كله:</small>${rateBtns('ads', 'report', r.id, 'التقرير')}</div>
    <div class="kpis"><div class="kpi"><b>$${n2(t.spend)}</b><span>الصرف</span></div><div class="kpi"><b>${t.orders ?? '—'}</b><span>طلبات</span></div>
      <div class="kpi"><b>${t.cpa != null ? n2(t.cpa) + ' د' : '—'}</b><span>كلفة الطلب</span></div><div class="kpi"><b style="color:${(t.profit ?? 0) >= 0 ? 'var(--good)' : 'var(--bad)'}">${n2(t.profit)} د</b><span>الربح الحقيقي</span></div></div></div>
    ${s.overview ? `<div class="box"><h3>📋 شو صار</h3>${esc(s.overview)}</div>` : ''}
    ${arr(s.today).length ? `<div class="box"><h3>✅ اعمل هلأ</h3><ul>${arr(s.today).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${s.budget ? `<div class="box"><h3>💸 وين راحت المصاري</h3>${esc(s.budget)}</div>` : ''}
    ${arr(s.campaigns).filter(c => c && typeof c === 'object').length ? `<div class="box"><h3>📁 الحملات</h3><ul>${arr(s.campaigns).filter(c => c && typeof c === 'object').map(c => `<li><b>${esc(c.name)}:</b> ${esc(c.note)}</li>`).join('')}</ul></div>` : ''}
    ${arr(s.lessons).length ? `<div class="box"><h3>🧠 الدروس</h3><ul>${arr(s.lessons).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    <h3 class="sec">الإعلانات (${ads.length})</h3>
    <div class="row" style="margin-bottom:8px">${Object.keys(V).map(k => cnt(k) ? `<button class="btn sm ${S.vf === k ? 'on' : ''}" data-vf="${k}">${V[k]} (${cnt(k)})</button>` : '').join('')}</div>
    <div class="ads">${list.map(adCard).join('')}</div>`;
}
function adCard(a) {
  const m = a.m || {}, p = a.pm;
  return `<div class="ad b-${esc(a.verdict || 'watch')}">
    ${a.thumb ? `<img src="${esc(a.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.outerHTML='<div class=noimg>${a.video ? '🎬' : '🖼'}</div>'">` : `<div class="noimg">${a.light ? 'أرقام' : '—'}</div>`}
    <div><div class="row"><span class="pill v-${esc(a.verdict || 'watch')}">${V[a.verdict] || ''}</span>${a.score ? `<b>${n2(a.score)}/10</b>` : ''}</div>
      <h4>${esc(a.name)}</h4><small class="m">${esc(a.campaign || '')}${a.product ? ' · ' + esc(a.product) : ''}</small>
      ${a.headline ? `<div class="hl">${esc(a.headline)}</div>` : ''}
      <div class="mt"><span>صرف <b>$${n2(m.spend)}</b>${trend(m.spend, p?.spend)}</span><span>CTR <b>${n2(m.ctr)}%</b>${trend(m.ctr, p?.ctr)}</span><span>CPM <b>$${n2(m.cpm)}</b>${trend(m.cpm, p?.cpm, true)}</span>
        <span>تكرار <b>${n2(m.freq)}</b></span><span>رسائل <b>${m.msgs ?? '—'}</b></span>${m.hook != null ? `<span>hook <b>${n2(m.hook)}%</b></span>` : ''}
        <span>طلبات <b>${a.orders ?? 0}</b></span><span>الربح <b style="color:${(a.profit ?? 0) >= 0 ? 'var(--good)' : 'var(--bad)'}">${n2(a.profit)} د</b></span></div>
      ${arr(a.why).length ? `<ul>${arr(a.why).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${a.creative ? `<div style="font-size:13.5px"><b>🎨</b> ${esc(a.creative)}</div>` : ''}
      ${arr(a.fixes).length ? `<ul>${arr(a.fixes).map(x => `<li>🔧 ${esc(x)}</li>`).join('')}</ul>` : ''}
      <div style="margin-top:4px">${rateBtns('ads', 'report', S.rep?.id || '', 'تقييمه لإعلان «' + String(a.name || '').slice(0, 40).replace(/[|]/g, ' ') + '»')}</div></div></div>`;
}
boot();

/* ↔️ عرض لوحة الموظف: اسحب طرفها، أو ⛶ لتكبيرها */
(() => {
  const d = document.getElementById('drawer'); if (!d) return;
  try { const w = Number(localStorage.getItem('office_dw')); if (w) d.style.width = Math.min(w, innerWidth) + 'px'; } catch { /* */ }
  const h = document.createElement('div'); h.className = 'dgrip'; h.title = 'اسحب لتكبير أو تصغير'; d.appendChild(h);
  h.addEventListener('pointerdown', e => {
    e.preventDefault(); h.setPointerCapture(e.pointerId); d.style.transition = 'none';
    const mv = ev => { d.style.width = Math.max(340, Math.min(innerWidth, innerWidth - ev.clientX)) + 'px'; };
    const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); d.style.transition = ''; try { localStorage.setItem('office_dw', parseInt(d.style.width)); } catch { /* */ } };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
  });
  const dh = document.getElementById('dh');
  new MutationObserver(() => {
    if (!dh.querySelector('.dwide')) { const b = document.createElement('button'); b.className = 'btn sm dwide'; b.textContent = '⛶'; b.title = 'كبّر / صغّر';
      b.onclick = () => { const big = parseInt(d.style.width || 460) < innerWidth * 0.8; d.style.width = (big ? Math.round(innerWidth * 0.92) : 460) + 'px'; try { localStorage.setItem('office_dw', parseInt(d.style.width)); } catch { /* */ } };
      dh.insertBefore(b, dh.querySelector('.x')); }
  }).observe(dh, { childList: true });
})();
