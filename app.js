/* Muhasebeci – arayüz mantığı */
'use strict';

// ================= yardımcılar =================
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const WD_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const WD_LONG = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const KIND_LABEL = { cash: 'Nakit / Kasa', meal: 'Yemek Kartı', gift: 'Hediye Çeki', credit: 'Kredi Kartı', debit: 'Banka Hesabı / Kartı', other: 'Diğer / Birikim' };
const KIND_ICON = { cash: '💵', meal: '🍴', gift: '🎁', credit: '💳', debit: '🏦', other: '🔖' };
const KIND_COLOR = { cash: '#22c55e', meal: '#f59e0b', gift: '#e11d74', credit: '#7c3aed', debit: '#0ea5e9', other: '#64748b' };

const moneyFmt = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyFmt0 = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 });
const money = (v) => moneyFmt.format(v || 0);
const money0 = (v) => moneyFmt0.format(Math.round(v || 0));
const pct = (v, d = 0) => '%' + (v || 0).toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const sum = (arr, f = (x) => x.amount) => arr.reduce((a, x) => a + f(x), 0);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => ymd(new Date());
const thisMonth = () => todayStr().slice(0, 7);
const monthAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const monthName = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const monthShort = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1].slice(0, 3)} ${String(y).slice(2)}`; };
const daysIn = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const weekdayIdx = (ds) => { const [y, m, d] = ds.split('-').map(Number); return (new Date(y, m - 1, d).getDay() + 6) % 7; };
const dayLabel = (ds) => { const [y, m, d] = ds.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}, ${WD_LONG[weekdayIdx(ds)]}`; };

function parseAmount(str) {
  let s = String(str || '').replace(/[\s₺]|TL/gi, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return Number(s);
}

function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'err' ? 5000 : 2600);
}

async function api(name, ...args) {
  try {
    return await Store.api[name](...args);
  } catch (e) {
    const msg = (e && (e.message || e.toString())) || 'Bilinmeyen hata';
    toast(msg.replace(/^.*?Error:\s*/, ''), 'err');
    const err = new Error(msg);
    err.shown = true;
    throw err;
  }
}

// ================= durum =================
const S = {
  data: null,
  month: thisMonth(),
  page: 'dashboard',
  charts: {},
  txFilter: { type: 'all', cat: '', method: '', q: '', scope: 'month' },
  daySel: null,
  analysisRange: 6,
  analysisTab: 'general',
  detail: null,
};
const cat = (id) => S.data.catById[id] || { name: '?', icon: '❔', color: '#94a3b8' };
const meth = (id) => S.data.methById[id] || null;

async function reload() {
  const d = await api('get_state');
  d.catById = Object.fromEntries(d.categories.map((c) => [c.id, c]));
  d.methById = Object.fromEntries(d.methods.map((m) => [m.id, m]));
  d.instById = Object.fromEntries(d.installments.map((p) => [p.id, p]));
  d.recById = Object.fromEntries(d.recurring.map((r) => [r.id, r]));
  for (const m of d.methods) m.balance = balanceOf(m, d.transactions);
  // Hediye çeki nakde çevrilemediği için kasaya dahil edilmez; kalanı kendi kartında görünür
  d.accounts = d.methods.filter((m) => m.balance !== null && !m.archived && m.kind !== 'gift');
  d.kasa = sum(d.accounts, (m) => m.balance);
  for (const db of d.debts) {
    db.payments = d.debt_payments.filter((p) => p.debt_id === db.id);
    db.paid = sum(db.payments);
    db.left = Math.max(0, Math.round((db.amount - db.paid) * 100) / 100);
  }
  S.data = d;
}

/**
 * Hesabın bugünkü bakiyesi: girilen bakiye + o andan sonraki (bugüne kadar tarihli) gelirler − giderler.
 * Bakiye girildikten sonra geçmiş tarihe eklenen kayıtlar sayılmaz (girilen bakiye onları zaten içerir).
 */
function balanceOf(m, txs) {
  if (m.opening_balance === null || m.opening_balance === undefined || m.kind === 'credit') return null;
  const today = todayStr();
  let b = m.opening_balance;
  for (const t of txs) {
    if (t.method_id !== m.id || t.date > today || t.date < m.opening_date) continue;
    if (t.date === m.opening_date && t.created_at < m.opening_at) continue;
    b += t.type === 'income' ? t.amount : -t.amount;
  }
  return Math.round(b * 100) / 100;
}

/** Bir ayın tarihi: ayın `day`. günü (ay kısaysa son günü) */
const dateInMonth = (ym, day) => `${ym}-${pad(Math.min(day, daysIn(ym)))}`;

/**
 * Bir ay için planlı ödemeler (out) ve beklenen gelirler (in).
 * Kalem: { kind, date, name, sub, amount, status: paid|pending|late, c, m, action, ref }
 */
function planFor(month) {
  const today = todayStr();
  const out = [], inc = [];
  const st = (d, done) => (done ? 'paid' : d < today ? 'late' : 'pending');
  for (const t of txIn(month)) {
    const c = cat(t.category_id), m = meth(t.method_id);
    if (t.type === 'income') {
      inc.push({ kind: 'tx', date: t.date, name: t.note || c.name, sub: c.name, amount: t.amount, status: t.date <= today ? 'paid' : 'pending', c, tx: t });
      continue;
    }
    if (t.installment_id) {
      const p = S.data.instById[t.installment_id];
      out.push({ kind: 'inst', date: t.date, name: t.note || c.name, sub: `🔢 Taksit ${t.inst_no}/${p ? p.count : '?'}`, amount: t.amount, status: t.date <= today ? 'paid' : 'pending', c, m, tx: t });
    } else if (t.recurring_id) {
      const r = S.data.recById[t.recurring_id];
      if (r && r.mode === 'bill') continue; // faturalar aşağıda
      out.push({ kind: 'rec', date: t.date, name: r ? r.name : t.note || c.name, sub: '🔁 Düzenli', amount: t.amount, status: t.date <= today ? 'paid' : 'pending', c, m, tx: t });
    } else if (t.date > today) {
      out.push({ kind: 'future', date: t.date, name: t.note || c.name, sub: '⏳ İleri tarihli', amount: t.amount, status: 'pending', c, m, tx: t });
    }
  }
  for (const r of S.data.recurring) {
    if (month < r.start_month) continue;
    const c = cat(r.category_id), m = meth(r.method_id), d = dateInMonth(month, r.day);
    if (r.mode === 'bill') {
      const paid = expensesIn(month).filter((t) => t.recurring_id === r.id);
      if (paid.length) out.push({ kind: 'bill', date: paid[0].date, name: r.name, sub: `🧾 Fatura · tahmini ${money0(r.amount)}`, amount: sum(paid), status: 'paid', c, m, tx: paid[0] });
      else if (r.active) out.push({ kind: 'bill', date: d, name: r.name, sub: '🧾 Fatura · tahmini tutar', amount: r.amount, status: st(d, false), c, m, action: 'payBill', ref: r });
    } else if (r.active && (!r.last_month || month > r.last_month)) {
      const item = { kind: 'rec', date: d, name: r.name, sub: '🔁 Düzenli · otomatik eklenecek', amount: r.amount, status: 'pending', c, m, ref: r };
      (r.type === 'income' ? inc : out).push(item);
    }
  }
  for (const db of S.data.debts) {
    if (!db.due_date || !db.due_date.startsWith(month) || db.left <= 0) continue;
    const item = { kind: 'debt', date: db.due_date, name: db.name, sub: `🤝 ${db.direction === 'owe' ? 'Borç' : 'Alacak'}${db.person ? ' · ' + db.person : ''} · kalan`, amount: db.left, status: st(db.due_date, false), c: { icon: db.direction === 'owe' ? '🤝' : '💰', color: db.direction === 'owe' ? '#e11d48' : '#059669' }, action: 'payDebt', ref: db };
    (db.direction === 'owe' ? out : inc).push(item);
  }
  const byDate = (a, b) => a.date.localeCompare(b.date);
  return { month, out: out.sort(byDate), in: inc.sort(byDate) };
}

const txIn = (month) => S.data.transactions.filter((t) => t.date.startsWith(month));
const expensesIn = (month) => txIn(month).filter((t) => t.type === 'expense');
const incomesIn = (month) => txIn(month).filter((t) => t.type === 'income');

function groupSum(list, keyFn) {
  const m = new Map();
  for (const t of list) { const k = keyFn(t); m.set(k, (m.get(k) || 0) + t.amount); }
  return m;
}

/** Ay için temel istatistikler */
function monthStats(month) {
  const exp = expensesIn(month);
  const inc = incomesIn(month);
  const income = sum(inc), expense = sum(exp);
  const cur = thisMonth();
  const total = daysIn(month);
  const elapsed = month < cur ? total : month > cur ? 0 : new Date().getDate();
  const byCat = groupSum(exp, (t) => t.category_id);
  const byMethod = groupSum(exp, (t) => t.method_id);
  const byKind = groupSum(exp, (t) => (meth(t.method_id) || {}).kind || 'other');
  const byDay = groupSum(exp, (t) => t.date);
  return {
    month, exp, inc, income, expense, net: income - expense,
    rate: income > 0 ? ((income - expense) / income) * 100 : null,
    elapsed, total, daily: elapsed ? expense / elapsed : 0,
    projection: elapsed && elapsed < total ? (expense / elapsed) * total : null,
    byCat, byMethod, byKind, byDay,
  };
}

// ================= grafik yardımcıları =================
const isPhone = () => matchMedia('(max-width: 800px)').matches;
function css(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }
function chart(id, config) {
  if (S.charts[id]) S.charts[id].destroy();
  const el = document.getElementById(id);
  if (!el) return;
  Chart.defaults.color = css('--muted');
  Chart.defaults.borderColor = css('--border');
  Chart.defaults.font.family = '"Segoe UI", system-ui, sans-serif';
  const legend = config.options?.plugins?.legend;
  if (isPhone() && legend?.position === 'right') legend.position = 'bottom';
  S.charts[id] = new Chart(el, config);
}
function destroyCharts() { Object.values(S.charts).forEach((c) => c.destroy()); S.charts = {}; }
const moneyTick = { callback: (v) => money0(v) };
const moneyTooltip = { callbacks: { label: (c) => `${c.dataset.label ? c.dataset.label + ': ' : ''}${money(c.parsed.y ?? c.parsed)}` } };

// ================= sayfa yönetimi =================
const PAGES = {
  dashboard: { title: 'Panel', sub: 'Ayın genel görünümü', render: renderDashboard },
  transactions: { title: 'İşlemler', sub: 'Tüm gelir ve giderlerin', render: renderTransactions },
  daily: { title: 'Günlük Görünüm', sub: 'Gün gün ne yaptığın', render: renderDaily },
  plan: { title: 'Ödeme Planı', sub: 'Taksitler, faturalar, düzenli ödemeler ve önümüzdeki aylar', render: renderPlan },
  debts: { title: 'Borçlar & Alacaklar', sub: 'Kime ne borcun var, kimden ne alacağın var', render: renderDebts },
  analysis: { title: 'Analizler', sub: 'Aylar arası karşılaştırma ve istatistikler', render: renderAnalysis },
  report: { title: 'Ay Sonu Özeti', sub: 'Ayın değerlendirmesi ve yorumu', render: renderReport },
  settings: { title: 'Ayarlar', sub: 'Kartlar, kategoriler, bütçeler ve veriler', render: renderSettings },
};

function render() {
  const p = PAGES[S.page];
  $('#pageTitle').textContent = p.title;
  $('#pageSub').textContent = p.sub;
  $('#monthLabel').textContent = monthName(S.month);
  $('#monthNav').style.visibility = S.page === 'settings' || S.page === 'debts' ? 'hidden' : 'visible';
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === S.page));
  $$('#tabbar [data-page]').forEach((a) => a.classList.toggle('active', a.dataset.page === S.page));
  $('#tabMore').classList.toggle('active', !$(`#tabbar [data-page="${S.page}"]`));
  destroyCharts();
  const scroll = $('#view').scrollTop;
  p.render($('#view'));
  $('#view').scrollTop = scroll;
}
function go(page) { S.page = page; S.detail = null; render(); $('#view').scrollTop = 0; }

// ================= ortak bileşenler =================
function txRow(t, { showDate = true } = {}) {
  const c = cat(t.category_id), m = meth(t.method_id);
  const sign = t.type === 'income' ? '+' : '−';
  return `<div class="tx" data-tx="${t.id}">
    <div class="tx-icon" style="--c:${c.color}">${c.icon}</div>
    <div style="min-width:0">
      <div class="tx-title">${esc(t.note || c.name)}</div>
      <div class="tx-meta">
        <span class="chip" style="--c:${c.color}">${esc(c.name)}</span>
        ${m ? `<span class="chip" style="--c:${m.color}">${KIND_ICON[m.kind]} ${esc(m.name)}</span>` : ''}
        ${t.installment_id ? `<span class="chip" style="--c:#7c3aed">🔢 Taksit ${t.inst_no}/${(S.data.instById[t.installment_id] || {}).count || '?'}</span>` : ''}
        ${t.date > todayStr() ? '<span class="tag">⏳ ileri tarihli</span>' : ''}
        ${showDate ? `<span>${dayLabel(t.date)}</span>` : ''}
      </div>
    </div>
    <div class="tx-amount num ${t.type}">${sign}${money(t.amount)}</div>
    <button class="tx-del" data-del="${t.id}" title="Sil">🗑</button>
  </div>`;
}
function bindTxRows(root) {
  $$('.tx', root).forEach((el) => el.addEventListener('click', (e) => {
    if (e.target.closest('[data-del]')) return;
    const t = S.data.transactions.find((x) => x.id === Number(el.dataset.tx));
    if (t) openTxModal(t);
  }));
  $$('[data-del]', root).forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const t = S.data.transactions.find((x) => x.id === Number(b.dataset.del));
    if (t) await deleteTx(t);
  }));
}

/** İşlemi siler; taksitliyse hangi taksitlerin silineceğini sorar. Silindiyse true döner. */
async function deleteTx(t) {
  const label = `<b>${esc(t.note || cat(t.category_id).name)}</b> – ${money(t.amount)}`;
  if (t.installment_id) {
    const p = S.data.instById[t.installment_id];
    const ch = await choiceBox('Taksiti sil', `${label}, ${p ? p.count : '?'} taksitlik planın <b>${t.inst_no}.</b> taksiti. Ne silinsin?`,
      [['one', 'Sadece bu taksit'], ['rest', 'Bu ve sonraki taksitler'], ['all', 'Tüm taksitler']]);
    if (!ch) return false;
    if (ch === 'one') await api('delete_transaction', t.id);
    else await api('delete_installment', t.installment_id, ch === 'rest' ? t.date : null);
  } else {
    if (!(await confirmBox('İşlemi sil', `${label} silinsin mi?`))) return false;
    await api('delete_transaction', t.id);
  }
  await reload(); render(); toast('Silindi');
  return true;
}
const emptyBox = (icon, text) => `<div class="empty"><span class="big">${icon}</span>${text}</div>`;
const changeBadge = (curr, prev) => {
  if (!prev) return curr ? '<span class="muted">yeni</span>' : '';
  const ch = ((curr - prev) / prev) * 100;
  if (Math.abs(ch) < 0.5) return '<span class="muted">≈ aynı</span>';
  return ch > 0 ? `<span class="up">▲ ${pct(ch)}</span>` : `<span class="down">▼ ${pct(-ch)}</span>`;
};

// ================= PANEL =================
function renderDashboard(v) {
  const st = monthStats(S.month);
  const prev = monthStats(monthAdd(S.month, -1));
  const credit = S.data.methods.filter((m) => m.kind === 'credit');
  const creditTotal = st.byKind.get('credit') || 0;
  const usedMethods = S.data.methods.filter((m) => !m.archived || st.byMethod.get(m.id));
  const nonCredit = usedMethods.filter((m) => m.kind !== 'credit');

  const methodCard = (key, name, kind, color, value, prevValue, extra = '') => `
    <div class="card method-card link" style="--c:${color}" data-detail="${key}">
      <div class="m-top"><div class="m-name">${esc(name)}</div><div class="m-icon">${KIND_ICON[kind]}</div></div>
      <div class="m-value num">${money(value)}</div>
      <div class="m-sub">${st.expense ? pct((value / st.expense) * 100) + ' harcamanın' : '—'} · geçen ay ${money0(prevValue)} ${changeBadge(value, prevValue)}</div>
      ${extra}
    </div>`;

  const creditChips = credit.filter((m) => !m.archived || st.byMethod.get(m.id)).map((m) =>
    `<span class="chip" style="--c:${m.color}"><span class="dot"></span>${esc(m.name)}: <b class="num">${money0(st.byMethod.get(m.id) || 0)}</b></span>`).join('');

  const catsSorted = [...st.byCat.entries()].sort((a, b) => b[1] - a[1]);
  const budgets = S.data.categories.filter((c) => c.kind === 'expense' && c.budget && !c.archived);
  const accs = S.data.accounts;
  const kasaCard = `
    <div class="card kasa-card" style="margin-bottom:18px">
      <div class="kasa-total"><div class="muted" style="font-size:13px">🏦 Kasa (eldeki toplam para)</div>
        <div class="num" style="font-size:28px;font-weight:800;color:${S.data.kasa < 0 ? 'var(--expense)' : 'inherit'}">${accs.length ? money(S.data.kasa) : '—'}</div>
        <div class="muted" style="font-size:12px">${accs.length ? accs.length + ' hesap · bugün itibarıyla' : 'Henüz bakiye girilmedi'}</div></div>
      <div class="kasa-accs">${accs.map((m) => `<button class="kasa-acc" style="--c:${m.color}" data-bal="${m.id}" title="Bakiyeyi güncelle">
          <span>${KIND_ICON[m.kind]} ${esc(m.name)}</span><b class="num">${money(m.balance)}</b></button>`).join('')
        || '<div class="muted">Bankadaki ve elindeki paranı gir; gelir ve giderlerinle birlikte otomatik güncellensin.</div>'}</div>
      <div class="flex" style="flex-direction:column;gap:6px"><button class="btn sm primary" id="kasaSet">💰 Bakiye gir / güncelle</button><button class="btn sm" id="kasaNew">＋ Yeni hesap</button></div>
    </div>`;
  const pending = planFor(S.month).out.filter((i) => i.status !== 'paid');
  const upcomingCard = pending.length ? `
    <div class="card" style="margin-bottom:18px">
      <h3>⏰ Bu Ay Bekleyen Ödemeler <small>${pending.length} kalem · toplam <b class="num">${money(sum(pending))}</b></small>
        <button class="btn sm" id="goPlan">Ödeme planı →</button></h3>
      <div class="plan-list">${pending.slice(0, 6).map(planRow).join('')}</div>
      ${pending.length > 6 ? `<div class="muted mt">+${pending.length - 6} kalem daha…</div>` : ''}
    </div>` : '';

  v.innerHTML = `${dataBanner()}
    <div class="grid g-5">
      <div class="kpi green"><div class="k-label">💰 Toplam Gelir</div><div class="k-value num">${money(st.income)}</div>
        <div class="k-sub">${st.inc.length} kayıt · geçen ay ${money0(prev.income)}</div></div>
      <div class="kpi red"><div class="k-label">🛍️ Toplam Gider</div><div class="k-value num">${money(st.expense)}</div>
        <div class="k-sub">${st.exp.length} harcama · geçen ay ${money0(prev.expense)}</div></div>
      <div class="kpi indigo"><div class="k-label">🧮 Kalan (Net)</div><div class="k-value num">${money(st.net)}</div>
        <div class="k-sub">${st.net >= 0 ? 'Gelirin giderini karşılıyor' : 'Gider gelirden fazla!'}</div></div>
      <div class="kpi amber"><div class="k-label">🐷 Tasarruf Oranı</div><div class="k-value num">${st.rate === null ? '—' : pct(st.rate, 1)}</div>
        <div class="k-sub">${st.rate === null ? 'Bu ay gelir kaydı yok' : 'gelirin elde kalan kısmı'}</div></div>
      <div class="kpi cyan"><div class="k-label">📆 Günlük Ortalama</div><div class="k-value num">${money(st.daily)}</div>
        <div class="k-sub">${st.projection ? 'Ay sonu tahmini: ' + money0(st.projection) : st.elapsed + ' gün üzerinden'}</div></div>
    </div>

    ${kasaCard}
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">
      ${methodCard('kind:credit', 'Kredi Kartları (toplam)', 'credit', KIND_COLOR.credit, creditTotal, prev.byKind.get('credit') || 0,
        creditChips ? `<div class="chips">${creditChips}</div>` : '')}
      ${nonCredit.map((m) => methodCard(`method:${m.id}`, m.name, m.kind, m.color, st.byMethod.get(m.id) || 0, prev.byMethod.get(m.id) || 0,
        m.balance !== null ? `<div class="m-sub" style="margin-top:6px">${m.kind === 'gift' ? '🎁 Çekte kalan' : '🏦 Güncel bakiye'}: <b class="num">${money(m.balance)}</b></div>`
          : m.kind === 'gift' ? `<button class="btn sm" style="margin-top:8px" data-bal="${m.id}">Çek tutarını gir</button>` : '')).join('')}
    </div>
    ${upcomingCard}

    <div class="card" style="margin-bottom:18px">
      <h3>🏷️ Kategori Toplamları <small>geçen aya göre değişim</small></h3>
      ${catsSorted.length ? `<div class="cat-tiles">${catsSorted.map(([id, val]) => {
        const c = cat(id);
        return `<div class="cat-tile link" style="--c:${c.color}" data-detail="cat:${id}">
          <div class="t-head"><span class="t-icon">${c.icon}</span>${esc(c.name)}</div>
          <div class="t-val num">${money(val)}</div>
          <div class="t-sub"><span>${pct((val / st.expense) * 100)}</span>${changeBadge(val, prev.byCat.get(id) || 0)}</div>
        </div>`;
      }).join('')}</div>` : emptyBox('🌱', 'Bu ay henüz harcama yok. <b>＋</b> düğmesiyle ekleyebilirsin.')}
    </div>

    <div class="grid g-1-2">
      <div class="card"><h3>🍩 Harcama Dağılımı</h3>
        ${catsSorted.length ? '<div class="chart-box short"><canvas id="chCat"></canvas></div>' : emptyBox('📭', 'Veri yok')}
        <div class="legend-list mt">${catsSorted.slice(0, 6).map(([id, val]) => {
          const c = cat(id);
          return `<div class="legend-row" style="--c:${c.color}"><span>${c.icon}</span><span>${esc(c.name)}</span><b class="num">${money0(val)}</b><span class="pct">${pct((val / st.expense) * 100, 1)}</span>
            <div class="bar-bg"><div class="bar-fill" style="width:${(val / catsSorted[0][1]) * 100}%"></div></div></div>`;
        }).join('')}</div>
      </div>
      <div class="card"><h3>📈 Günlük Harcama <small>çubuk: günlük · çizgi: kümülatif</small></h3>
        <div class="chart-box tall"><canvas id="chDaily"></canvas></div>
      </div>
    </div>

    <div class="grid g-2">
      <div class="card"><h3>🎯 Bütçe Durumu <button class="btn sm" id="goBudgets">Bütçeleri düzenle</button></h3>
        ${budgets.length ? budgets.map((c) => budgetRow(c, st.byCat.get(c.id) || 0, st)).join('')
          : emptyBox('🎯', 'Henüz bütçe limiti yok. Ayarlar → Kategoriler kısmından kategorilere aylık limit koyabilirsin.')}
      </div>
      <div class="card"><h3>🕒 Son İşlemler <button class="btn sm" id="goTx">Tümü →</button></h3>
        <div class="tx-list">${txIn(S.month).slice(0, 7).map((t) => txRow(t)).join('') || emptyBox('🧾', 'Bu ay kayıt yok')}</div>
      </div>
    </div>`;

  bindTxRows(v);
  bindPlanRows(v);
  bindDetailLinks(v);
  if ($('#bnImport')) $('#bnImport').onclick = importBackup;
  if ($('#bnBackup')) $('#bnBackup').onclick = exportBackup;
  if ($('#goPlan')) $('#goPlan').onclick = () => go('plan');
  $('#kasaSet').onclick = () => balanceForm();
  $('#kasaNew').onclick = () => accountForm();
  $$('[data-bal]', v).forEach((b) => b.onclick = () => balanceForm(meth(Number(b.dataset.bal))));
  $('#goTx').onclick = () => go('transactions');
  $('#goBudgets').onclick = () => { S.settingsTab = 'cats'; go('settings'); };

  if (catsSorted.length) {
    chart('chCat', {
      type: 'doughnut',
      data: {
        labels: catsSorted.map(([id]) => cat(id).name),
        datasets: [{ data: catsSorted.map(([, v]) => v), backgroundColor: catsSorted.map(([id]) => cat(id).color), borderWidth: 2, borderColor: css('--panel') }],
      },
      options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${c.label}: ${money(c.parsed)}` } } } },
    });
  }
  const days = [...Array(st.total)].map((_, i) => `${S.month}-${pad(i + 1)}`);
  let run = 0;
  const cum = days.map((d, i) => (i < st.elapsed || st.elapsed === st.total ? (run += st.byDay.get(d) || 0) : null));
  chart('chDaily', {
    data: {
      labels: days.map((d) => Number(d.slice(8))),
      datasets: [
        { type: 'bar', label: 'Günlük', data: days.map((d) => st.byDay.get(d) || 0), backgroundColor: '#818cf8', borderRadius: 6, yAxisID: 'y', order: 2 },
        { type: 'line', label: 'Kümülatif', data: cum, borderColor: '#f43f5e', backgroundColor: 'rgba(244,63,94,.1)', fill: true, tension: .3, pointRadius: 0, yAxisID: 'y2', order: 1 },
      ],
    },
    options: {
      maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { tooltip: { callbacks: { title: (i) => dayLabel(days[i[0].dataIndex]), label: (c) => `${c.dataset.label}: ${money(c.parsed.y)}` } } },
      scales: { x: { grid: { display: false } }, y: { ticks: moneyTick, beginAtZero: true }, y2: { position: 'right', ticks: moneyTick, grid: { display: false }, beginAtZero: true } },
    },
  });
}

function budgetRow(c, spent, st) {
  const ratio = spent / c.budget;
  const timeRatio = st.total ? st.elapsed / st.total : 1;
  const cls = ratio > 1 ? 'b-over' : ratio > Math.max(.8, timeRatio) ? 'b-mid' : 'b-ok';
  const left = c.budget - spent;
  return `<div class="budget-row">
    <div class="b-head"><span>${c.icon} <b>${esc(c.name)}</b></span>
      <span class="num">${money0(spent)} / ${money0(c.budget)} · ${left >= 0 ? `<span class="down">${money0(left)} kaldı</span>` : `<span class="up">${money0(-left)} aşıldı</span>`}</span></div>
    <div class="progress"><div class="${cls}" style="width:${Math.min(100, ratio * 100)}%"></div></div>
  </div>`;
}

// ================= İŞLEMLER =================
function renderTransactions(v) {
  const f = S.txFilter;
  let list = f.scope === 'month' ? txIn(S.month) : S.data.transactions.slice();
  if (f.type !== 'all') list = list.filter((t) => t.type === f.type);
  if (f.cat) list = list.filter((t) => t.category_id === Number(f.cat));
  if (f.method) list = list.filter((t) => f.method.startsWith('k:') ? (meth(t.method_id) || {}).kind === f.method.slice(2) : t.method_id === Number(f.method));
  if (f.q) {
    const q = f.q.toLocaleLowerCase('tr');
    list = list.filter((t) => (t.note + ' ' + cat(t.category_id).name + ' ' + ((meth(t.method_id) || {}).name || '')).toLocaleLowerCase('tr').includes(q) || String(t.amount).includes(q));
  }
  const inc = sum(list.filter((t) => t.type === 'income')), exp = sum(list.filter((t) => t.type === 'expense'));
  const byDate = new Map();
  for (const t of list) { if (!byDate.has(t.date)) byDate.set(t.date, []); byDate.get(t.date).push(t); }

  const catOpts = (kind, label) => `<optgroup label="${label}">${S.data.categories.filter((c) => c.kind === kind).map((c) => `<option value="${c.id}" ${String(c.id) === f.cat ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</optgroup>`;
  const kinds = [...new Set(S.data.methods.map((m) => m.kind))];

  v.innerHTML = `
    <div class="filters">
      <div class="seg" id="fScope"><button data-v="month" class="${f.scope === 'month' ? 'on' : ''}">${monthName(S.month)}</button><button data-v="all" class="${f.scope === 'all' ? 'on' : ''}">Tüm zamanlar</button></div>
      <div class="seg" id="fType">${[['all', 'Hepsi'], ['expense', 'Giderler'], ['income', 'Gelirler']].map(([k, l]) => `<button data-v="${k}" class="${f.type === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select class="input" id="fCat"><option value="">Tüm kategoriler</option>${catOpts('expense', 'Gider')}${catOpts('income', 'Gelir')}</select>
      <select class="input" id="fMethod"><option value="">Tüm ödeme yöntemleri</option>
        <optgroup label="Türe göre">${kinds.map((k) => `<option value="k:${k}" ${f.method === 'k:' + k ? 'selected' : ''}>${KIND_ICON[k]} Tüm ${KIND_LABEL[k]}</option>`).join('')}</optgroup>
        <optgroup label="Tek tek">${S.data.methods.map((m) => `<option value="${m.id}" ${String(m.id) === f.method ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</optgroup></select>
      <input class="input" id="fQ" placeholder="🔍 Ara (not, kategori, tutar)" value="${esc(f.q)}" style="flex:1;min-width:180px">
      <button class="btn" id="fReset">Temizle</button>
    </div>
    <div class="card summary-bar">
      <span class="muted">${list.length} işlem</span>
      <span>Gelir: <b class="num" style="color:var(--income)">${money(inc)}</b></span>
      <span>Gider: <b class="num" style="color:var(--expense)">${money(exp)}</b></span>
      <span>Fark: <b class="num">${money(inc - exp)}</b></span>
    </div>
    <div class="card"><div class="tx-list">
      ${list.length ? [...byDate.entries()].map(([d, ts]) => {
        const de = sum(ts.filter((t) => t.type === 'expense')), di = sum(ts.filter((t) => t.type === 'income'));
        return `<div class="day-head"><span>${dayLabel(d)}</span><span class="num">${di ? `<span style="color:var(--income)">+${money(di)}</span> ` : ''}${de ? `<span style="color:var(--expense)">−${money(de)}</span>` : ''}</span></div>
          ${ts.map((t) => txRow(t, { showDate: false })).join('')}`;
      }).join('') : emptyBox('🔎', 'Bu filtrelere uyan işlem yok')}
    </div></div>`;

  bindTxRows(v);
  $$('#fScope button').forEach((b) => b.onclick = () => { f.scope = b.dataset.v; render(); });
  $$('#fType button').forEach((b) => b.onclick = () => { f.type = b.dataset.v; render(); });
  $('#fCat').onchange = (e) => { f.cat = e.target.value; render(); };
  $('#fMethod').onchange = (e) => { f.method = e.target.value; render(); };
  let timer;
  $('#fQ').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { f.q = e.target.value; render(); const q = $('#fQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); };
  $('#fReset').onclick = () => { Object.assign(f, { type: 'all', cat: '', method: '', q: '' }); render(); };
}

// ================= GÜNLÜK =================
function renderDaily(v) {
  const st = monthStats(S.month);
  const today = todayStr();
  if (!S.daySel || !S.daySel.startsWith(S.month)) S.daySel = S.month === thisMonth() ? today : `${S.month}-01`;
  const max = Math.max(1, ...st.byDay.values());
  const incByDay = groupSum(st.inc, (t) => t.date);
  const first = weekdayIdx(`${S.month}-01`);
  const heat = (val) => {
    if (!val) return '';
    const a = 0.12 + 0.68 * (val / max);
    return `background: rgba(244, 63, 94, ${a.toFixed(2)}); ${a > .5 ? 'color:#fff' : ''}`;
  };
  const cells = [];
  for (let i = 0; i < first; i++) cells.push('<div class="cal-d blank"></div>');
  for (let d = 1; d <= st.total; d++) {
    const ds = `${S.month}-${pad(d)}`;
    const val = st.byDay.get(ds) || 0, inc = incByDay.get(ds) || 0;
    cells.push(`<div class="cal-d ${ds === S.daySel ? 'sel' : ''} ${ds === today ? 'today' : ''} ${ds > today ? 'future' : ''}" data-day="${ds}" style="${heat(val)}">
      <div class="cal-n">${d}</div>
      ${inc ? `<div class="cal-inc num">+${money0(inc)}</div>` : ''}
      <div class="cal-amt num">${val ? money0(val) : ''}</div></div>`);
  }
  const dayTx = S.data.transactions.filter((t) => t.date === S.daySel);
  const dExp = dayTx.filter((t) => t.type === 'expense'), dInc = dayTx.filter((t) => t.type === 'income');
  const spentDays = [...st.byDay.keys()].length;
  const noSpend = Math.max(0, st.elapsed - [...st.byDay.keys()].filter((d) => Number(d.slice(8)) <= st.elapsed).length);
  const maxDay = [...st.byDay.entries()].sort((a, b) => b[1] - a[1])[0];
  const wd = Array(7).fill(0), wdCount = Array(7).fill(0);
  for (let d = 1; d <= st.elapsed; d++) { const ds = `${S.month}-${pad(d)}`; const w = weekdayIdx(ds); wd[w] += st.byDay.get(ds) || 0; wdCount[w]++; }

  v.innerHTML = `
    <div class="grid g-4">
      <div class="kpi purple"><div class="k-label">📆 Günlük Ortalama</div><div class="k-value num">${money(st.daily)}</div><div class="k-sub">${st.elapsed} gün üzerinden</div></div>
      <div class="kpi red"><div class="k-label">🔥 En Pahalı Gün</div><div class="k-value num">${maxDay ? money(maxDay[1]) : '—'}</div><div class="k-sub">${maxDay ? dayLabel(maxDay[0]) : 'Harcama yok'}</div></div>
      <div class="kpi green"><div class="k-label">🌿 Harcamasız Gün</div><div class="k-value num">${noSpend} gün</div><div class="k-sub">${spentDays} gün harcama yapıldı</div></div>
      <div class="kpi slate"><div class="k-label">🧾 İşlem Sayısı</div><div class="k-value num">${st.exp.length + st.inc.length}</div><div class="k-sub">günde ortalama ${(st.elapsed ? st.exp.length / st.elapsed : 0).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} harcama</div></div>
    </div>
    <div class="grid g-2-1">
      <div class="card">
        <h3>🗓️ ${monthName(S.month)} Takvimi
          <span class="heat-legend">az <i style="background:rgba(244,63,94,.15)"></i><i style="background:rgba(244,63,94,.4)"></i><i style="background:rgba(244,63,94,.6)"></i><i style="background:rgba(244,63,94,.8)"></i> çok</span></h3>
        <div class="cal">${WD_SHORT.map((w) => `<div class="cal-h">${w}</div>`).join('')}${cells.join('')}</div>
      </div>
      <div class="card">
        <h3>${dayLabel(S.daySel)} <button class="btn sm primary" id="addDay">＋ Ekle</button></h3>
        <div class="flex" style="gap:18px;margin-bottom:8px">
          <div><div class="muted" style="font-size:12px">Harcama</div><b class="num" style="font-size:20px;color:var(--expense)">${money(sum(dExp))}</b></div>
          <div><div class="muted" style="font-size:12px">Gelir</div><b class="num" style="font-size:20px;color:var(--income)">${money(sum(dInc))}</b></div>
        </div>
        ${dExp.length ? `<div class="chips" style="margin-bottom:8px">${[...groupSum(dExp, (t) => t.category_id).entries()].map(([id, val]) => `<span class="chip" style="--c:${cat(id).color}">${cat(id).icon} ${esc(cat(id).name)} <b class="num">${money0(val)}</b></span>`).join('')}</div>` : ''}
        <div class="tx-list">${dayTx.map((t) => txRow(t, { showDate: false })).join('') || emptyBox('☀️', 'Bu gün kayıt yok')}</div>
      </div>
    </div>
    <div class="card"><h3>📊 Haftanın Günlerine Göre Ortalama Harcama <small>${monthName(S.month)}</small></h3>
      <div class="chart-box short"><canvas id="chWd"></canvas></div></div>`;

  bindTxRows(v);
  $$('.cal-d[data-day]').forEach((el) => el.onclick = () => { S.daySel = el.dataset.day; render(); });
  $('#addDay').onclick = () => openTxModal(null, { date: S.daySel });
  chart('chWd', {
    type: 'bar',
    data: { labels: WD_LONG, datasets: [{ label: 'Ortalama', data: wd.map((x, i) => (wdCount[i] ? x / wdCount[i] : 0)), backgroundColor: ['#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#f97316'], borderRadius: 8 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: moneyTooltip }, scales: { y: { ticks: moneyTick, beginAtZero: true }, x: { grid: { display: false } } } },
  });
}

// ================= ÖDEME PLANI =================
const STATUS_OUT = { paid: '✓ Ödendi', pending: 'Bekliyor', late: '⚠ Gecikti' };
const STATUS_IN = { paid: '✓ Alındı', pending: 'Bekleniyor', late: '⚠ Gecikti' };

function planRow(i, { income = false } = {}) {
  const [, mm, dd] = i.date.split('-').map(Number);
  const btn = i.action === 'payBill' ? `<button class="btn sm primary" data-pay-bill="${i.ref.id}" data-date="${i.date}">Öde</button>`
    : i.action === 'payDebt' ? `<button class="btn sm primary" data-pay-debt="${i.ref.id}">${i.ref.direction === 'owe' ? 'Öde' : 'Tahsil et'}</button>` : '';
  return `<div class="plan-row ${i.tx ? 'click' : ''}" ${i.tx ? `data-ptx="${i.tx.id}"` : ''}>
    <div class="plan-date"><b>${dd}</b><span>${MONTHS[mm - 1].slice(0, 3)}</span></div>
    <div class="tx-icon" style="--c:${i.c.color}">${i.c.icon}</div>
    <div style="min-width:0"><div class="tx-title">${esc(i.name)}</div>
      <div class="tx-meta"><span>${esc(i.sub)}</span>${i.m ? `<span class="chip" style="--c:${i.m.color}">${KIND_ICON[i.m.kind]} ${esc(i.m.name)}</span>` : ''}</div></div>
    <div class="tx-amount num ${income ? 'income' : 'expense'}">${money(i.amount)}</div>
    <span class="status ${i.status}">${(income ? STATUS_IN : STATUS_OUT)[i.status]}</span>
    <div class="plan-act">${btn}</div>
  </div>`;
}

function bindPlanRows(root) {
  $$('[data-ptx]', root).forEach((el) => el.onclick = (e) => {
    if (e.target.closest('button')) return;
    const t = S.data.transactions.find((x) => x.id === Number(el.dataset.ptx));
    if (t) openTxModal(t);
  });
  $$('[data-pay-bill]', root).forEach((b) => b.onclick = () => {
    const r = S.data.recById[Number(b.dataset.payBill)], d = b.dataset.date;
    openTxModal(null, {
      type: 'expense', amount: r.amount, category_id: r.category_id, method_id: r.method_id, note: r.name, recurring_id: r.id,
      date: d.slice(0, 7) === thisMonth() ? todayStr() : d,
      info: `🧾 <b>${esc(r.name)}</b> faturası – tahmini tutar yazılı, gerçek tutarı girip kaydet.`,
    });
  });
  $$('[data-pay-debt]', root).forEach((b) => b.onclick = () => debtPaymentForm(S.data.debts.find((d) => d.id === Number(b.dataset.payDebt))));
}

function renderPlan(v) {
  const today = todayStr();
  const months = [...Array(6)].map((_, i) => monthAdd(S.month, i));
  const plans = months.map(planFor);
  const P = plans[0], N = plans[1];
  const outT = sum(P.out), outLeft = sum(P.out.filter((i) => i.status !== 'paid'));
  const late = P.out.filter((i) => i.status === 'late');
  const inT = sum(P.in);
  const futureInst = S.data.transactions.filter((t) => t.installment_id && t.date > today);

  const instPlans = S.data.installments.map((p) => {
    const txs = S.data.transactions.filter((t) => t.installment_id === p.id).sort((a, b) => a.date.localeCompare(b.date));
    if (!txs.length) return null;
    // Kayıtlara eklenmemiş geçmiş taksitler de ödenmiş sayılır
    const future = txs.filter((t) => t.date > today);
    const paidN = p.count - future.length;
    const left = sum(future);
    const c = cat(p.category_id), m = meth(p.method_id);
    const done = left <= 0;
    return { done, html: `<div class="inst-row ${done ? 'archived' : ''}" style="--c:${c.color}">
      <div class="set-icon">${c.icon}</div>
      <div style="min-width:0">
        <div class="flex between"><b>${esc(p.name || c.name)}</b><span class="num"><b>${money(p.total)}</b></span></div>
        <div class="muted" style="font-size:12px">${p.count} × ${money(p.total / p.count)}${m ? ' · ' + esc(m.name) : ''} · ${monthName(p.start_date.slice(0, 7))} → ${monthName(monthAdd(p.start_date.slice(0, 7), p.count - 1))}</div>
        <div class="progress thin"><div class="b-ok" style="width:${(paidN / p.count) * 100}%"></div></div>
        <div class="muted" style="font-size:12px">${paidN}/${p.count} taksit ödendi · ${done ? 'tamamlandı ✓' : `kalan ${future.length} taksit: <b class="num" style="color:var(--expense)">${money(left)}</b>`}</div>
      </div>
      <div class="inst-act">${done ? '' : `<button class="btn sm" data-inst-rest="${p.id}">Kalanı sil</button>`}<button class="btn sm danger" data-inst-del="${p.id}">Sil</button></div>
    </div>` };
  }).filter(Boolean);
  const activeInst = instPlans.filter((x) => !x.done), doneInst = instPlans.filter((x) => x.done);

  // Kasa tahmini: bugünkü kasa + bu aydan seçili ayın sonuna kadar bekleyen gelirler − bekleyen ödemeler
  let kasaKpi;
  if (S.data.accounts.length && S.month >= thisMonth()) {
    let proj = S.data.kasa;
    for (let mo = thisMonth(); mo <= S.month; mo = monthAdd(mo, 1)) {
      const p = mo === S.month ? P : planFor(mo);
      proj += sum(p.in.filter((i) => i.status !== 'paid')) - sum(p.out.filter((i) => i.status !== 'paid'));
    }
    kasaKpi = `<div class="kpi indigo"><div class="k-label">🏦 ${MONTHS[Number(S.month.slice(5)) - 1]} Sonu Tahmini Kasa</div><div class="k-value num">${money(proj)}</div>
      <div class="k-sub">şu an ${money0(S.data.kasa)} · günlük harcamalar hariç</div></div>`;
  } else {
    kasaKpi = `<div class="kpi indigo"><div class="k-label">🧮 Sabit Ödemeler Sonrası</div><div class="k-value num">${money(inT - outT)}</div>
      <div class="k-sub">${S.data.accounts.length ? 'günlük harcamalar hariç' : 'kasa tahmini için panelden bakiye gir'}</div></div>`;
  }

  v.innerHTML = `
    <div class="grid g-5">
      <div class="kpi red"><div class="k-label">📅 ${MONTHS[Number(S.month.slice(5)) - 1]} Ödemeleri</div><div class="k-value num">${money(outT)}</div>
        <div class="k-sub">${outLeft ? money0(outLeft) + ' henüz ödenmedi' : 'hepsi ödendi ✓'}${late.length ? ` · ${late.length} gecikmiş` : ''}</div></div>
      <div class="kpi green"><div class="k-label">💼 Beklenen Gelir</div><div class="k-value num">${money(inT)}</div><div class="k-sub">kayıtlı + düzenli gelirler</div></div>
      ${kasaKpi}
      <div class="kpi purple"><div class="k-label">💳 Kalan Taksit Borcu</div><div class="k-value num">${money(sum(futureInst))}</div><div class="k-sub">${activeInst.length} aktif taksit planı</div></div>
      <div class="kpi amber"><div class="k-label">🔮 ${monthName(N.month)}</div><div class="k-value num">${money(sum(N.out))}</div><div class="k-sub">gelecek ayın planlı ödemeleri</div></div>
    </div>
    <div class="grid g-2-1">
      <div class="card"><h3>🗓️ ${monthName(S.month)} Ödeme Listesi
        <span class="flex" style="gap:6px"><button class="btn sm" id="addBill">＋ Fatura</button><button class="btn sm" id="addRec">＋ Düzenli ödeme</button><button class="btn sm primary" id="addInst">＋ Taksitli alışveriş</button></span></h3>
        <div class="plan-list">${P.out.map((i) => planRow(i)).join('') || emptyBox('🎉', 'Bu ay için planlı ödeme yok')}</div></div>
      <div class="card"><h3>💼 Beklenen Gelirler</h3>
        <div class="plan-list compact">${P.in.map((i) => planRow(i, { income: true })).join('') || emptyBox('💼', 'Bu ay gelir yok. Maaşını ve yan haklarını “＋ Düzenli ödeme” ile <b>gelir</b> türünde ekleyebilirsin.')}</div></div>
    </div>
    <div class="grid g-2" style="align-items:start">
      <div class="card"><h3>📈 Önümüzdeki 6 Ay <small>planlı ödemeler ve beklenen gelir</small></h3><div class="chart-box tall"><canvas id="chPlan"></canvas></div></div>
      <div class="card"><h3>🔢 Taksit Planları <button class="btn sm" id="addOngoing">＋ Devam eden taksit</button></h3>
        ${activeInst.map((x) => x.html).join('') || emptyBox('🔢', 'Aktif taksit yok')}
        ${doneInst.length ? `<details class="mt"><summary class="muted">Tamamlananlar (${doneInst.length})</summary>${doneInst.map((x) => x.html).join('')}</details>` : ''}
      </div>
    </div>
    <div id="recBox"></div>`;

  bindPlanRows(v);
  settingsRecurring($('#recBox'));
  $('#addBill').onclick = () => recurringForm({}, { type: 'expense', mode: 'bill' });
  $('#addRec').onclick = () => recurringForm({}, { type: 'expense' });
  $('#addInst').onclick = () => openTxModal(null, { installments: 3 });
  $('#addOngoing').onclick = () => ongoingInstallmentForm();
  $$('[data-inst-rest]', v).forEach((b) => b.onclick = async () => {
    const id = Number(b.dataset.instRest);
    const rest = S.data.transactions.filter((t) => t.installment_id === id && t.date > today);
    if (!(await confirmBox('Kalan taksitleri sil', `Henüz vadesi gelmemiş <b>${rest.length}</b> taksit (${money(sum(rest))}) silinecek. Erken kapama veya iptal için kullan. Geçmiş taksitler kalır.`))) return;
    await api('delete_installment', id, ymd(new Date(Date.now() + 864e5))); await reload(); render(); toast('Kalan taksitler silindi');
  });
  $$('[data-inst-del]', v).forEach((b) => b.onclick = async () => {
    const id = Number(b.dataset.instDel);
    const all = S.data.transactions.filter((t) => t.installment_id === id);
    if (!(await confirmBox('Taksit planını sil', `Geçmiş taksitler dahil <b>${all.length}</b> kayıt (${money(sum(all))}) tamamen silinecek. Emin misin?`))) return;
    await api('delete_installment', id, null); await reload(); render(); toast('Taksit planı silindi');
  });

  const kinds = [['inst', 'Taksitler', '#8b5cf6'], ['rec', 'Düzenli ödemeler', '#0ea5e9'], ['bill', 'Faturalar', '#eab308'], ['debt', 'Borçlar', '#e11d48'], ['future', 'İleri tarihli', '#94a3b8']];
  chart('chPlan', {
    data: {
      labels: months.map(monthShort),
      datasets: [
        ...kinds.map(([k, l, c]) => ({ type: 'bar', label: l, data: plans.map((p) => sum(p.out.filter((i) => i.kind === k))), backgroundColor: c, borderRadius: 3, stack: 'out', order: 2 })),
        { type: 'line', label: 'Beklenen gelir', data: plans.map((p) => sum(p.in)), borderColor: '#10b981', backgroundColor: '#10b981', tension: .3, stack: 'in', order: 1 },
      ],
    },
    options: {
      maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { tooltip: moneyTooltip, legend: { position: 'bottom', labels: { boxWidth: 12 } } },
      scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: moneyTick } },
    },
  });
}

// ================= BORÇLAR =================
function debtCard(d) {
  const today = todayStr();
  const lateD = d.left > 0 && d.due_date && d.due_date < today;
  const open = S.debtOpen === d.id;
  return `<div class="debt ${d.left <= 0 ? 'archived' : ''} ${lateD ? 'is-late' : ''}">
    <div class="flex between" style="align-items:flex-start">
      <div style="min-width:0"><b style="font-size:15px">${esc(d.name)}</b>
        <div class="chips" style="margin-top:4px">${d.person ? `<span class="tag">👤 ${esc(d.person)}</span>` : ''}
          ${d.due_date ? `<span class="tag ${lateD ? 'tag-late' : ''}">📅 ${lateD ? 'vadesi geçti: ' : 'vade: '}${dayLabel(d.due_date)}</span>` : ''}</div></div>
      <div class="num" style="text-align:right;white-space:nowrap"><b style="font-size:18px;color:var(--${d.direction === 'owe' ? 'expense' : 'income'})">${money(d.left)}</b>
        <div class="muted" style="font-size:12px">${money0(d.paid)} / ${money0(d.amount)} ${d.direction === 'owe' ? 'ödendi' : 'alındı'}</div></div>
    </div>
    ${d.note ? `<div class="muted" style="font-size:12.5px;margin-top:4px">${esc(d.note)}</div>` : ''}
    <div class="progress thin"><div class="b-ok" style="width:${Math.min(100, (d.paid / d.amount) * 100)}%"></div></div>
    <div class="flex" style="flex-wrap:wrap;gap:6px">
      ${d.left > 0 ? `<button class="btn sm primary" data-dpay="${d.id}">${d.direction === 'owe' ? '💸 Ödeme yap' : '📥 Tahsilat ekle'}</button>` : '<span class="tag">✅ kapandı</span>'}
      <button class="btn sm" data-dhist="${d.id}">${open ? '▲' : '▼'} Geçmiş (${d.payments.length})</button>
      <button class="btn sm" data-dedit="${d.id}">Düzenle</button>
      <button class="btn sm danger" data-ddel="${d.id}">Sil</button>
    </div>
    ${open ? `<div class="debt-hist">${d.payments.length ? d.payments.map((p) => `<div class="flex between">
        <span>${dayLabel(p.date)}${p.note ? ' · ' + esc(p.note) : ''} ${p.transaction_id ? '<span class="tag">işlemlerde</span>' : ''}</span>
        <span class="flex" style="gap:4px"><b class="num">${money(p.amount)}</b><button class="tx-del" style="opacity:1" data-pdel="${p.id}" title="Sil">🗑</button></span></div>`).join('')
      : '<div class="muted">Henüz ödeme yok</div>'}</div>` : ''}
  </div>`;
}

function renderDebts(v) {
  const today = todayStr();
  const D = S.data.debts;
  const owe = D.filter((d) => d.direction === 'owe'), lend = D.filter((d) => d.direction === 'lend');
  const oweLeft = sum(owe, (d) => d.left), lendLeft = sum(lend, (d) => d.left);
  const openD = D.filter((d) => d.left > 0);
  const late = openD.filter((d) => d.due_date && d.due_date < today);
  const soon = openD.filter((d) => d.due_date && d.due_date >= today).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  const byDue = (a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999');
  const col = (list, dir, title, empty) => {
    const act = list.filter((d) => d.left > 0).sort(byDue), done = list.filter((d) => d.left <= 0);
    return `<div class="card"><h3>${title} <button class="btn primary sm" data-dnew="${dir}">＋ Yeni</button></h3>
      ${act.map(debtCard).join('') || emptyBox(dir === 'owe' ? '🕊️' : '🤲', empty)}
      ${done.length ? `<details class="mt"><summary class="muted">Kapananlar (${done.length})</summary>${done.map(debtCard).join('')}</details>` : ''}</div>`;
  };
  v.innerHTML = `
    <div class="grid g-4">
      <div class="kpi red"><div class="k-label">🤝 Toplam Borcum</div><div class="k-value num">${money(oweLeft)}</div><div class="k-sub">${owe.filter((d) => d.left > 0).length} açık borç</div></div>
      <div class="kpi green"><div class="k-label">💰 Toplam Alacağım</div><div class="k-value num">${money(lendLeft)}</div><div class="k-sub">${lend.filter((d) => d.left > 0).length} açık alacak</div></div>
      <div class="kpi indigo"><div class="k-label">⚖️ Net Durum</div><div class="k-value num">${money(lendLeft - oweLeft)}</div><div class="k-sub">${lendLeft >= oweLeft ? 'alacağın borcundan fazla' : 'borcun alacağından fazla'}</div></div>
      <div class="kpi amber"><div class="k-label">⏰ En Yakın Vade</div><div class="k-value num">${soon ? money(soon.left) : '—'}</div>
        <div class="k-sub">${soon ? esc(soon.name) + ' · ' + dayLabel(soon.due_date) : 'vadesi yaklaşan yok'}${late.length ? ` · ⚠ ${late.length} gecikmiş` : ''}</div></div>
    </div>
    <div class="grid g-2" style="align-items:start">
      ${col(owe, 'owe', '🤝 Borçlarım <small>benim ödeyeceklerim</small>', 'Borcun yok, ne güzel!')}
      ${col(lend, 'lend', '💰 Alacaklarım <small>bana ödenecekler</small>', 'Kimseden alacağın yok')}
    </div>
    <p class="muted" style="font-size:12.5px">💡 Vade tarihi girdiğin borçlar <b>Ödeme Planı</b> sayfasında o ayın listesinde görünür. Kredi kartı taksitleri için borç yerine yeni işlem eklerken <b>Taksit</b> seçeneğini kullan.</p>`;

  $$('[data-dnew]', v).forEach((b) => b.onclick = () => debtForm({ direction: b.dataset.dnew }));
  $$('[data-dedit]', v).forEach((b) => b.onclick = () => debtForm(D.find((d) => d.id === Number(b.dataset.dedit))));
  $$('[data-dpay]', v).forEach((b) => b.onclick = () => debtPaymentForm(D.find((d) => d.id === Number(b.dataset.dpay))));
  $$('[data-dhist]', v).forEach((b) => b.onclick = () => { const id = Number(b.dataset.dhist); S.debtOpen = S.debtOpen === id ? null : id; render(); });
  $$('[data-ddel]', v).forEach((b) => b.onclick = async () => {
    const d = D.find((x) => x.id === Number(b.dataset.ddel));
    if (!(await confirmBox('Kaydı sil', `<b>${esc(d.name)}</b> ve ödeme geçmişi silinsin mi? (İşlemlere eklenmiş ödemeler işlemlerde kalır.)`))) return;
    await api('delete_debt', d.id); await reload(); render(); toast('Silindi');
  });
  $$('[data-pdel]', v).forEach((b) => b.onclick = async () => {
    if (!(await confirmBox('Ödemeyi sil', 'Bu ödeme kaydı silinsin mi? İşlemlere de eklendiyse oradan da silinir.'))) return;
    await api('delete_debt_payment', Number(b.dataset.pdel)); await reload(); render(); toast('Ödeme silindi');
  });
}

function debtForm(d = {}) {
  openForm({
    title: d.id ? 'Kaydı düzenle' : d.direction === 'lend' ? 'Yeni alacak' : 'Yeni borç',
    fields: [
      { key: 'direction', label: 'Tür', type: 'select', value: d.direction || 'owe', options: [['owe', '🤝 Borç – ben ödeyeceğim'], ['lend', '💰 Alacak – bana ödenecek']] },
      { key: 'name', label: 'Ne için?', value: d.name || '', placeholder: 'Örn. Ahmet\'ten aldığım borç, ihtiyaç kredisi' },
      { key: 'person', label: 'Kişi / kurum (isteğe bağlı)', value: d.person || '', placeholder: 'Örn. Ahmet, Ziraat Bankası' },
      { key: 'amount', label: 'Toplam tutar (₺)', value: d.amount ? String(d.amount).replace('.', ',') : '' },
      { key: 'due_date', label: 'Vade / son ödeme tarihi (isteğe bağlı)', type: 'date', value: d.due_date || '' },
      { key: 'note', label: 'Not (isteğe bağlı)', value: d.note || '' },
    ],
    onSave: async (vals) => {
      const amount = parseAmount(vals.amount);
      if (!(amount > 0)) throw new Error('Geçerli bir tutar gir');
      await api('save_debt', { ...d, ...vals, amount }); await reload(); render(); toast('Kaydedildi');
    },
  });
}

function debtPaymentForm(d) {
  const owe = d.direction === 'owe';
  openForm({
    title: `${owe ? 'Ödeme yap' : 'Tahsilat ekle'}: ${esc(d.name)}`,
    fields: [
      { key: 'amount', label: `Tutar (₺) – kalan ${money(d.left)}`, value: String(d.left).replace('.', ',') },
      { key: 'date', label: 'Tarih', type: 'date', value: todayStr() },
      { key: 'note', label: 'Not (isteğe bağlı)', value: '' },
      { key: 'add_tx', label: 'İşlemlere de eklensin mi?', type: 'select', value: '0', rerender: true,
        options: [['0', 'Hayır, sadece bu kayda işle'], ['1', owe ? 'Evet, gider olarak da ekle' : 'Evet, gelir olarak da ekle']] },
      { key: 'category_id', label: 'Kategori', type: 'select', show: (v) => v.add_tx === '1',
        options: () => S.data.categories.filter((c) => c.kind === (owe ? 'expense' : 'income') && !c.archived).map((c) => [c.id, `${c.icon} ${c.name}`]) },
      { key: 'method_id', label: owe ? 'Ödeme yöntemi' : 'Hangi hesaba girdi?', type: 'select', value: S.data.settings[owe ? 'lastMethod' : 'lastIncomeMethod'] || '', show: (v) => v.add_tx === '1',
        options: () => owe ? S.data.methods.filter((m) => !m.archived).map((m) => [m.id, m.name])
          : [['', '— Belirtme'], ...balanceMethods().map((m) => [m.id, `${KIND_ICON[m.kind]} ${m.name}`])] },
    ],
    onSave: async (vals) => {
      const amount = parseAmount(vals.amount);
      if (!(amount > 0)) throw new Error('Geçerli bir tutar gir');
      if (amount > d.left + 0.005) throw new Error(`Tutar kalan miktardan (${money(d.left)}) fazla olamaz`);
      await api('add_debt_payment', { debt_id: d.id, amount, date: vals.date, note: vals.note, add_tx: vals.add_tx === '1', category_id: vals.category_id, method_id: vals.method_id });
      await reload(); render(); toast(owe ? 'Ödeme kaydedildi' : 'Tahsilat kaydedildi');
    },
  });
}

// ================= ANALİZ =================
function renderAnalysis(v) {
  if (S.detail) { renderDetail(v); return; }
  const tabs = [['general', 'Genel'], ['cats', 'Kategoriler'], ['methods', 'Ödeme Yöntemleri']];
  const tabBar = `<div class="filters"><div class="seg wide" id="aTabs">${tabs.map(([k, l]) => `<button data-v="${k}" class="${S.analysisTab === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  const bindTabs = () => $$('#aTabs button').forEach((b) => b.onclick = () => { S.analysisTab = b.dataset.v; render(); });
  if (S.analysisTab !== 'general') { v.innerHTML = tabBar; renderBreakdown(v, S.analysisTab); bindTabs(); return; }
  const n = S.analysisRange;
  const months = [...Array(n)].map((_, i) => monthAdd(S.month, i - n + 1));
  const stats = months.map(monthStats);
  const totalInc = sum(stats, (s) => s.income), totalExp = sum(stats, (s) => s.expense);
  const activeMonths = stats.filter((s) => s.income || s.expense);
  const avgExp = activeMonths.length ? sum(activeMonths, (s) => s.expense) / activeMonths.length : 0;
  const rates = activeMonths.filter((s) => s.rate !== null);
  const avgRate = rates.length ? sum(rates, (s) => s.rate) / rates.length : null;
  const maxMonth = [...stats].sort((a, b) => b.expense - a.expense)[0];

  const usedCats = S.data.categories.filter((c) => c.kind === 'expense' && stats.some((s) => s.byCat.get(c.id)));
  const usedMethods = S.data.methods.filter((m) => stats.some((s) => s.byMethod.get(m.id)));
  const cur = stats[n - 1], prev = stats[n - 2];
  const prev3 = stats.slice(Math.max(0, n - 4), n - 1);
  const allExp = stats.flatMap((s) => s.exp).sort((a, b) => b.amount - a.amount).slice(0, 10);
  const incCats = S.data.categories.filter((c) => c.kind === 'income' && stats.some((s) => s.inc.some((t) => t.category_id === c.id)));

  v.innerHTML = `${tabBar}
    <div class="filters"><span class="muted">Dönem:</span>
      <div class="seg" id="aRange">${[3, 6, 12].map((k) => `<button data-v="${k}" class="${n === k ? 'on' : ''}">Son ${k} ay</button>`).join('')}</div>
      <span class="muted">${monthName(months[0])} – ${monthName(months[n - 1])}</span></div>
    <div class="grid g-4">
      <div class="kpi green"><div class="k-label">💰 Dönem Geliri</div><div class="k-value num">${money0(totalInc)}</div><div class="k-sub">aylık ort. ${money0(activeMonths.length ? totalInc / activeMonths.length : 0)}</div></div>
      <div class="kpi red"><div class="k-label">🛍️ Dönem Gideri</div><div class="k-value num">${money0(totalExp)}</div><div class="k-sub">aylık ort. ${money0(avgExp)}</div></div>
      <div class="kpi amber"><div class="k-label">🐷 Ort. Tasarruf Oranı</div><div class="k-value num">${avgRate === null ? '—' : pct(avgRate, 1)}</div><div class="k-sub">toplam birikim ${money0(totalInc - totalExp)}</div></div>
      <div class="kpi indigo"><div class="k-label">📌 En Masraflı Ay</div><div class="k-value num">${maxMonth && maxMonth.expense ? money0(maxMonth.expense) : '—'}</div><div class="k-sub">${maxMonth && maxMonth.expense ? monthName(maxMonth.month) : 'veri yok'}</div></div>
    </div>
    <div class="grid g-2">
      <div class="card"><h3>⚖️ Gelir – Gider – Net</h3><div class="chart-box"><canvas id="chIE"></canvas></div></div>
      <div class="card"><h3>🏷️ Kategorilere Göre Aylık Harcama</h3><div class="chart-box legendary"><canvas id="chCatM"></canvas></div></div>
    </div>
    <div class="grid g-2">
      <div class="card"><h3>💳 Ödeme Yöntemlerine Göre Aylık Harcama</h3><div class="chart-box legendary"><canvas id="chMethM"></canvas></div></div>
      <div class="card"><h3>🐷 Tasarruf Oranı Trendi</h3><div class="chart-box"><canvas id="chRate"></canvas></div></div>
    </div>
    <div class="grid g-2-1">
      <div class="card"><h3>🔍 Kategori Karşılaştırması <small>${monthName(S.month)} vs önceki</small></h3>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Kategori</th><th class="r">Bu ay</th><th class="r">Geçen ay</th><th class="r">Değişim</th><th class="r">Son 3 ay ort.</th><th class="r">Bütçe</th></tr></thead><tbody>
        ${usedCats.length ? usedCats.map((c) => {
          const a = cur.byCat.get(c.id) || 0, b = prev ? prev.byCat.get(c.id) || 0 : 0;
          const avg3 = prev3.length ? sum(prev3, (s) => s.byCat.get(c.id) || 0) / prev3.length : 0;
          return `<tr class="link" data-detail="cat:${c.id}"><td>${c.icon} ${esc(c.name)}</td><td class="r num"><b>${money0(a)}</b></td><td class="r num">${money0(b)}</td><td class="r">${changeBadge(a, b)}</td><td class="r num">${money0(avg3)}</td>
            <td class="r num">${c.budget ? `<span class="${a > c.budget ? 'up' : 'down'}">${money0(c.budget)}</span>` : '<span class="muted">—</span>'}</td></tr>`;
        }).join('') : `<tr><td colspan="6">${emptyBox('📭', 'Bu dönemde harcama yok')}</td></tr>`}
        </tbody></table></div>
      </div>
      <div class="card"><h3>💸 Gelir Kaynakları <small>dönem toplamı</small></h3>
        ${incCats.length ? `<div class="chart-box short"><canvas id="chInc"></canvas></div>` : emptyBox('💼', 'Bu dönemde gelir kaydı yok')}
        <h3 class="mt">🏆 En Büyük 10 Harcama</h3>
        <div class="tx-list">${allExp.map((t) => txRow(t)).join('') || emptyBox('📭', 'Yok')}</div>
      </div>
    </div>`;

  bindTxRows(v); bindTabs(); bindDetailLinks(v);
  $$('#aRange button').forEach((b) => b.onclick = () => { S.analysisRange = Number(b.dataset.v); render(); });
  const labels = months.map(monthShort);
  chart('chIE', {
    data: {
      labels, datasets: [
        { type: 'bar', label: 'Gelir', data: stats.map((s) => s.income), backgroundColor: '#34d399', borderRadius: 6, order: 2 },
        { type: 'bar', label: 'Gider', data: stats.map((s) => s.expense), backgroundColor: '#fb7185', borderRadius: 6, order: 2 },
        { type: 'line', label: 'Net', data: stats.map((s) => s.net), borderColor: '#6366f1', backgroundColor: '#6366f1', tension: .3, order: 1 },
      ],
    },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { tooltip: moneyTooltip }, scales: { y: { ticks: moneyTick }, x: { grid: { display: false } } } },
  });
  chart('chCatM', {
    type: 'bar',
    data: { labels, datasets: usedCats.map((c) => ({ label: `${c.icon} ${c.name}`, data: stats.map((s) => s.byCat.get(c.id) || 0), backgroundColor: c.color, borderRadius: 3 })) },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { tooltip: moneyTooltip, legend: { position: 'bottom', labels: { boxWidth: 12 } } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: moneyTick } } },
  });
  chart('chMethM', {
    type: 'bar',
    data: { labels, datasets: usedMethods.map((m) => ({ label: m.name, data: stats.map((s) => s.byMethod.get(m.id) || 0), backgroundColor: m.color, borderRadius: 3 })) },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { tooltip: moneyTooltip, legend: { position: 'bottom', labels: { boxWidth: 12 } } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: moneyTick } } },
  });
  chart('chRate', {
    type: 'line',
    data: { labels, datasets: [{ label: 'Tasarruf oranı', data: stats.map((s) => s.rate), borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,.15)', fill: true, tension: .3, spanGaps: true, pointRadius: 4 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => pct(c.parsed.y, 1) } } }, scales: { y: { ticks: { callback: (v) => '%' + v } }, x: { grid: { display: false } } } },
  });
  if (incCats.length) {
    const vals = incCats.map((c) => sum(stats.flatMap((s) => s.inc).filter((t) => t.category_id === c.id)));
    chart('chInc', {
      type: 'pie',
      data: { labels: incCats.map((c) => `${c.icon} ${c.name}`), datasets: [{ data: vals, backgroundColor: incCats.map((c) => c.color), borderColor: css('--panel'), borderWidth: 2 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: (c) => `${c.label}: ${money(c.parsed)}` } } } },
    });
  }
}

// ================= AY SONU ÖZETİ =================
function buildReport(month) {
  const st = monthStats(month);
  const prev = monthStats(monthAdd(month, -1));
  const items = [];
  const add = (tone, icon, html) => items.push({ tone, icon, html });
  let score = 55;
  const ongoing = st.elapsed < st.total;

  if (!st.exp.length && !st.inc.length) return { empty: true, st };

  // 1) Gelir/gider dengesi
  if (st.income > 0) {
    const r = st.rate;
    if (r >= 30) { score += 25; add('good', '🏆', `Harika bir ay! Gelirinin <b>${pct(r, 1)}</b>'ini (${money(st.net)}) kenara ayırabildin. Bu oran çok sağlıklı.`); }
    else if (r >= 15) { score += 15; add('good', '👏', `Gelirinin <b>${pct(r, 1)}</b>'i (${money(st.net)}) elinde kaldı. Gayet iyi bir tasarruf oranı.`); }
    else if (r >= 5) { score += 3; add('warn', '🙂', `Ay artıda kapandı ama tasarruf oranı <b>${pct(r, 1)}</b> ile düşük kaldı. Hedef olarak %15–20'yi düşünebilirsin.`); }
    else if (r >= 0) { score -= 8; add('warn', '😬', `Gelirin neredeyse tamamı harcandı; geriye sadece <b>${money(st.net)}</b> kaldı.`); }
    else { score -= 28; add('bad', '🚨', `Bu ay <b>${money(-st.net)}</b> açık verdin: harcamalar gelirin <b>${pct((st.expense / st.income) * 100)}</b>'i kadar.`); }
  } else {
    add('info', 'ℹ️', 'Bu ay için gelir kaydı yok; tasarruf oranı hesaplanamadı. Maaşını Ayarlar → Düzenli İşlemler kısmına eklersen her ay otomatik girilir.');
  }
  const extraInc = st.inc.filter((t) => cat(t.category_id).name !== 'Maaş');
  if (extraInc.length) add('good', '💸', `Maaş dışında <b>${extraInc.length}</b> ek gelir kaydın var, toplam <b>${money(sum(extraInc))}</b>.`);

  // 2) Önceki aya göre
  if (prev.expense > 0 && st.expense > 0) {
    const base = ongoing && st.projection ? st.projection : st.expense;
    const ch = ((base - prev.expense) / prev.expense) * 100;
    const what = ongoing ? 'Bu tempoyla ay sonunda harcaman' : 'Toplam harcaman';
    if (ch <= -10) { score += 10; add('good', '📉', `${what} geçen aya göre <b>${pct(-ch)}</b> daha az (${money0(prev.expense)} → ${money0(base)}).`); }
    else if (ch >= 20) { score -= 10; add('bad', '📈', `${what} geçen aya göre <b>${pct(ch)}</b> daha fazla (${money0(prev.expense)} → ${money0(base)}).`); }
    else add('info', '↔️', `${what} geçen ayla benzer seviyede (${money0(prev.expense)} → ${money0(base)}, ${ch >= 0 ? '+' : ''}${pct(ch)}).`);
  }

  // 3) En büyük kategori ve en çok artan kategori
  const cats = [...st.byCat.entries()].sort((a, b) => b[1] - a[1]);
  if (cats.length) {
    const [id, val] = cats[0];
    add('info', cat(id).icon, `En çok harcama <b>${esc(cat(id).name)}</b> kategorisinde: ${money(val)} (harcamaların <b>${pct((val / st.expense) * 100)}</b>'i).`);
    const top3 = cats.slice(0, 3).reduce((a, [, v]) => a + v, 0);
    if (cats.length > 3) add('info', '🎯', `İlk 3 kategori (${cats.slice(0, 3).map(([i]) => esc(cat(i).name)).join(', ')}) toplam harcamanın <b>${pct((top3 / st.expense) * 100)}</b>'ini oluşturuyor.`);
  }
  const rises = cats.map(([id, val]) => ({ id, val, p: prev.byCat.get(id) || 0 }))
    .filter((x) => x.p > 0 && x.val - x.p > 200 && (x.val - x.p) / x.p > 0.25).sort((a, b) => (b.val - b.p) - (a.val - a.p));
  if (rises.length) {
    const r = rises[0];
    add('warn', '🔺', `<b>${esc(cat(r.id).name)}</b> harcaman geçen aya göre <b>${money0(r.val - r.p)}</b> arttı (${money0(r.p)} → ${money0(r.val)}). Göz atmaya değer.`);
  }
  const drops = cats.map(([id, val]) => ({ id, val, p: prev.byCat.get(id) || 0 }));
  for (const [id, p] of prev.byCat.entries()) if (!st.byCat.has(id)) drops.push({ id, val: 0, p });
  const bestDrop = drops.filter((x) => x.p - x.val > 200 && (x.p - x.val) / x.p > 0.25).sort((a, b) => (b.p - b.val) - (a.p - a.val))[0];
  if (bestDrop && !ongoing) add('good', '🔻', `<b>${esc(cat(bestDrop.id).name)}</b> harcamanı geçen aya göre <b>${money0(bestDrop.p - bestDrop.val)}</b> azalttın. Tebrikler!`);

  // 4) Bütçeler
  const budgets = S.data.categories.filter((c) => c.kind === 'expense' && c.budget && !c.archived);
  if (budgets.length) {
    const over = budgets.filter((c) => (st.byCat.get(c.id) || 0) > c.budget);
    if (!over.length) { score += 10; add('good', '✅', `Tüm bütçe limitlerine (${budgets.length} kategori) uydun.`); }
    else {
      score -= Math.min(24, over.length * 8);
      add('bad', '⛔', `Bütçe aşımı: ${over.map((c) => `<b>${esc(c.name)}</b> (${money0((st.byCat.get(c.id) || 0) - c.budget)} fazla)`).join(', ')}.`);
    }
    if (ongoing) {
      const risky = budgets.filter((c) => { const s = st.byCat.get(c.id) || 0; return s <= c.budget && (s / st.elapsed) * st.total > c.budget; });
      if (risky.length) add('warn', '⏳', `Bu tempoyla ay sonunda limiti aşabilecek kategoriler: ${risky.map((c) => `<b>${esc(c.name)}</b>`).join(', ')}.`);
    }
  }

  // 5) Ödeme yöntemleri
  const credit = st.byKind.get('credit') || 0;
  if (credit > 0) {
    const perCard = S.data.methods.filter((m) => m.kind === 'credit' && st.byMethod.get(m.id)).map((m) => `${esc(m.name)}: ${money0(st.byMethod.get(m.id))}`).join(', ');
    const share = (credit / st.expense) * 100;
    add(share > 70 ? 'warn' : 'info', '💳', `Kredi kartlarıyla toplam <b>${money(credit)}</b> harcadın (${pct(share)}). ${perCard}. Bu tutar ekstrelerine yansıyacak; ödeme günlerini kaçırma.`);
  }
  const meal = st.byKind.get('meal') || 0;
  if (meal > 0) add('info', '🍴', `Yemek kartından (Setcard vb.) <b>${money(meal)}</b> harcandı; ortalama günde ${money0(meal / Math.max(1, st.elapsed))}.`);
  const gift = st.byKind.get('gift') || 0;
  if (gift > 0) add('info', '🎁', `Hediye çekiyle <b>${money(gift)}</b> ödedin (harcamaların ${pct((gift / st.expense) * 100)}'i).`);
  const cash = st.byKind.get('cash') || 0;
  if (cash > 0) add('info', '💵', `Nakit harcamalar: <b>${money(cash)}</b>.`);

  // 6) Günler
  const days = [...st.byDay.entries()].sort((a, b) => b[1] - a[1]);
  const noSpend = Math.max(0, st.elapsed - [...st.byDay.keys()].filter((d) => Number(d.slice(8)) <= st.elapsed).length);
  if (noSpend >= 5) { score += 5; add('good', '🌿', `<b>${noSpend}</b> gün hiç harcama yapmadın.`); }
  if (days.length) add('info', '🔥', `En pahalı gün <b>${dayLabel(days[0][0])}</b> oldu: ${money(days[0][1])}.`);
  let we = 0, weN = 0, wk = 0, wkN = 0;
  for (let d = 1; d <= st.elapsed; d++) { const ds = `${month}-${pad(d)}`; const w = weekdayIdx(ds); const val = st.byDay.get(ds) || 0; if (w >= 5) { we += val; weN++; } else { wk += val; wkN++; } }
  if (weN && wkN && wk > 0) {
    const ratio = (we / weN) / (wk / wkN);
    if (ratio > 1.5) add('info', '🎉', `Hafta sonları hafta içine göre günlük <b>${ratio.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} kat</b> daha fazla harcıyorsun.`);
  }
  const biggest = [...st.exp].sort((a, b) => b.amount - a.amount)[0];
  if (biggest) add('info', '🏷️', `En büyük tekil harcama: <b>${esc(biggest.note || cat(biggest.category_id).name)}</b> – ${money(biggest.amount)} (${dayLabel(biggest.date)}).`);

  // 7) Abonelikler
  const subCat = S.data.categories.find((c) => c.kind === 'expense' && c.name.toLocaleLowerCase('tr').includes('abonelik'));
  if (subCat && st.byCat.get(subCat.id)) {
    const s = st.byCat.get(subCat.id);
    add('info', '📺', `Abonelikler bu ay ${money(s)} tuttu; bu yılda yaklaşık <b>${money0(s * 12)}</b> eder. Kullanmadığın varsa iptal etmeyi düşünebilirsin.`);
  }
  if (ongoing && st.projection) add('info', '🔮', `Ay henüz bitmedi (${st.elapsed}/${st.total} gün). Bu hızla ay sonu tahmini harcama: <b>${money0(st.projection)}</b>${st.income ? `, tahmini kalan: <b>${money0(st.income - st.projection)}</b>` : ''}.`);

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade = score >= 85 ? ['A', 'Mükemmel', 'linear-gradient(135deg,#059669,#34d399)']
    : score >= 70 ? ['B', 'İyi', 'linear-gradient(135deg,#0891b2,#22d3ee)']
    : score >= 55 ? ['C', 'Orta', 'linear-gradient(135deg,#6366f1,#a78bfa)']
    : score >= 40 ? ['D', 'Dikkat', 'linear-gradient(135deg,#d97706,#fbbf24)']
    : ['E', 'Alarm', 'linear-gradient(135deg,#be123c,#fb7185)'];
  const headline = score >= 85 ? 'Bütçeni çok iyi yönettin, böyle devam!' : score >= 70 ? 'Genel olarak iyi bir ay geçirdin.'
    : score >= 55 ? 'Fena değil ama iyileştirilebilecek noktalar var.' : score >= 40 ? 'Harcamalar biraz kontrolden çıkmış görünüyor.' : 'Bu ay bütçe ciddi zorlandı; önümüzdeki ay için plan yapmakta fayda var.';
  return { st, items, score, grade, headline, ongoing };
}

function renderReport(v) {
  const R = buildReport(S.month);
  const note = S.data.notes[S.month] || '';
  if (R.empty) {
    v.innerHTML = `<div class="card">${emptyBox('📝', `${monthName(S.month)} için henüz kayıt yok, özet oluşturulamadı.`)}</div>`;
    return;
  }
  const st = R.st;
  const order = { bad: 0, warn: 1, good: 2, info: 3 };
  const items = [...R.items].sort((a, b) => order[a.tone] - order[b.tone]);
  v.innerHTML = `
    <div class="card" style="margin-bottom:18px">
      <div class="report-head">
        <div class="grade" style="background:${R.grade[2]}">${R.grade[0]}</div>
        <div style="flex:1">
          <div class="muted">${R.ongoing ? '⏳ Ay devam ediyor – ara değerlendirme' : '✅ Ay tamamlandı'}</div>
          <h2>${monthName(S.month)}: ${R.grade[1]} <span class="muted" style="font-size:15px;font-weight:500">(${R.score}/100 puan)</span></h2>
          <div style="font-size:15px">${R.headline}</div>
        </div>
        <div class="grid g-3 report-kpis">
          <div class="kpi green" style="padding:12px 14px"><div class="k-label">Gelir</div><div class="k-value num" style="font-size:19px">${money0(st.income)}</div></div>
          <div class="kpi red" style="padding:12px 14px"><div class="k-label">Gider</div><div class="k-value num" style="font-size:19px">${money0(st.expense)}</div></div>
          <div class="kpi indigo" style="padding:12px 14px"><div class="k-label">Net</div><div class="k-value num" style="font-size:19px">${money0(st.net)}</div></div>
        </div>
      </div>
    </div>
    <div class="grid g-2-1">
      <div class="card"><h3>💬 Değerlendirme ve Yorumlar</h3>
        ${items.map((i) => `<div class="insight t-${i.tone}"><span class="i-icon">${i.icon}</span><div>${i.html}</div></div>`).join('')}
      </div>
      <div>
        <div class="card" style="margin-bottom:18px"><h3>✍️ Kendi Notun <small>bu aya özel</small></h3>
          <textarea class="input" id="monthNote" rows="7" style="width:100%;resize:vertical" placeholder="Örn. Bu ay tatile gittim, bu yüzden eğlence harcaması yüksek...">${esc(note)}</textarea>
          <div class="flex between mt"><span class="muted" id="noteState"></span><button class="btn primary" id="saveNote">Notu kaydet</button></div>
        </div>
        <div class="card"><h3>🍩 Kategori Dağılımı</h3><div class="chart-box short legendary"><canvas id="chRepCat"></canvas></div></div>
      </div>
    </div>`;
  $('#saveNote').onclick = async () => {
    const val = $('#monthNote').value;
    await api('save_note', S.month, val);
    S.data.notes[S.month] = val;
    $('#noteState').textContent = '✓ Kaydedildi';
  };
  const cats = [...st.byCat.entries()].sort((a, b) => b[1] - a[1]);
  if (cats.length) chart('chRepCat', {
    type: 'doughnut',
    data: { labels: cats.map(([id]) => `${cat(id).icon} ${cat(id).name}`), datasets: [{ data: cats.map(([, x]) => x), backgroundColor: cats.map(([id]) => cat(id).color), borderColor: css('--panel'), borderWidth: 2 }] },
    options: { maintainAspectRatio: false, cutout: '55%', plugins: { legend: { position: 'right', labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: (c) => `${c.label}: ${money(c.parsed)}` } } } },
  });
}

// ================= AYARLAR =================
function renderSettings(v) {
  const tab = S.settingsTab || 'methods';
  const tabs = [['methods', '💳 Ödeme Yöntemleri'], ['cats', '🏷️ Kategoriler & Bütçe'], ['recurring', '🔁 Düzenli İşlemler & Faturalar'], ['data', '💾 Veri & Yedek']];
  v.innerHTML = `<div class="filters"><div class="seg" id="sTabs">${tabs.map(([k, l]) => `<button data-v="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div></div><div id="sBody"></div>`;
  $$('#sTabs button').forEach((b) => b.onclick = () => { S.settingsTab = b.dataset.v; render(); });
  const body = $('#sBody');
  ({ methods: settingsMethods, cats: settingsCats, recurring: settingsRecurring, data: settingsData })[tab](body);
}

function settingsMethods(body) {
  const ms = S.data.methods;
  body.innerHTML = `<div class="card" style="max-width:820px">
    <h3>Ödeme yöntemleri <span class="flex" style="gap:6px"><button class="btn sm" id="addGift">🎁 Hediye çeki</button><button class="btn primary sm" id="addM">＋ Yeni ekle</button></span></h3>
    <p class="muted" style="margin-top:-6px">Kredi kartlarını tek tek ekle; panelde hem kart bazında hem de “Kredi Kartları (toplam)” olarak görünür. Kullanılmayanları arşivleyebilirsin (geçmiş kayıtlar korunur).</p>
    ${ms.map((m) => `<div class="set-row ${m.archived ? 'archived' : ''}" style="--c:${m.color}">
      <div class="set-icon">${KIND_ICON[m.kind]}</div>
      <div><b>${esc(m.name)}</b> <span class="tag">${KIND_LABEL[m.kind]}</span> ${m.archived ? '<span class="tag">arşivde</span>' : ''}
        ${m.kind !== 'credit' && !m.archived ? `<button class="btn sm" data-bal="${m.id}" style="margin-left:6px">🏦 ${m.balance !== null ? 'Bakiye: ' + money(m.balance) : 'Bakiye gir'}</button>` : ''}</div>
      <button class="btn sm" data-edit="${m.id}">Düzenle</button>
      <button class="btn sm ${m.archived ? '' : 'danger'}" data-arch="${m.id}">${m.archived ? 'Geri al' : 'Arşivle'}</button>
    </div>`).join('')}</div>`;
  const form = (m = {}) => openForm({
    title: m.id ? 'Ödeme yöntemini düzenle' : 'Yeni ödeme yöntemi',
    fields: [
      { key: 'name', label: 'Ad', value: m.name || '', placeholder: 'Örn. Garanti Bonus' },
      { key: 'kind', label: 'Tür', type: 'select', value: m.kind || 'credit', options: Object.entries(KIND_LABEL) },
      { key: 'color', label: 'Renk', type: 'color', value: m.color || '#7c3aed' },
    ],
    onSave: async (vals) => { await api('save_method', { ...m, ...vals }); await reload(); render(); toast('Kaydedildi'); },
  });
  $('#addM').onclick = () => form();
  $('#addGift').onclick = () => accountForm('gift');
  $$('[data-bal]', body).forEach((b) => b.onclick = () => balanceForm(meth(Number(b.dataset.bal))));
  $$('[data-edit]', body).forEach((b) => b.onclick = () => form(meth(Number(b.dataset.edit))));
  $$('[data-arch]', body).forEach((b) => b.onclick = async () => { const m = meth(Number(b.dataset.arch)); await api('archive_method', m.id, !m.archived); await reload(); render(); });
}

function settingsCats(body) {
  const list = (kind) => S.data.categories.filter((c) => c.kind === kind).map((c) => `
    <div class="set-row ${c.archived ? 'archived' : ''}" style="--c:${c.color}">
      <div class="set-icon">${c.icon}</div>
      <div><b>${esc(c.name)}</b> ${kind === 'expense' ? (c.budget ? `<span class="tag">🎯 aylık limit ${money0(c.budget)}</span>` : '<span class="tag">limit yok</span>') : ''} ${c.archived ? '<span class="tag">arşivde</span>' : ''}</div>
      <button class="btn sm" data-edit="${c.id}">Düzenle</button>
      <button class="btn sm ${c.archived ? '' : 'danger'}" data-arch="${c.id}">${c.archived ? 'Geri al' : 'Arşivle'}</button>
    </div>`).join('');
  body.innerHTML = `<div class="grid g-2" style="align-items:start">
    <div class="card"><h3>🛍️ Gider kategorileri <button class="btn primary sm" data-add="expense">＋ Yeni</button></h3>
      <p class="muted" style="margin-top:-6px">Bir kategoriye aylık bütçe limiti koymak için “Düzenle”ye tıkla.</p>${list('expense')}</div>
    <div class="card"><h3>💰 Gelir kategorileri <button class="btn primary sm" data-add="income">＋ Yeni</button></h3>${list('income')}</div>
  </div>`;
  const form = (c) => openForm({
    title: c.id ? 'Kategoriyi düzenle' : 'Yeni kategori',
    fields: [
      { key: 'icon', label: 'Simge (emoji)', value: c.icon || '📦', placeholder: '🍕' },
      { key: 'name', label: 'Ad', value: c.name || '' },
      { key: 'color', label: 'Renk', type: 'color', value: c.color || '#6366f1' },
      ...(c.kind === 'expense' ? [{ key: 'budget', label: 'Aylık bütçe limiti (₺, boş = limitsiz)', value: c.budget ? String(c.budget).replace('.', ',') : '', placeholder: 'Örn. 5000' }] : []),
    ],
    onSave: async (vals) => {
      if ('budget' in vals) { vals.budget = vals.budget.trim() ? parseAmount(vals.budget) : null; if (Number.isNaN(vals.budget)) throw new Error('Bütçe tutarı geçersiz'); }
      await api('save_category', { ...c, ...vals }); await reload(); render(); toast('Kaydedildi');
    },
  });
  $$('[data-add]', body).forEach((b) => b.onclick = () => form({ kind: b.dataset.add }));
  $$('[data-edit]', body).forEach((b) => b.onclick = () => form(cat(Number(b.dataset.edit))));
  $$('[data-arch]', body).forEach((b) => b.onclick = async () => { const c = cat(Number(b.dataset.arch)); await api('archive_category', c.id, !c.archived); await reload(); render(); });
}

function settingsRecurring(body) {
  const rs = S.data.recurring;
  const row = (r) => {
    const c = cat(r.category_id), m = meth(r.method_id), bill = r.mode === 'bill';
    return `<div class="set-row ${r.active ? '' : 'archived'}" style="--c:${c.color}">
      <div class="set-icon">${c.icon}</div>
      <div><b>${esc(r.name)}</b> <span class="num" style="color:var(--${r.type})">${r.type === 'income' ? '+' : '−'}${money(r.amount)}</span>
        ${bill ? '<span class="tag">🧾 fatura · tahmini</span>' : ''}
        <div class="muted" style="font-size:12px">Her ayın ${r.day}. günü · ${esc(c.name)}${m ? ' · ' + esc(m.name) : ''} · ${monthName(r.start_month)}'dan beri${!bill && r.last_month ? ' · son eklenen: ' + monthName(r.last_month) : ''}${r.active ? '' : ' · durduruldu'}</div></div>
      <button class="btn sm" data-edit="${r.id}">Düzenle</button>
      <button class="btn sm danger" data-del="${r.id}">Sil</button></div>`;
  };
  const group = (title, list) => list.length ? `<div class="rec-group">${title}</div>${list.map(row).join('')}` : '';
  body.innerHTML = `<div class="card" style="max-width:1000px">
    <h3>🔁 Düzenli ödemeler, faturalar ve gelirler <button class="btn primary sm" id="addR">＋ Yeni ekle</button></h3>
    <p class="muted" style="margin-top:-6px"><b>Otomatik</b> olanlar (maaş, yan haklar, kira, abonelik) belirlediğin gün gelince uygulama açılışında kendiliğinden eklenir.
      <b>Fatura</b> olanların tutarı her ay değiştiği için otomatik eklenmez; <b>Ödeme Planı</b>'nda “Öde” deyip gerçek tutarı girersin.</p>
    ${rs.length ? group('💰 Gelirler & yan haklar', rs.filter((r) => r.type === 'income'))
      + group('🧾 Faturalar', rs.filter((r) => r.type === 'expense' && r.mode === 'bill'))
      + group('🔁 Sabit ödemeler', rs.filter((r) => r.type === 'expense' && r.mode !== 'bill'))
      : emptyBox('🔁', 'Henüz düzenli işlem yok. Örneğin maaşını ekleyerek başlayabilirsin.')}
  </div>`;
  $('#addR').onclick = () => recurringForm();
  $$('[data-edit]', body).forEach((b) => b.onclick = () => recurringForm(rs.find((r) => r.id === Number(b.dataset.edit))));
  $$('[data-del]', body).forEach((b) => b.onclick = async () => {
    if (!(await confirmBox('Düzenli işlemi sil', 'Bu düzenli işlem silinsin mi? (Daha önce eklenmiş kayıtlar silinmez.)'))) return;
    await api('delete_recurring', Number(b.dataset.del)); await reload(); render();
  });
}

// ================= KASA / HESAPLAR =================
const balanceMethods = () => S.data.methods.filter((m) => m.kind !== 'credit' && !m.archived);

function balanceForm(m = null) {
  const list = balanceMethods();
  if (!list.length) { accountForm(); return; }
  const cur = (id) => { const x = meth(Number(id)); return x && x.balance !== null ? String(x.balance).replace('.', ',') : ''; };
  const first = m || list.find((x) => x.balance === null) || list[0];
  openForm({
    title: '💰 Bakiye gir / güncelle',
    fields: [
      { key: 'method_id', label: 'Hesap', type: 'select', value: first.id, rerender: true,
        options: list.map((x) => [x.id, `${KIND_ICON[x.kind]} ${x.name}${x.balance !== null ? ' – şu an ' + money(x.balance) : ' – bakiye girilmemiş'}`]) },
      { key: 'amount', label: 'Hesapta şu an ne kadar var? (₺)', value: cur(first.id), placeholder: 'Örn. 25.000' },
    ],
    note: 'Girdiğin tutar <b>şu anki</b> bakiye kabul edilir. Bundan sonra bu hesaba eklediğin gelirler artırır, harcamalar azaltır. '
      + 'Kredi kartı ekstresi ödediğinde ya da bakiye bankayla tutmadığında buradan tekrar güncelle. Boş bırakırsan bu hesabın bakiye takibi kapanır.',
    onChange: (k, vals) => { if (k === 'method_id') vals.amount = cur(vals.method_id); },
    onSave: async (vals) => {
      const amount = vals.amount.trim() ? parseAmount(vals.amount) : null;
      if (Number.isNaN(amount)) throw new Error('Geçerli bir tutar gir (eksi olabilir)');
      await api('set_balance', Number(vals.method_id), amount);
      await reload(); render(); toast(amount === null ? 'Bakiye takibi kapatıldı' : 'Bakiye kaydedildi');
    },
  });
}

function accountForm(kind = 'debit') {
  const gift = kind === 'gift';
  openForm({
    title: gift ? '🎁 Yeni hediye çeki' : '🏦 Yeni hesap / kasa',
    fields: [
      { key: 'name', label: 'Ad', value: '', placeholder: gift ? 'Örn. Migros hediye çeki' : 'Örn. Ziraat vadesiz, Evdeki kasa, Birikim hesabı' },
      { key: 'kind', label: 'Tür', type: 'select', value: kind, options: Object.entries(KIND_LABEL).filter(([k]) => k !== 'credit') },
      { key: 'color', label: 'Renk', type: 'color', value: gift ? KIND_COLOR.gift : '#0ea5e9' },
      { key: 'amount', label: gift ? 'Çekte şu an ne kadar var? (₺)' : 'Şu anki bakiye (₺)', value: '', placeholder: gift ? 'Örn. 500' : 'Örn. 25.000' },
    ],
    onSave: async (vals) => {
      const amount = parseAmount(vals.amount);
      if (Number.isNaN(amount)) throw new Error('Geçerli bir bakiye gir');
      const id = await api('save_method', { name: vals.name, kind: vals.kind, color: vals.color });
      await api('set_balance', id, amount);
      await reload(); render(); toast(gift ? 'Hediye çeki eklendi' : 'Hesap eklendi');
    },
  });
}

/** Geçmişte başlamış, devam eden taksit */
function ongoingInstallmentForm() {
  const cards = S.data.methods.filter((m) => m.kind === 'credit' && !m.archived);
  if (!cards.length) { toast('Önce Ayarlar → Ödeme Yöntemleri kısmından bir kredi kartı ekle', 'err'); return; }
  openForm({
    title: '🔢 Devam eden taksit ekle',
    note: 'Daha önce başlamış bir taksiti ekle. Örn. Ağustos\'ta 12 taksitle aldığın telefon: ilk taksit tarihini Ağustos olarak gir; kalan taksitler gelecek aylara eklenir.',
    fields: [
      { key: 'name', label: 'Ne aldın?', value: '', placeholder: 'Örn. Telefon, Buzdolabı' },
      { key: 'amount_kind', label: 'Tutar türü', type: 'select', value: 'per', options: [['per', 'Aylık taksit tutarı'], ['total', 'Toplam fiyat']] },
      { key: 'amount', label: 'Tutar (₺)', value: '' },
      { key: 'count', label: 'Toplam taksit sayısı', type: 'number', value: 12, min: 2, max: 60 },
      { key: 'start_date', label: 'İlk taksit tarihi', type: 'date', value: `${monthAdd(thisMonth(), -3)}-${pad(Math.min(new Date().getDate(), 28))}` },
      { key: 'method_id', label: 'Kredi kartı', type: 'select', value: S.data.settings.lastMethod || '', options: cards.map((m) => [m.id, m.name]) },
      { key: 'category_id', label: 'Kategori', type: 'select', value: '', options: S.data.categories.filter((c) => c.kind === 'expense' && !c.archived).map((c) => [c.id, `${c.icon} ${c.name}`]) },
      { key: 'skip_past', label: 'Geçmiş aylardaki taksitler', type: 'select', value: '1',
        options: [['1', 'Ekleme – sadece bu ay ve sonrasını ekle (önerilen)'], ['0', 'Ekle – geçmiş ayların kayıtlarında da görünsün']] },
    ],
    preview: (v) => {
      const a = parseAmount(v.amount), n = Number(v.count);
      if (!(a > 0) || !(n >= 2) || !v.start_date) return '';
      const per = v.amount_kind === 'per' ? a : a / n, start = v.start_date.slice(0, 7), end = monthAdd(start, n - 1);
      let done = 0; for (let i = 0; i < n; i++) if (dateInMonth(monthAdd(start, i), Number(v.start_date.slice(8))) <= todayStr()) done++;
      return `💳 <b>${n} × ${money(per)}</b> = ${money(per * n)} · ${monthName(start)} → ${monthName(end)}<br>
        <span class="muted">${done} taksit ödenmiş görünüyor, <b>${n - done}</b> taksit kaldı (${money(per * (n - done))}).</span>`;
    },
    onSave: async (vals) => {
      const amount = parseAmount(vals.amount);
      if (!(amount > 0)) throw new Error('Geçerli bir tutar gir');
      const count = Number(vals.count);
      if (!(count >= 2 && count <= 60)) throw new Error('Taksit sayısı 2 ile 60 arasında olmalı');
      if (!vals.start_date) throw new Error('İlk taksit tarihini seç');
      await api('save_installment_plan', { ...vals, amount, count, skip_past: vals.skip_past === '1' });
      await reload(); render(); toast('Taksit planı eklendi');
    },
  });
}

/** Düzenli işlem / fatura / yan hak ekleme-düzenleme formu */
function recurringForm(r = {}, preset = {}) {
  r = { ...preset, ...r };
  openForm({
    title: r.id ? 'Düzenli işlemi düzenle' : r.mode === 'bill' ? 'Yeni fatura' : 'Yeni düzenli işlem',
    fields: [
      { key: 'type', label: 'Tür', type: 'select', value: r.type || 'income', options: [['income', 'Gelir (maaş, yan hak, kira geliri…)'], ['expense', 'Gider / ödeme']], rerender: true },
      { key: 'mode', label: 'Nasıl işlensin?', type: 'select', value: r.mode || 'auto',
        options: (v) => v.type === 'expense'
          ? [['auto', '🔁 Otomatik ekle – tutar her ay aynı (kira, abonelik)'], ['bill', '🧾 Fatura – tutar değişken, ödeyince ben gireceğim']]
          : [['auto', '🔁 Otomatik ekle']] },
      { key: 'name', label: 'Ad', value: r.name || '', placeholder: 'Örn. Maaş, Yemek kartı (yan hak), Elektrik, Netflix' },
      { key: 'amount', label: 'Tutar (₺) – faturalarda tahmini tutar', value: r.amount ? String(r.amount).replace('.', ',') : '' },
      { key: 'day', label: 'Ayın kaçıncı günü (faturada son ödeme günü)', type: 'number', value: r.day || 1 },
      { key: 'category_id', label: 'Kategori', type: 'select', value: r.category_id, options: (v) => S.data.categories.filter((c) => c.kind === v.type && !c.archived).map((c) => [c.id, `${c.icon} ${c.name}`]) },
      { key: 'method_id', label: 'Ödeme yöntemi / gelirin gireceği hesap', type: 'select', value: r.method_id || '',
        options: (v) => v.type === 'income'
          ? [['', '— Hesap seçme (kasa bakiyesini etkilemez)'], ...balanceMethods().map((m) => [m.id, `${KIND_ICON[m.kind]} ${m.name}`])]
          : S.data.methods.filter((m) => !m.archived).map((m) => [m.id, m.name]) },
      ...(r.id ? [{ key: 'active', label: 'Durum', type: 'select', value: r.active ? '1' : '0', options: [['1', 'Aktif'], ['0', 'Durduruldu']] }]
        : [{ key: 'start_month', label: 'Başlangıç ayı', type: 'month', value: thisMonth() }]),
    ],
    onSave: async (vals) => {
      const amount = parseAmount(vals.amount);
      if (!(amount > 0)) throw new Error('Geçerli bir tutar gir');
      await api('save_recurring', { ...r, ...vals, amount, day: Number(vals.day), active: vals.active === undefined ? true : vals.active === '1' });
      await reload(); render(); toast('Kaydedildi');
    },
  });
}

/** Panelin üstünde: ilk kurulumda yedek yükleme, sonrasında aylık yedek hatırlatması */
function dataBanner() {
  if (!S.data.transactions.length) return `<div class="info-box banner"><div><b>👋 Hoş geldin!</b> Bilgisayardaki kayıtlarını buraya taşıyabilir veya <b>＋</b> ile sıfırdan başlayabilirsin.</div><button class="btn primary sm" id="bnImport">📥 Yedekten yükle</button></div>`;
  const last = S.data.settings.lastBackup;
  if (last && last > ymd(new Date(Date.now() - 30 * 864e5))) return '';
  return `<div class="info-box banner"><div><b>💾 Yedek zamanı.</b> ${last ? `Son yedek: ${dayLabel(last)}.` : 'Bu cihazda henüz yedek almadın.'} Kayıtların yalnızca bu cihazda duruyor.</div><button class="btn primary sm" id="bnBackup">Yedek al</button></div>`;
}

/** Dosyayı iPhone paylaşım menüsüyle (Dosyalar'a Kaydet, e-posta…) ya da indirerek verir. Vazgeçilirse false döner. */
async function saveFile(name, type, content) {
  const file = new File([content], name, { type });
  if (isPhone() && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
async function exportBackup() {
  if (!(await saveFile(`muhasebeci_yedek_${todayStr()}.json`, 'application/json', await api('backup_text')))) return;
  await api('set_setting', 'lastBackup', todayStr());
  await reload(); render(); toast('Yedek hazırlandı');
}
function importBackup() {
  // iPhone, sayfaya eklenmemiş dosya kutusunun seçimini iletmeyebiliyor; bu yüzden kutu sayfada durur
  $('#filePick')?.remove();
  const inp = document.createElement('input');
  inp.type = 'file'; inp.id = 'filePick'; inp.accept = '.json,application/json';
  inp.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
  inp.addEventListener('change', async () => {
    const file = inp.files[0];
    if (!file) return;
    try { await loadBackupFile(file); }
    catch (e) { if (!e.shown) toast(`Yedek yüklenemedi: ${e.message || e}`, 'err'); }
    finally { inp.remove(); }
  });
  document.body.appendChild(inp);
  inp.click();
}
async function loadBackupFile(file) {
  toast('Dosya okunuyor…');
  const content = await file.text();
  if (S.data.transactions.length && !(await confirmBox('Yedekten geri yükle', `Bu cihazdaki <b>${S.data.transactions.length}</b> işlem ve diğer tüm veriler, seçtiğin yedekle değiştirilecek. Devam edilsin mi?`))) return;
  const n = await api('import_backup', content);
  await api('apply_recurring');
  await reload(); applyTheme(S.data.settings.theme || 'light'); render(); toast(`Yedek yüklendi: ${n} işlem`);
}

function settingsData(body) {
  const last = S.data.settings.lastBackup;
  body.innerHTML = `<div class="grid g-2" style="max-width:1000px">
    <div class="card"><h3>📱 Verilerin nerede? <small>sürüm 4</small></h3>
      <p>Tüm kayıtların yalnızca <b>bu cihazda</b> duruyor; internete gönderilmez. Toplam ${S.data.transactions.length} işlem kayıtlı.</p>
      <p class="muted">Uygulamayı ana ekrandan silersen kayıtların da silinir. Ayda bir yedek alıp iCloud Drive'a kaydet.</p>
      <p class="muted">Son yedek: <b>${last ? dayLabel(last) : 'henüz alınmadı'}</b></p></div>
    <div class="card"><h3>📤 Dışa / içe aktar</h3>
      <div class="flex" style="flex-wrap:wrap">
        <button class="btn primary" id="expJson">💾 Yedek al</button>
        <button class="btn" id="expCsv">📊 Excel için CSV</button>
        <button class="btn danger" id="impJson">📥 Yedekten geri yükle</button>
        <button class="btn" id="undoImp">↩️ Son yüklemeyi geri al</button>
      </div>
      <p class="muted" style="font-size:12px">Bilgisayardaki Muhasebeci'den alınan yedekler de yüklenebilir. Geri yükleme mevcut verilerin yerine geçer.</p></div>
  </div>`;
  $('#expJson').onclick = exportBackup;
  $('#expCsv').onclick = async () => { if (await saveFile(`muhasebeci_${todayStr()}.csv`, 'text/csv', await api('csv_text'))) toast('CSV hazırlandı'); };
  $('#impJson').onclick = importBackup;
  $('#undoImp').onclick = async () => {
    if (!(await confirmBox('Son yüklemeyi geri al', 'Veriler son yedek yüklemesinden önceki haline dönecek; o zamandan beri eklediklerin silinecek. Devam edilsin mi?'))) return;
    await api('undo_import'); await reload(); render(); toast('Önceki veriler geri getirildi');
  };
}

// ================= MODALLER =================
function openModal(html) {
  const box = $('#modalBox'), top = $('#modal').hidden ? 0 : box.scrollTop;
  box.onkeydown = null;
  box.innerHTML = html;
  $('#modal').hidden = false;
  box.scrollTop = top;
}
function closeModal() { $('#modal').hidden = true; $('#modalBox').innerHTML = ''; }
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });

function confirmBox(title, html) {
  return new Promise((resolve) => {
    openModal(`<h2>${title}</h2><div>${html}</div><div class="modal-actions"><button class="btn" id="cNo">Vazgeç</button><button class="btn primary" id="cYes">Evet</button></div>`);
    $('#cNo').onclick = () => { closeModal(); resolve(false); };
    $('#cYes').onclick = () => { closeModal(); resolve(true); };
    $('#cYes').focus();
  });
}

/** Birden çok seçenekli onay penceresi; seçilen anahtarı (veya vazgeçilirse null) döner. */
function choiceBox(title, html, options) {
  return new Promise((resolve) => {
    openModal(`<h2>${title}</h2><div>${html}</div><div class="modal-actions">
      <button class="btn" id="cNo" style="margin-right:auto">Vazgeç</button>
      ${options.map(([k, l], i) => `<button class="btn ${i === options.length - 1 ? 'danger' : ''}" data-choice="${k}">${l}</button>`).join('')}</div>`);
    $('#cNo').onclick = () => { closeModal(); resolve(null); };
    $$('[data-choice]').forEach((b) => b.onclick = () => { closeModal(); resolve(b.dataset.choice); });
  });
}

function openForm({ title, fields, onSave, note = '', preview = null, onChange = null }) {
  const vals = Object.fromEntries(fields.map((f) => [f.key, f.value ?? '']));
  const draw = () => {
    openModal(`<h2>${title}<button class="x" id="fx">×</button></h2>
      ${note ? `<div class="info-box">${note}</div>` : ''}
      ${fields.filter((f) => !f.show || f.show(vals)).map((f) => {
        let input;
        if (f.type === 'select') {
          const opts = typeof f.options === 'function' ? f.options(vals) : f.options;
          if (!opts.some(([k]) => String(k) === String(vals[f.key]))) vals[f.key] = opts.length ? opts[0][0] : '';
          input = `<select class="input" data-k="${f.key}">${opts.map(([k, l]) => `<option value="${k}" ${String(k) === String(vals[f.key]) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
        } else if (f.type === 'color') {
          input = `<input type="color" data-k="${f.key}" value="${esc(vals[f.key])}" style="width:70px;height:38px;border:0;background:none">`;
        } else {
          input = `<input class="input" data-k="${f.key}" type="${f.type || 'text'}" value="${esc(vals[f.key])}" placeholder="${esc(f.placeholder || '')}" ${f.type === 'number' ? `min="${f.min ?? 1}" max="${f.max ?? 31}"` : ''}>`;
        }
        return `<div class="field"><label>${f.label}</label>${input}</div>`;
      }).join('')}
      ${preview ? `<div class="info-box mt" id="fPrev">${preview(vals)}</div>` : ''}
      <div class="modal-actions"><button class="btn" id="fCancel">Vazgeç</button><button class="btn primary" id="fSave">Kaydet</button></div>`);
    const refresh = () => { if (preview) { const h = preview(vals); $('#fPrev').innerHTML = h; $('#fPrev').hidden = !h; } };
    refresh();
    $$('[data-k]').forEach((el) => {
      el.addEventListener('input', () => { vals[el.dataset.k] = el.value; refresh(); });
      el.addEventListener('change', () => {
        vals[el.dataset.k] = el.value;
        const f = fields.find((x) => x.key === el.dataset.k);
        if (onChange) onChange(f.key, vals);
        if (f.rerender) draw(); else refresh();
      });
    });
    $('#fx').onclick = $('#fCancel').onclick = closeModal;
    $('#fSave').onclick = async () => {
      try { await onSave({ ...vals }); closeModal(); } catch (e) { if (!e.shown) toast(e.message || String(e), 'err'); }
    };
    const first = $('#modalBox input[data-k]:not([type=color])'); if (first && !drawn && !isPhone()) first.focus();
    drawn = true;
  };
  let drawn = false;
  draw();
}

/** İşlem ekleme / düzenleme penceresi */
function openTxModal(tx = null, preset = {}) {
  const lastType = tx ? tx.type : (preset.type || 'expense');
  const defMethod = (type) => Number(S.data.settings[type === 'income' ? 'lastIncomeMethod' : 'lastMethod']) || null;
  const st = {
    id: tx?.id, type: lastType,
    amount: tx ? String(tx.amount).replace('.', ',') : preset.amount ? String(preset.amount).replace('.', ',') : '',
    date: tx?.date || preset.date || (S.month === thisMonth() ? todayStr() : `${S.month}-01`),
    category_id: tx?.category_id || preset.category_id || null,
    method_id: tx ? tx.method_id : preset.method_id || defMethod(lastType),
    note: tx?.note || preset.note || '',
    recurring_id: preset.recurring_id || null,
    installments: preset.installments || 1,
  };
  let drawn = false;
  const isCredit = () => (meth(st.method_id) || {}).kind === 'credit';
  if (st.installments > 1 && !isCredit()) st.method_id = (S.data.methods.find((m) => m.kind === 'credit' && !m.archived) || {}).id || st.method_id;
  const instPlan = tx?.installment_id ? S.data.instById[tx.installment_id] : null;
  const instPreview = () => {
    const n = Number(st.installments), amount = parseAmount(st.amount);
    if (n <= 1) return '';
    const start = (st.date || todayStr()).slice(0, 7);
    return `💳 <b>${n} × ${amount > 0 ? money(amount / n) : '…'}</b> · ${monthName(start)} → ${monthName(monthAdd(start, n - 1))}<br>
      <span class="muted">Girdiğin tutar <b>toplam</b> fiyattır; ${n} eşit parçaya bölünüp her aya bir taksit eklenir.</span>`;
  };
  const draw = () => {
    const cats = S.data.categories.filter((c) => c.kind === st.type && (!c.archived || c.id === st.category_id));
    if (!cats.some((c) => c.id === st.category_id)) st.category_id = cats[0]?.id || null;
    const methods = S.data.methods.filter((m) => (!m.archived || m.id === st.method_id) && (st.type === 'expense' || m.kind !== 'credit'));
    if (!methods.some((m) => m.id === st.method_id)) st.method_id = st.type === 'expense' ? methods[0]?.id || null : null;
    const showInst = st.type === 'expense' && !tx && !st.recurring_id && isCredit();
    const yesterday = ymd(new Date(Date.now() - 864e5));
    openModal(`
      <h2>${tx ? 'İşlemi düzenle' : 'Yeni işlem'}<button class="x" id="tx-x">×</button></h2>
      ${preset.info ? `<div class="info-box">${preset.info}</div>` : ''}
      ${instPlan ? `<div class="info-box">🔢 Bu kayıt <b>${esc(instPlan.name || cat(instPlan.category_id).name)}</b> taksit planının <b>${tx.inst_no}/${instPlan.count}</b>. taksiti (toplam ${money(instPlan.total)}). Değişiklik yalnızca bu taksiti etkiler.</div>` : ''}
      <div class="type-toggle">
        <button class="expense ${st.type === 'expense' ? 'on' : ''}" data-type="expense">🛍️ Gider / Harcama</button>
        <button class="income ${st.type === 'income' ? 'on' : ''}" data-type="income">💰 Gelir</button>
      </div>
      <input class="amount-input num" id="tx-amount" placeholder="0,00 ₺" value="${esc(st.amount)}" inputmode="decimal" autocomplete="off">
      <div class="field"><label>Kategori</label><div class="pick-grid">
        ${cats.map((c) => `<button class="pick ${c.id === st.category_id ? 'on' : ''}" style="--c:${c.color}" data-cat="${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}
      </div></div>
      ${st.type === 'expense' ? `<div class="field"><label>Ödeme yöntemi</label><div class="pick-grid">
        ${methods.map((m) => `<button class="pick ${m.id === st.method_id ? 'on' : ''}" style="--c:${m.color}" data-meth="${m.id}">${KIND_ICON[m.kind]} ${esc(m.name)}${m.kind === 'gift' && m.balance !== null ? ` <span class="muted num">${money0(m.balance)}</span>` : ''}</button>`).join('')}
      </div></div>` : `<div class="field"><label>Hangi hesaba girdi? <span style="text-transform:none;font-weight:400">(kasa bakiyesi için)</span></label><div class="pick-grid">
        <button class="pick ${!st.method_id ? 'on' : ''}" style="--c:#94a3b8" data-meth="0">— Belirtme</button>
        ${methods.map((m) => `<button class="pick ${m.id === st.method_id ? 'on' : ''}" style="--c:${m.color}" data-meth="${m.id}">${KIND_ICON[m.kind]} ${esc(m.name)}${m.balance !== null ? ` <span class="muted num">${money0(m.balance)}</span>` : ''}</button>`).join('')}
      </div></div>`}
      ${showInst ? `<div class="field"><label>Taksit</label>
        <div class="flex"><select class="input" id="tx-inst" style="width:190px">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18, 24, 36].map((n) => `<option value="${n}" ${n === Number(st.installments) ? 'selected' : ''}>${n === 1 ? 'Peşin (tek çekim)' : n + ' taksit'}</option>`).join('')}
        </select><div id="inst-prev" class="inst-prev">${instPreview()}</div></div>
        <div class="muted" style="font-size:12px;margin-top:6px">Daha önce başlamış bir taksit mi? <a href="#" id="tx-ongoing">Devam eden taksit ekle →</a></div></div>` : ''}
      <div class="row2">
        <div class="field"><label>Tarih</label><input class="input" type="date" id="tx-date" value="${st.date}">
          <div class="quick-dates"><button class="btn sm" data-qd="${todayStr()}">Bugün</button><button class="btn sm" data-qd="${yesterday}">Dün</button></div></div>
        <div class="field"><label>Açıklama / Not</label><input class="input" id="tx-note" value="${esc(st.note)}" placeholder="Örn. Migros alışverişi"></div>
      </div>
      <div class="modal-actions">
        ${tx ? '<button class="btn danger" id="tx-del" style="margin-right:auto">🗑 Sil</button>' : ''}
        <button class="btn" id="tx-cancel">Vazgeç</button>
        ${tx ? '' : '<button class="btn" id="tx-save-new">Kaydet ve yeni ekle</button>'}
        <button class="btn primary" id="tx-save">Kaydet <kbd style="background:rgba(255,255,255,.25)">Enter</kbd></button>
      </div>`);
    const amt = $('#tx-amount');
    if (!drawn) { amt.focus({ preventScroll: true }); amt.setSelectionRange(amt.value.length, amt.value.length); }
    drawn = true;
    const refreshInst = () => { if ($('#inst-prev')) $('#inst-prev').innerHTML = instPreview(); };
    amt.oninput = () => { st.amount = amt.value; refreshInst(); };
    $('#tx-note').oninput = (e) => { st.note = e.target.value; };
    $('#tx-date').onchange = (e) => { st.date = e.target.value; refreshInst(); };
    if ($('#tx-inst')) $('#tx-inst').onchange = (e) => { st.installments = Number(e.target.value); refreshInst(); };
    $$('[data-type]').forEach((b) => b.onclick = () => { st.type = b.dataset.type; st.category_id = null; st.method_id = defMethod(st.type); draw(); });
    $$('[data-cat]').forEach((b) => b.onclick = () => { st.category_id = Number(b.dataset.cat); $$('[data-cat]').forEach((x) => x.classList.toggle('on', x === b)); });
    $$('[data-meth]').forEach((b) => b.onclick = () => { st.method_id = Number(b.dataset.meth) || null; draw(); });
    if ($('#tx-ongoing')) $('#tx-ongoing').onclick = (e) => { e.preventDefault(); ongoingInstallmentForm(); };
    $$('[data-qd]').forEach((b) => b.onclick = () => { st.date = b.dataset.qd; $('#tx-date').value = st.date; refreshInst(); });
    $('#tx-x').onclick = $('#tx-cancel').onclick = closeModal;
    $('#tx-save').onclick = () => save(false);
    if ($('#tx-save-new')) $('#tx-save-new').onclick = () => save(true);
    if ($('#tx-del')) $('#tx-del').onclick = async () => { if (!(await deleteTx(tx))) draw(); };
    $('#modalBox').onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); save(false); } };
  };
  const save = async (again) => {
    const amount = parseAmount(st.amount);
    if (!(amount > 0)) { toast('Geçerli bir tutar gir (örn. 149,90)', 'err'); $('#tx-amount').focus(); return; }
    if (!st.category_id) { toast('Bir kategori seç', 'err'); return; }
    if (!st.date) { toast('Tarih seç', 'err'); return; }
    const n = st.type === 'expense' && !tx && isCredit() ? Number(st.installments) || 1 : 1;
    const payload = { ...st, amount, installments: n, method_id: st.method_id || null };
    await api('save_transaction', payload);
    const key = st.type === 'income' ? 'lastIncomeMethod' : 'lastMethod';
    if (st.method_id || st.type === 'income') { api('set_setting', key, st.method_id || ''); S.data.settings[key] = String(st.method_id || ''); }
    await reload();
    toast(tx ? 'İşlem güncellendi' : n > 1 ? `${n} taksit eklendi: ${n} × ${money(amount / n)}`
      : `${st.type === 'income' ? 'Gelir' : 'Harcama'} eklendi: ${money(amount)}`);
    if (st.date.slice(0, 7) !== S.month && !tx) S.month = st.date.slice(0, 7);
    render();
    if (again) { Object.assign(st, { amount: '', note: '', installments: 1, recurring_id: null }); preset.info = null; drawn = false; draw(); } else closeModal();
    const g = meth(st.method_id);
    if (st.type === 'expense' && g && g.kind === 'gift' && g.balance < 0) toast(`${g.name}: çekteki tutar ${money(-g.balance)} aşıldı`, 'err');
  };
  draw();
}

// ================= başlangıç =================
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#themeToggle').textContent = theme === 'dark' ? '☀️ Açık tema' : '🌙 Koyu tema';
}

function bindShell() {
  $$('#nav a').forEach((a) => a.onclick = () => go(a.dataset.page));
  $('#prevMonth').onclick = () => { S.month = monthAdd(S.month, -1); render(); };
  $('#nextMonth').onclick = () => { S.month = monthAdd(S.month, 1); render(); };
  $('#thisMonth').onclick = () => { S.month = thisMonth(); render(); };
  $('#sideAdd').onclick = $('#tabAdd').onclick = () => openTxModal();
  $$('#tabbar [data-page]').forEach((a) => a.onclick = () => go(a.dataset.page));
  $('#tabMore').onclick = () => {
    const pages = [['daily', '📅'], ['plan', '⏰'], ['debts', '🤝'], ['report', '📝'], ['settings', '⚙️']];
    openModal(`<h2>Menü<button class="x" id="mx">×</button></h2><div class="more-list">${pages.map(([k, i]) => `<button data-go="${k}"><span>${i}</span>${PAGES[k].title}</button>`).join('')}
      <button id="mTheme">${$('#themeToggle').innerHTML}</button></div>`);
    $('#mx').onclick = closeModal;
    $$('[data-go]').forEach((b) => b.onclick = () => { closeModal(); go(b.dataset.go); });
    $('#mTheme').onclick = () => { closeModal(); $('#themeToggle').click(); };
  };
  $('#themeToggle').onclick = () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(t); api('set_setting', 'theme', t); render();
  };
  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
    if (!$('#modal').hidden || typing || e.ctrlKey || e.altKey) return;
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openTxModal(); }
    if (e.key === 'ArrowLeft') { S.month = monthAdd(S.month, -1); render(); }
    if (e.key === 'ArrowRight') { S.month = monthAdd(S.month, 1); render(); }
  });
}

async function start() {
  bindShell();
  await api('apply_recurring');
  await reload();
  applyTheme(S.data.settings.theme || 'light');
  render();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  // Telefonda uygulama arka planda açık kalabilir: yeni güne geçildiyse düzenli işlemleri ekle ve ekranı yenile
  let day = todayStr();
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || day === todayStr() || !$('#modal').hidden) return;
    if (S.month === day.slice(0, 7)) S.month = thisMonth();
    day = todayStr();
    await api('apply_recurring'); await reload(); render();
  });
}
start().catch((e) => { $('#view').textContent = `Uygulama açılamadı: ${e.message}`; });
