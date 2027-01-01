/* Muhasebeci – kategori ve ödeme yöntemi analizleri */
'use strict';

/** S.detail anahtarı: "cat:ID" kategori, "method:ID" tek ödeme yöntemi, "kind:TÜR" bir türün tamamı */
function detailTarget(key) {
  const [type, id] = key.split(':');
  if (type === 'cat') {
    const c = S.data.catById[id];
    return c && { type, key, name: c.name, icon: c.icon, color: c.color, income: c.kind === 'income', budget: c.budget, match: (t) => t.category_id === c.id };
  }
  if (type === 'method') {
    const m = S.data.methById[id];
    return m && { type, key, name: m.name, icon: KIND_ICON[m.kind], color: m.color, method: m, match: (t) => t.type === 'expense' && t.method_id === m.id };
  }
  return KIND_LABEL[id] && { type, key, name: `${KIND_LABEL[id]} (toplam)`, icon: KIND_ICON[id], color: KIND_COLOR[id], match: (t) => t.type === 'expense' && (meth(t.method_id) || {}).kind === id };
}
function openDetail(key) { S.page = 'analysis'; S.detail = key; render(); $('#view').scrollTop = 0; }
function bindDetailLinks(root) {
  $$('[data-detail]', root).forEach((el) => {
    el.setAttribute('role', 'button'); el.tabIndex = 0;
    el.onclick = (e) => { if (!e.target.closest('button') || e.target.closest('button') === el) openDetail(el.dataset.detail); };
    el.onkeydown = (e) => { if (e.key === 'Enter' && e.target === el) { e.preventDefault(); openDetail(el.dataset.detail); } };
  });
}

const rangeMonths = (n) => [...Array(n)].map((_, i) => monthAdd(S.month, i - n + 1));
const rangeSeg = (id) => `<div class="seg" id="${id}">${[3, 6, 12].map((k) => `<button data-v="${k}" class="${S.analysisRange === k ? 'on' : ''}">${k} ay</button>`).join('')}</div>`;
const bindRange = (id) => $$(`#${id} button`).forEach((b) => b.onclick = () => { S.analysisRange = Number(b.dataset.v); render(); });

/** Ortalama: kayıt tutulan ve tamamlanmış aylar üzerinden; öyle ay yoksa kayıtlı tüm aylar */
function monthlyAverage(months, values) {
  const used = months.map((m, i) => ({ m, v: values[i] })).filter((x) => x.m <= thisMonth() && txIn(x.m).length);
  const done = used.filter((x) => x.m < thisMonth());
  const base = done.length ? done : used;
  return { value: base.length ? sum(base, (x) => x.v) / base.length : 0, months: base.length };
}

/** Kategoriler / Ödeme yöntemleri sekmesi: tıklanınca detayı açılan sıralı liste */
function renderBreakdown(v, tab) {
  const months = rangeMonths(S.analysisRange);
  const txs = months.flatMap(txIn);
  const exp = txs.filter((t) => t.type === 'expense');
  const section = (title, list, key) => {
    const total = sum(list), groups = [...groupSum(list, key).entries()].sort((a, b) => b[1] - a[1]);
    const rows = groups.map(([k, val]) => {
      const T = detailTarget(k); if (!T) return '';
      const perMonth = months.map((m) => sum(txIn(m).filter(T.match))), max = Math.max(...perMonth, 1);
      return `<div class="break-row" style="--c:${T.color}" data-detail="${k}">
        <div class="tx-icon">${T.icon}</div>
        <div style="min-width:0"><div class="flex between"><b>${esc(T.name)}</b><b class="num">${money(val)}</b></div>
          <div class="bar-bg solo"><div class="bar-fill" style="width:${(val / groups[0][1]) * 100}%"></div></div>
          <div class="muted small">toplamın ${pct((val / total) * 100, 1)} · ${list.filter(T.match).length} işlem${T.method && T.method.balance !== null ? ` · kalan ${money(T.method.balance)}` : ''}</div></div>
        <div class="spark" title="Aylık seyir">${perMonth.map((x) => `<i style="height:${Math.max(6, (x / max) * 100)}%;opacity:${x ? 1 : .25}"></i>`).join('')}</div>
        <span class="muted chev">›</span></div>`;
    }).join('');
    return `<div class="card" style="margin-bottom:18px"><h3>${title} <small class="num">${money(total)}</small></h3>${rows || emptyBox('📭', 'Bu dönemde kayıt yok')}</div>`;
  };
  v.innerHTML += `<div class="filters">${rangeSeg('bRange')}<span class="muted">${monthName(months[0])} – ${monthName(S.month)}</span></div>
    <p class="muted hint">Ayrıntılı analizi için bir satıra dokun.</p>`
    + (tab === 'cats'
      ? section('🛍️ Gider kategorileri', exp, (t) => `cat:${t.category_id}`) + section('💰 Gelir kategorileri', txs.filter((t) => t.type === 'income'), (t) => `cat:${t.category_id}`)
      : section('💳 Ödeme yöntemleri', exp, (t) => `method:${t.method_id}`) + section('🗂️ Türlere göre', exp, (t) => `kind:${(meth(t.method_id) || {}).kind || 'other'}`));
  bindRange('bRange');
  bindDetailLinks(v);
}

function renderDetail(v) {
  const T = detailTarget(S.detail);
  if (!T) { S.detail = null; renderAnalysis(v); return; }
  const months = rangeMonths(S.analysisRange);
  const perMonth = months.map((m) => sum(txIn(m).filter(T.match)));
  const txs = months.flatMap((m) => txIn(m).filter(T.match));
  const total = sum(txs);
  const all = sum(months.flatMap(T.income ? incomesIn : expensesIn));
  const cur = perMonth[perMonth.length - 1], prevM = monthAdd(S.month, -1);
  const prevTx = txIn(prevM).filter(T.match), prev = sum(prevTx);
  const avg = monthlyAverage(months, perMonth);
  const word = T.income ? 'gelir' : 'harcama';
  const badge = T.income ? changeBadge(cur, prev).replace(/class="(up|down)"/, (_, k) => `class="${k === 'up' ? 'down' : 'up'}"`) : changeBadge(cur, prev);

  // Kırılım: kategori → ödeme yöntemleri, ödeme yöntemi → kategoriler
  const other = T.type === 'cat' ? (t) => (t.method_id ? `method:${t.method_id}` : '') : (t) => `cat:${t.category_id}`;
  const parts = [...groupSum(txs, other).entries()].sort((a, b) => b[1] - a[1]);
  const notes = new Map();
  for (const t of txs) {
    const label = t.note || cat(t.category_id).name, k = label.toLocaleLowerCase('tr');
    const x = notes.get(k) || { label, n: 0, total: 0 }; x.n++; x.total += t.amount; notes.set(k, x);
  }
  const topNotes = [...notes.values()].sort((a, b) => b.total - a.total).slice(0, 8);
  const biggest = [...txs].sort((a, b) => b.amount - a.amount).slice(0, 8);
  const wd = Array(7).fill(0); txs.forEach((t) => { wd[weekdayIdx(t.date)] += t.amount; });
  const bars = (rows) => `<div class="legend-list">${rows.map((r) => `<div class="legend-row ${r.key ? 'link' : ''}" style="--c:${r.color}" ${r.key ? `data-detail="${r.key}"` : ''}>
      <span>${r.icon}</span><span class="ellipsis">${esc(r.name)}</span><b class="num">${money0(r.val)}</b><span class="pct">${pct((r.val / total) * 100, 1)}</span>
      <div class="bar-bg"><div class="bar-fill" style="width:${(r.val / rows[0].val) * 100}%"></div></div></div>`).join('')}</div>`;

  // Kısa yorumlar
  const ins = [];
  if (txs.length) {
    const topI = perMonth.indexOf(Math.max(...perMonth)), topW = wd.indexOf(Math.max(...wd));
    if (perMonth.filter(Boolean).length > 1) ins.push(['📌', `En yüksek ay <b>${monthName(months[topI])}</b>: ${money(perMonth[topI])}.`]);
    if (txs.length >= 5) ins.push(['📅', `En çok <b>${WD_LONG[topW]}</b> günleri ${T.income ? 'gelir geliyor' : 'harcıyorsun'}: toplamın <b>${pct((wd[topW] / total) * 100)}</b>'i.`]);
    if (parts.length > 1 && parts[0][0]) ins.push(['🧩', `En büyük pay <b>${esc(detailTarget(parts[0][0]).name)}</b>: ${money(parts[0][1])} (${pct((parts[0][1] / total) * 100, 1)}).`]);
    if (avg.value && S.month < thisMonth()) { const ch = ((cur - avg.value) / avg.value) * 100; if (Math.abs(ch) >= 10) ins.push([ch > 0 ? '📈' : '📉', `${monthName(S.month)}, aylık ortalamandan <b>${pct(Math.abs(ch))}</b> ${ch > 0 ? 'yüksek' : 'düşük'}.`]); }
  }
  const last = T.method && T.method.balance !== null
    ? ['🏦 Kalan Bakiye', money(T.method.balance), 'bugün itibarıyla']
    : ['🧾 İşlem Başına', money(txs.length ? total / txs.length : 0), `${txs.length} işlem`];

  v.innerHTML = `
    <div class="filters"><button class="btn" id="dBack">‹ Geri</button>${rangeSeg('dRange')}</div>
    <div class="detail-head" style="--c:${T.color}"><div class="tx-icon">${T.icon}</div><div><h2>${esc(T.name)}</h2><div class="muted">${monthName(months[0])} – ${monthName(S.month)}</div></div></div>
    <div class="grid g-4">
      <div class="card stat"><div class="muted">${monthName(S.month)}</div><div class="s-value num">${money(cur)}</div><div class="muted small">geçen ay ${money0(prev)} ${badge}</div></div>
      <div class="card stat"><div class="muted">Dönem Toplamı</div><div class="s-value num">${money(total)}</div><div class="muted small">tüm ${word}ların ${pct(all ? (total / all) * 100 : 0, 1)}</div></div>
      <div class="card stat"><div class="muted">Aylık Ortalama</div><div class="s-value num">${money(avg.value)}</div><div class="muted small">${avg.months} ay üzerinden</div></div>
      <div class="card stat"><div class="muted">${last[0]}</div><div class="s-value num">${last[1]}</div><div class="muted small">${last[2]}</div></div>
    </div>
    ${T.budget ? `<div class="card" style="margin-bottom:18px"><h3>🎯 ${monthName(S.month)} Bütçesi</h3>${budgetRow(T, cur, monthStats(S.month))}</div>` : ''}
    ${!txs.length ? `<div class="card">${emptyBox('📭', `Bu dönemde ${word} yok. Daha uzun bir dönem seçebilirsin.`)}</div>` : `
    ${ins.length ? `<div class="card" style="margin-bottom:18px"><h3>💬 Öne Çıkanlar</h3>${ins.map(([i, h]) => `<div class="insight t-info"><span class="i-icon">${i}</span><div>${h}</div></div>`).join('')}</div>` : ''}
    <div class="grid g-2">
      <div class="card"><h3>📊 Aylık Seyir</h3><div class="chart-box"><canvas id="dMonth"></canvas></div></div>
      <div class="card"><h3>📈 Ay İçinde Birikim ${prevTx.length ? '<small>geçen ayla karşılaştırma</small>' : ''}</h3><div class="chart-box"><canvas id="dCum"></canvas></div></div>
    </div>
    <div class="grid g-2">
      <div class="card"><h3>${T.type === 'cat' ? (T.income ? '🏦 Hangi Hesaba Girdi?' : '💳 Neyle Ödendi?') : '🏷️ Nereye Harcandı?'}</h3>
        ${bars(parts.map(([k, val]) => { const x = k && detailTarget(k); return x ? { key: k, icon: x.icon, name: x.name, color: x.color, val } : { icon: '❔', name: 'Belirtilmemiş', color: '#94a3b8', val }; }))}</div>
      <div class="card"><h3>📅 Haftanın Günleri <small>dönem toplamı</small></h3><div class="chart-box short"><canvas id="dWd"></canvas></div></div>
    </div>
    <div class="grid g-2" style="align-items:start">
      <div class="card"><h3>🔎 En Çok Tekrarlanan / Tutan Açıklamalar</h3>${bars(topNotes.map((x) => ({ icon: '•', name: x.n > 1 ? `${x.label} (${x.n} kez)` : x.label, color: T.color, val: x.total })))}</div>
      <div class="card"><h3>🏆 En Büyük İşlemler</h3><div class="tx-list">${biggest.map((t) => txRow(t)).join('')}</div></div>
    </div>`}`;

  $('#dBack').onclick = () => { S.detail = null; render(); $('#view').scrollTop = 0; };
  bindRange('dRange'); bindTxRows(v); bindDetailLinks(v);
  if (!txs.length) return;

  const base = { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false } };
  const scales = { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: moneyTick } };
  const line = (label, value, dash) => ({ type: 'line', label, data: months.map(() => value), borderColor: css('--muted'), backgroundColor: css('--muted'), borderDash: dash, borderWidth: 2, pointRadius: 0, pointHitRadius: 0, order: 1 });
  chart('dMonth', {
    data: { labels: months.map(monthShort), datasets: [
      { type: 'bar', label: T.income ? 'Gelir' : 'Harcama', data: perMonth, backgroundColor: T.color, borderRadius: 4, maxBarThickness: 44, order: 2 },
      line('Ortalama', avg.value, [6, 4]), ...(T.budget ? [line('Bütçe', T.budget, [2, 3])] : []),
    ] },
    options: { ...base, plugins: { tooltip: moneyTooltip, legend: { position: 'bottom', labels: { boxWidth: 12 } } }, scales },
  });
  const cumulative = (month, list) => {
    const by = groupSum(list, (t) => t.date), end = month === thisMonth() ? new Date().getDate() : month > thisMonth() ? 0 : 31;
    let run = 0;
    return [...Array(31)].map((_, i) => (i < daysIn(month) && i < end ? (run += by.get(`${month}-${pad(i + 1)}`) || 0) : null));
  };
  chart('dCum', {
    type: 'line',
    data: { labels: [...Array(31)].map((_, i) => i + 1), datasets: [
      { label: monthName(S.month), data: cumulative(S.month, txIn(S.month).filter(T.match)), borderColor: T.color, backgroundColor: T.color, borderWidth: 3, pointRadius: S.month === thisMonth() && new Date().getDate() < 3 ? 4 : 0, stepped: true },
      ...(prevTx.length ? [{ label: monthName(prevM), data: cumulative(prevM, prevTx), borderColor: css('--muted'), backgroundColor: css('--muted'), borderWidth: 2, borderDash: [5, 4], pointRadius: 0, stepped: true }] : []),
    ] },
    options: { ...base, plugins: { tooltip: { callbacks: { title: (i) => `Ayın ${i[0].label}. günü`, ...moneyTooltip.callbacks } }, legend: { position: 'bottom', labels: { boxWidth: 12 } } }, scales },
  });
  chart('dWd', {
    type: 'bar',
    data: { labels: WD_SHORT, datasets: [{ label: 'Toplam', data: wd, backgroundColor: T.color, borderRadius: 4, maxBarThickness: 36 }] },
    options: { ...base, plugins: { legend: { display: false }, tooltip: moneyTooltip }, scales },
  });
}
