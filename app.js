import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// ===== 設定 =====
const CATEGORIES = {
  expense: ['外食飲料', '主食', '嘴饞', '日用品', '娛樂', '交通費', '房租水電', '通訊費', '醫療', '保險稅金', '服飾', '學習', '其他'],
  income: ['薪水', '打工', '獎學金', '其他'],
};
// ===== 幣別 =====
// 之後要加台幣：在 ENABLED_CURRENCIES 加上 'TWD' 就會出現幣別選單
const CURRENCIES = {
  JPY: { label: '日圓', symbol: '¥', decimals: 0 },
  TWD: { label: '台幣', symbol: 'NT$', decimals: 0 },
  USD: { label: '美元', symbol: 'US$', decimals: 2 },
};
const ENABLED_CURRENCIES = ['JPY'];
const DEFAULT_CURRENCY = 'JPY';
const MULTI = ENABLED_CURRENCIES.length > 1;

const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;
const TABLE = 'transactions';

let sb = null;
if (!DEMO) {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

// ===== 狀態 =====
const state = {
  userId: null,
  items: new Map(),   // id -> row（本機快取）
  queue: [],          // 待上傳的操作 [{op:'upsert', row} | {op:'delete', id}]
  month: firstOfMonth(new Date()),
  currency: DEFAULT_CURRENCY,   // 目前顯示的幣別（統計依幣別分開算）
  flushing: false,
  editing: null,      // 正在編輯的 row
  form: { type: 'expense', category: CATEGORIES.expense[0], currency: DEFAULT_CURRENCY },
  channel: null,
};

const $ = (id) => document.getElementById(id);
const curOf = (r) => r.currency || DEFAULT_CURRENCY;
function money(n, cur = state.currency) {
  const c = CURRENCIES[cur] || { symbol: cur + ' ', decimals: 2 };
  const sign = n < 0 ? '-' : '';
  return sign + c.symbol + Math.abs(n).toLocaleString('ja-JP', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals });
}

// ===== 日期工具 =====
function firstOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function monthRange(m) {
  const end = new Date(m.getFullYear(), m.getMonth() + 1, 0);
  return [ymd(m), ymd(end)];
}

// ===== 本機儲存（localStorage）=====
const key = (name) => `wmm.${state.userId}.${name}`;
function saveLocal() {
  try {
    localStorage.setItem(key('items'), JSON.stringify([...state.items.values()]));
    localStorage.setItem(key('queue'), JSON.stringify(state.queue));
  } catch (e) { console.warn('localStorage 寫入失敗', e); }
}
function loadLocal() {
  try {
    const items = JSON.parse(localStorage.getItem(key('items')) || '[]');
    state.items = new Map(items.map((r) => [r.id, r]));
    state.queue = JSON.parse(localStorage.getItem(key('queue')) || '[]');
  } catch { state.items = new Map(); state.queue = []; }
}
const pendingIds = () => new Set(state.queue.map((q) => q.op === 'delete' ? q.id : q.row.id));

// ===== 同步 =====
function enqueue(op) {
  if (op.op === 'upsert') state.items.set(op.row.id, op.row);
  else state.items.delete(op.id);
  if (!DEMO) state.queue.push(op);
  saveLocal();
  render();
  flush();
}

// 把待上傳的操作依序送到 Supabase；網路失敗就停下，之後再試
async function flush() {
  if (DEMO || state.flushing || !navigator.onLine || !state.queue.length) { updateStatus(); return; }
  state.flushing = true;
  updateStatus();
  try {
    // 離線時用上次帳號開啟的話，連上網後要確認還有登入，不然資料會被 RLS 擋掉
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { state.needLogin = true; return; }
    state.needLogin = false;
    while (state.queue.length) {
      const q = state.queue[0];
      const { error } = q.op === 'upsert'
        ? await sb.from(TABLE).upsert(q.row)
        : await sb.from(TABLE).delete().eq('id', q.id);
      if (error) {
        if (error.code) {           // 資料庫拒絕（不是網路問題）→ 丟掉，避免卡住
          console.error('同步被拒絕', error, q);
          alert('有一筆資料同步失敗：' + error.message);
        } else {
          break;                    // 網路問題 → 稍後重試
        }
      }
      state.queue.shift();
      saveLocal();
    }
  } catch (e) {
    console.warn('同步中斷，稍後重試', e);
  } finally {
    state.flushing = false;
    render();
  }
}

// 從雲端抓這個月的資料，和本機快取合併
async function fetchMonth() {
  if (DEMO || !navigator.onLine) return;
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;   // 沒登入時 RLS 會回傳空資料，不能拿來覆蓋本機
  const [from, to] = monthRange(state.month);
  const { data, error } = await sb.from(TABLE).select('*')
    .gte('date', from).lte('date', to).order('date', { ascending: false });
  if (error) { console.warn('讀取失敗', error); return; }
  const pending = pendingIds();
  const serverIds = new Set(data.map((r) => r.id));
  for (const r of state.items.values()) {   // 雲端已刪除的 → 本機也刪
    if (r.date >= from && r.date <= to && !serverIds.has(r.id) && !pending.has(r.id)) state.items.delete(r.id);
  }
  for (const r of data) if (!pending.has(r.id)) state.items.set(r.id, r);
  saveLocal();
  render();
}

// 即時同步：另一台裝置改了資料，這邊馬上更新
function subscribe() {
  if (DEMO || state.channel) return;
  state.channel = sb.channel('tx-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: TABLE }, (p) => {
      const pending = pendingIds();
      if (p.eventType === 'DELETE') {
        if (p.old?.id && !pending.has(p.old.id)) state.items.delete(p.old.id);
      } else if (p.new?.id && !pending.has(p.new.id)) {
        state.items.set(p.new.id, p.new);
      }
      saveLocal();
      render();
    })
    .subscribe();
}

function updateStatus() {
  const el = $('status');
  el.classList.remove('warn');
  if (DEMO) { el.textContent = '試用模式（只存本機）'; return; }
  const n = state.queue.length;
  if (state.needLogin) { el.textContent = '請重新登入才能同步'; el.classList.add('warn'); }
  else if (!navigator.onLine) { el.textContent = n ? `離線・${n} 筆待同步` : '離線'; el.classList.add('warn'); }
  else if (n) el.textContent = state.flushing ? '同步中…' : `${n} 筆待同步`;
  else el.textContent = '已同步';
}

// ===== 畫面 =====
function render() {
  updateStatus();
  if (!state.userId) return;
  const m = state.month;
  $('monthLabel').textContent = `${m.getFullYear()} 年 ${m.getMonth() + 1} 月`;
  const [from, to] = monthRange(m);
  const rows = [...state.items.values()]
    .filter((r) => r.date >= from && r.date <= to && curOf(r) === state.currency)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created_at || '').localeCompare(a.created_at || ''));

  let exp = 0, inc = 0;
  const byCat = {};
  for (const r of rows) {
    if (r.type === 'expense') { exp += r.amount; byCat[r.category] = (byCat[r.category] || 0) + r.amount; }
    else inc += r.amount;
  }
  $('sumExp').textContent = money(exp);
  $('sumInc').textContent = money(inc);
  $('sumBal').textContent = money(inc - exp);

  // 分類長條
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  $('catCard').classList.toggle('hidden', !cats.length);
  const bars = $('catBars');
  bars.replaceChildren(...cats.map(([c, v]) => {
    const row = document.createElement('div');
    row.className = 'bar-row';
    const name = document.createElement('span'); name.textContent = c;
    const bar = document.createElement('div'); bar.className = 'bar';
    const fill = document.createElement('i'); fill.style.width = `${(v / exp) * 100}%`; bar.append(fill);
    const val = document.createElement('span'); val.className = 'v'; val.textContent = money(v);
    row.append(name, bar, val);
    return row;
  }));

  // 明細（依日期分組）
  const list = $('list');
  if (!rows.length) {
    list.innerHTML = '<div class="empty">這個月還沒有紀錄<br>按右下角 ＋ 新增</div>';
    return;
  }
  const pending = pendingIds();
  const frag = document.createDocumentFragment();
  let curDate = null, dayBox = null;
  for (const r of rows) {
    if (r.date !== curDate) {
      curDate = r.date;
      const d = new Date(r.date + 'T00:00:00');
      const dayExp = rows.filter((x) => x.date === r.date && x.type === 'expense').reduce((s, x) => s + x.amount, 0);
      const h = document.createElement('div'); h.className = 'day';
      const l = document.createElement('span');
      l.textContent = `${d.getMonth() + 1}/${d.getDate()}（${'日一二三四五六'[d.getDay()]}）`;
      const rr = document.createElement('span'); rr.textContent = dayExp ? `支出 ${money(dayExp)}` : '';
      h.append(l, rr);
      frag.append(h);
      dayBox = document.createElement('div');
      frag.append(dayBox);
    }
    const it = document.createElement('div'); it.className = 'item';
    const cat = document.createElement('span'); cat.className = 'cat'; cat.textContent = r.category;
    const desc = document.createElement('div'); desc.className = 'desc';
    if (r.store) { const st = document.createElement('span'); st.className = 'store'; st.textContent = r.store; desc.append(st); }
    if (r.note) { const nt = document.createElement('span'); nt.className = 'note' + (r.store ? '' : ' only'); nt.textContent = r.note; desc.append(nt); }
    const amt = document.createElement('span');
    amt.className = 'amt ' + (r.type === 'expense' ? 'exp' : 'inc');
    amt.textContent = (r.type === 'expense' ? '-' : '+') + money(r.amount, curOf(r));
    it.append(cat, desc);
    if (pending.has(r.id)) { const p = document.createElement('span'); p.className = 'pending'; p.textContent = '待同步'; it.append(p); }
    it.append(amt);
    it.addEventListener('click', () => openForm(r));
    dayBox.append(it);
  }
  list.replaceChildren(frag);
}

// ===== 表單 =====
function setType(type) {
  state.form.type = type;
  if (!CATEGORIES[type].includes(state.form.category)) state.form.category = CATEGORIES[type][0];
  document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.type === type));
  $('storeLabel').textContent = type === 'income' ? '來源' : '店家';
  $('store').placeholder = type === 'income' ? '例：公司名' : '例：セブンイレブン';
  fillStoreList(type);
  const chips = $('chips');
  chips.replaceChildren(...CATEGORIES[type].map((c) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = c;
    b.classList.toggle('on', c === state.form.category);
    b.addEventListener('click', () => { state.form.category = c; setType(type); });
    return b;
  }));
}

function setCurrency(cur) {
  state.form.currency = cur;
  $('currency').value = cur;
  const d = CURRENCIES[cur].decimals;
  $('amount').inputMode = d ? 'decimal' : 'numeric';
  $('amountLabel').textContent = `金額（${CURRENCIES[cur].label}）`;
}

// 以前輸入過的店家（依使用次數排序），給自動提示用
function knownStores(type) {
  const stat = new Map();   // store -> { n, category, updated }
  for (const r of state.items.values()) {
    if (r.type !== type || !r.store) continue;
    const s = stat.get(r.store) || { n: 0, category: r.category, updated: '' };
    s.n++;
    if ((r.updated_at || '') >= s.updated) { s.updated = r.updated_at || ''; s.category = r.category; }
    stat.set(r.store, s);
  }
  return stat;
}
function fillStoreList(type) {
  const stat = knownStores(type);
  $('storeList').replaceChildren(...[...stat.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .map(([name]) => new Option('', name)));
}
// 選了以前用過的店家 → 自動帶入上次的分類
$('store').addEventListener('change', () => {
  if (state.editing) return;
  const s = knownStores(state.form.type).get($('store').value.trim());
  if (s && CATEGORIES[state.form.type].includes(s.category)) { state.form.category = s.category; setType(state.form.type); }
});

function openForm(row = null) {
  state.editing = row;
  state.form.category = row?.category || CATEGORIES[row?.type || 'expense'][0];
  setType(row?.type || 'expense');
  setCurrency(row ? curOf(row) : state.currency);
  $('amount').value = row?.amount ?? '';
  // 新增時：看的是這個月就預設今天，不是的話預設該月 1 號
  const today = new Date();
  const inMonth = today.getFullYear() === state.month.getFullYear() && today.getMonth() === state.month.getMonth();
  $('date').value = row?.date || (inMonth ? ymd(today) : ymd(state.month));
  $('note').value = row?.note || '';
  $('store').value = row?.store || '';
  $('formMsg').textContent = '';
  $('deleteBtn').classList.toggle('hidden', !row);
  $('sheetBg').classList.remove('hidden');
  setTimeout(() => $('store').focus(), 50);
}
function closeForm() { $('sheetBg').classList.add('hidden'); state.editing = null; }

$('txForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const d = CURRENCIES[state.form.currency].decimals;
  const raw = $('amount').value.replace(/[,，\s]/g, '').replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  const amount = Math.round(parseFloat(raw) * 10 ** d) / 10 ** d;
  if (!(amount > 0)) { $('formMsg').textContent = '請輸入金額'; return; }
  const now = new Date().toISOString();
  const row = {
    id: state.editing?.id || crypto.randomUUID(),
    user_id: state.userId,
    type: state.form.type,
    amount,
    currency: state.form.currency,
    category: state.form.category,
    store: $('store').value.trim() || null,
    note: $('note').value.trim() || null,
    date: $('date').value,
    created_at: state.editing?.created_at || now,
    updated_at: now,
  };
  enqueue({ op: 'upsert', row });
  closeForm();
});
$('deleteBtn').addEventListener('click', () => {
  if (state.editing && confirm('確定要刪除這筆嗎？')) { enqueue({ op: 'delete', id: state.editing.id }); closeForm(); }
});
$('cancelBtn').addEventListener('click', closeForm);
$('sheetBg').addEventListener('click', (e) => { if (e.target === $('sheetBg')) closeForm(); });
document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => setType(b.dataset.type)));
// 幣別選單（只有一種幣別時隱藏）
for (const id of ['currency', 'viewCurrency']) {
  $(id).replaceChildren(...ENABLED_CURRENCIES.map((c) => new Option(`${CURRENCIES[c].label} ${c}`, c)));
}
$('currencyField').classList.toggle('hidden', !MULTI);
$('viewCurrency').classList.toggle('hidden', !MULTI);
$('currency').addEventListener('change', (e) => setCurrency(e.target.value));
$('viewCurrency').addEventListener('change', (e) => { state.currency = e.target.value; render(); });

$('fab').addEventListener('click', () => openForm());

$('prevMonth').addEventListener('click', () => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1); render(); fetchMonth(); });
$('nextMonth').addEventListener('click', () => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1); render(); fetchMonth(); });

// ===== 登入／登出 =====
function showMain(userId) {
  state.userId = userId;
  localStorage.setItem('wmm.lastUser', userId);
  loadLocal();
  $('loginView').classList.add('hidden');
  $('mainView').classList.remove('hidden');
  $('fab').classList.remove('hidden');
  $('logoutBtn').classList.toggle('hidden', DEMO);
  render();
  flush().then(fetchMonth);
  subscribe();
}
function showLogin() {
  state.userId = null;
  $('mainView').classList.add('hidden');
  $('fab').classList.add('hidden');
  $('logoutBtn').classList.add('hidden');
  $('loginView').classList.remove('hidden');
  updateStatus();
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginMsg').textContent = '登入中…';
  const { data, error } = await sb.auth.signInWithPassword({ email: $('email').value, password: $('password').value });
  if (error) { $('loginMsg').textContent = '登入失敗：' + error.message; return; }
  $('loginMsg').textContent = '';
  showMain(data.user.id);
});

$('logoutBtn').addEventListener('click', async () => {
  if (state.queue.length && !confirm(`還有 ${state.queue.length} 筆沒同步，登出會遺失。確定登出？`)) return;
  localStorage.removeItem(key('items'));
  localStorage.removeItem(key('queue'));
  localStorage.removeItem('wmm.lastUser');
  if (state.channel) { sb.removeChannel(state.channel); state.channel = null; }
  await sb.auth.signOut();
  showLogin();
});

// 點「請重新登入」→ 回到登入畫面（待同步的資料留在本機，登入後會補傳）
$('status').addEventListener('click', () => { if (state.needLogin) { state.needLogin = false; showLogin(); } });

// 網路恢復 → 補傳＋重新抓資料
window.addEventListener('online', () => flush().then(fetchMonth));
window.addEventListener('offline', updateStatus);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.userId) flush().then(fetchMonth);
});

// ===== 白天／黑夜主題 =====
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  $('themeBtn').textContent = t === 'dark' ? '☀️' : '🌙';
  $('themeBtn').title = t === 'dark' ? '切換成白天' : '切換成黑夜';
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#161716' : '#2f6f5e';
}
applyTheme(document.documentElement.dataset.theme || 'light');
$('themeBtn').addEventListener('click', () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('wmm.theme', t); } catch {}
  applyTheme(t);
});

// ===== 啟動 =====
if (DEMO) {
  showMain('demo');
} else {
  const { data } = await sb.auth.getSession();
  const last = localStorage.getItem('wmm.lastUser');
  if (data.session) showMain(data.session.user.id);
  else if (!navigator.onLine && last) showMain(last);   // 離線時用上次的帳號先記
  else showLogin();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
