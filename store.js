/* Muhasebeci – kayıt katmanı (masaüstündeki app.py'nin karşılığı).
   Veriler yalnızca bu cihazda, IndexedDB içinde tek bir belge olarak durur. */
'use strict';
(function (root) {
  const APP_NAME = 'Muhasebeci';
  const METHOD_KINDS = ['cash', 'meal', 'gift', 'credit', 'debit', 'other'];
  const TABLES = ['categories', 'methods', 'transactions', 'recurring', 'installments', 'debts', 'debt_payments'];

  const EXPENSE_CATS = [['Market', '🛒', '#10b981'], ['Online Alışveriş', '🛍️', '#06b6d4'], ['Yemek', '🍽️', '#f97316'], ['Ulaşım', '🚌', '#3b82f6'], ['Benzin', '⛽', '#b45309'], ['Giyim', '👕', '#ec4899'],
    ['Abonelik', '📺', '#8b5cf6'], ['Faturalar', '💡', '#eab308'], ['Ev / Kira', '🏠', '#0ea5e9'], ['Sağlık', '💊', '#ef4444'],
    ['Eğlence', '🎉', '#d946ef'], ['Kişisel Bakım', '💇', '#14b8a6'], ['Eğitim', '📚', '#6366f1'], ['Diğer', '📦', '#94a3b8']];
  const INCOME_CATS = [['Maaş', '💼', '#16a34a'], ['Ek Gelir', '💸', '#0891b2'], ['Hediye / Harçlık', '🎁', '#db2777'],
    ['İade', '↩️', '#7c3aed'], ['Diğer Gelir', '🪙', '#ca8a04'], ['Yan Haklar', '🎟️', '#0d9488']];
  const METHODS = [['Nakit', 'cash', '#22c55e'], ['Yemek Kartı', 'meal', '#f59e0b'], ['Kredi Kartı', 'credit', '#7c3aed']];

  // ---------- yardımcılar ----------
  const pad = (n) => String(n).padStart(2, '0');
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const isoStamp = (d) => `${isoDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const round2 = (v) => Math.round(v * 100) / 100;
  const text = (v) => String(v ?? '').trim();
  const fail = (msg) => { throw new Error(msg); };
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && isoDate(new Date(`${s}T12:00:00`)) === s;
  const monthAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const dateInMonth = (ym, day) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(Math.min(day, new Date(y, m, 0).getDate()))}`; };
  const nextId = (list) => list.reduce((a, x) => Math.max(a, x.id), 0) + 1;
  const nextSort = (list) => list.reduce((a, x) => Math.max(a, x.sort || 0), 0) + 1;
  const insert = (list, row) => { const r = { id: nextId(list), ...row }; list.push(r); return r; };
  const byId = (list, id) => list.find((x) => x.id === Number(id));
  const positive = (v) => { const a = round2(Number(v) || 0); return a > 0 ? a : fail('Tutar sıfırdan büyük olmalı'); };
  const validDate = (v) => (isDate(String(v || '')) ? String(v) : fail('Geçerli bir tarih seç'));

  function splitAmount(total, n) {
    const cents = Math.round(total * 100), base = Math.floor(cents / n);
    return Array.from({ length: n }, (_, i) => (base + (i ? 0 : cents - base * n)) / 100);
  }

  // ---------- belge ----------
  function emptyDoc() {
    const d = { notes: {}, settings: {} };
    for (const t of TABLES) d[t] = [];
    return d;
  }
  function seedGift(d) {
    // Hediye çeki yöntemi bir kez eklenir; kullanıcı sonra adını değiştirebilir veya arşivleyebilir
    if (d.settings.seed_gift) return;
    if (!d.methods.some((m) => m.kind === 'gift')) addMethod(d, 'Hediye Çeki', 'gift', '#e11d74');
    d.settings.seed_gift = '1';
  }
  /** Eski belgelere bir kez: Benzin ve Online Alışveriş eklenir; Teknoloji ve Hediye kaldırılır (kaydı varsa silinmez, arşivlenir). */
  function updateCategories(d) {
    if (d.settings.seed_cats2) return;
    const find = (name) => d.categories.find((c) => c.kind === 'expense' && c.name === name);
    for (const [name, after] of [['Online Alışveriş', 'Market'], ['Benzin', 'Ulaşım']]) {
      if (find(name)) { find(name).archived = 0; continue; }
      const [, icon, color] = EXPENSE_CATS.find((c) => c[0] === name), prev = find(after);
      const sort = prev ? prev.sort + 1 : nextSort(d.categories.filter((c) => c.kind === 'expense'));
      d.categories.forEach((c) => { if (c.kind === 'expense' && c.sort >= sort) c.sort++; });
      insert(d.categories, { name, kind: 'expense', icon, color, budget: null, sort, archived: 0 });
    }
    for (const c of ['Teknoloji', 'Hediye'].map(find).filter(Boolean)) {
      if ([d.transactions, d.recurring, d.installments].some((l) => l.some((x) => x.category_id === c.id))) c.archived = 1;
      else d.categories = d.categories.filter((x) => x !== c);
    }
    d.settings.seed_cats2 = '1';
  }
  function addMethod(d, name, kind, color) {
    return insert(d.methods, { name, kind, color, sort: nextSort(d.methods), archived: 0, opening_balance: null, opening_date: null, opening_at: null });
  }
  function newDoc() {
    const d = emptyDoc();
    for (const [kind, list] of [['expense', EXPENSE_CATS], ['income', INCOME_CATS]]) {
      list.forEach(([name, icon, color], sort) => insert(d.categories, { name, kind, icon, color, budget: null, sort, archived: 0 }));
    }
    METHODS.forEach((m) => addMethod(d, ...m));
    seedGift(d);
    updateCategories(d);
    return d;
  }

  function cleanTx(d, t) {
    if (!['income', 'expense'].includes(t.type)) fail('Geçersiz işlem türü');
    const c = byId(d.categories, t.category_id) || fail('Bir kategori seç');
    const m = t.method_id ? byId(d.methods, t.method_id) || fail('Ödeme yöntemi bulunamadı') : null;
    if (t.type === 'expense' && !m) fail('Harcama için ödeme yöntemi seçmelisin');
    return { type: t.type, amount: positive(t.amount), date: validDate(t.date), category_id: c.id, method_id: m ? m.id : null, note: text(t.note) };
  }
  const addTx = (d, row, now) => insert(d.transactions, { recurring_id: null, installment_id: null, inst_no: null, ...row, created_at: isoStamp(now) });
  const requireCredit = (d, id) => { if ((byId(d.methods, id) || {}).kind !== 'credit') fail('Taksit sadece kredi kartı ile yapılabilir'); };
  const cleanupInstallments = (d) => {
    const used = new Set(d.transactions.map((t) => t.installment_id));
    d.installments = d.installments.filter((p) => used.has(p.id));
  };
  function createInstallments(d, { name, total, count, tx, skipBefore = null }, now) {
    if (!(Number.isInteger(count) && count >= 2 && count <= 60)) fail('Taksit sayısı 2 ile 60 arasında olmalı');
    const plan = insert(d.installments, { name, total, count, start_date: tx.date, category_id: tx.category_id, method_id: tx.method_id, created_at: isoStamp(now) });
    let first = null;
    splitAmount(total, count).forEach((amount, i) => {
      const ym = monthAdd(tx.date.slice(0, 7), i);
      if (skipBefore && ym < skipBefore) return;
      const r = addTx(d, { ...tx, amount, note: name, date: dateInMonth(ym, Number(tx.date.slice(8))), installment_id: plan.id, inst_no: i + 1 }, now);
      first = first || r.id;
    });
    if (!first) fail('Bu planın tüm taksitleri geçmişte kalmış');
    return first;
  }

  function applyRecurring(d, now) {
    const today = isoDate(now);
    for (const r of d.recurring) {
      if (!r.active || r.mode !== 'auto') continue;
      let month = r.last_month ? monthAdd(r.last_month, 1) : r.start_month;
      for (; dateInMonth(month, r.day) <= today; month = monthAdd(month, 1)) {
        addTx(d, { type: r.type, amount: r.amount, date: dateInMonth(month, r.day), category_id: r.category_id, method_id: r.method_id, note: `${r.name} (düzenli)`, recurring_id: r.id }, now);
        r.last_month = month;
      }
    }
  }

  // ---------- işlemler: (belge, zaman, ...parametreler) ----------
  const OPS = {
    apply_recurring: (d, now) => { applyRecurring(d, now); return true; },
    set_setting: (d, now, key, value) => { d.settings[key] = String(value); return true; },
    save_note: (d, now, month, note) => { d.notes[month] = String(note); return true; },

    save_transaction(d, now, t) {
      const tx = cleanTx(d, t);
      if (t.id) { Object.assign(byId(d.transactions, t.id) || fail('İşlem bulunamadı'), tx); return Number(t.id); }
      const n = Number(t.installments || 1);
      if (n !== 1) {
        if (tx.type !== 'expense') fail('Taksit sadece harcamalar için kullanılabilir');
        requireCredit(d, tx.method_id);
        return createInstallments(d, { name: tx.note, total: tx.amount, count: n, tx }, now);
      }
      return addTx(d, { ...tx, recurring_id: t.recurring_id ? Number(t.recurring_id) : null }, now).id;
    },
    delete_transaction(d, now, id) {
      d.transactions = d.transactions.filter((t) => t.id !== Number(id));
      d.debt_payments = d.debt_payments.filter((p) => p.transaction_id !== Number(id));
      cleanupInstallments(d);
      return true;
    },
    save_installment_plan(d, now, p) {
      const name = text(p.name) || fail('Taksit için bir ad gir');
      const count = Number(p.count), amount = positive(p.amount);
      const total = round2(p.amount_kind === 'per' ? amount * count : amount);
      const tx = cleanTx(d, { type: 'expense', amount: total, date: p.start_date, category_id: p.category_id, method_id: p.method_id });
      requireCredit(d, tx.method_id);
      createInstallments(d, { name, total, count, tx, skipBefore: p.skip_past ? isoDate(now).slice(0, 7) : null }, now);
      return true;
    },
    delete_installment(d, now, id, from = null) {
      d.transactions = d.transactions.filter((t) => t.installment_id !== Number(id) || (from && t.date < from));
      cleanupInstallments(d);
      return true;
    },

    save_debt(d, now, x) {
      if (!['owe', 'lend'].includes(x.direction)) fail('Geçersiz borç türü');
      const row = { direction: x.direction, name: text(x.name) || fail('Borç için bir ad gir'), person: text(x.person), amount: positive(x.amount), due_date: x.due_date ? validDate(x.due_date) : null, note: text(x.note) };
      if (x.id) Object.assign(byId(d.debts, x.id) || fail('Borç bulunamadı'), row);
      else insert(d.debts, { ...row, created_at: isoStamp(now) });
      return true;
    },
    delete_debt(d, now, id) {
      d.debt_payments = d.debt_payments.filter((p) => p.debt_id !== Number(id));
      d.debts = d.debts.filter((x) => x.id !== Number(id));
      return true;
    },
    add_debt_payment(d, now, p) {
      const debt = byId(d.debts, p.debt_id) || fail('Borç bulunamadı');
      const amount = positive(p.amount), date = validDate(p.date), note = text(p.note);
      let txId = null;
      if (p.add_tx) {
        const owe = debt.direction === 'owe';
        const tx = cleanTx(d, { type: owe ? 'expense' : 'income', amount, date, category_id: p.category_id, method_id: p.method_id,
          note: `${debt.name} (${owe ? 'borç ödemesi' : 'alacak tahsilatı'})${note ? ' – ' + note : ''}` });
        txId = addTx(d, tx, now).id;
      }
      insert(d.debt_payments, { debt_id: debt.id, amount, date, note, transaction_id: txId });
      return true;
    },
    delete_debt_payment(d, now, id) {
      const p = byId(d.debt_payments, id);
      if (p && p.transaction_id) d.transactions = d.transactions.filter((t) => t.id !== p.transaction_id);
      d.debt_payments = d.debt_payments.filter((x) => x !== p);
      return true;
    },

    save_category(d, now, c) {
      const row = { name: text(c.name) || fail('Kategori adı boş olamaz'), icon: c.icon || '📦', color: c.color || '#64748b', budget: Number(c.budget) || null };
      if (c.id) Object.assign(byId(d.categories, c.id) || fail('Kategori bulunamadı'), row);
      else {
        if (!['income', 'expense'].includes(c.kind)) fail('Geçersiz kategori türü');
        insert(d.categories, { ...row, kind: c.kind, sort: nextSort(d.categories.filter((x) => x.kind === c.kind)), archived: 0 });
      }
      return true;
    },
    archive_category: (d, now, id, on = true) => { byId(d.categories, id).archived = on ? 1 : 0; return true; },

    save_method(d, now, m) {
      const name = text(m.name) || fail('Ödeme yöntemi adı boş olamaz');
      if (!METHOD_KINDS.includes(m.kind)) fail('Geçersiz ödeme türü');
      const color = m.color || '#64748b';
      if (!m.id) return addMethod(d, name, m.kind, color).id;
      const old = byId(d.methods, m.id) || fail('Ödeme yöntemi bulunamadı');
      Object.assign(old, { name, kind: m.kind, color });
      if (m.kind === 'credit') old.opening_balance = null;
      return old.id;
    },
    set_balance(d, now, id, amount) {
      const m = byId(d.methods, id) || fail('Hesap bulunamadı');
      if (amount === null) { Object.assign(m, { opening_balance: null, opening_date: null, opening_at: null }); return true; }
      if (m.kind === 'credit') fail('Kredi kartları için bakiye tutulmaz');
      Object.assign(m, { opening_balance: round2(Number(amount)), opening_date: isoDate(now), opening_at: isoStamp(now) });
      return true;
    },
    archive_method: (d, now, id, on = true) => { byId(d.methods, id).archived = on ? 1 : 0; return true; },

    save_recurring(d, now, r) {
      const name = text(r.name) || fail('Düzenli işlem adı boş olamaz');
      const { type, amount, category_id, method_id } = cleanTx(d, { ...r, date: isoDate(now) });
      const day = Number(r.day || 1);
      if (!(Number.isInteger(day) && day >= 1 && day <= 31)) fail('Gün 1 ile 31 arasında olmalı');
      const mode = type === 'income' ? 'auto' : r.mode || 'auto';
      if (!['auto', 'bill'].includes(mode)) fail('Geçersiz düzenli işlem modu');
      const row = { name, type, amount, day, category_id, method_id, mode, active: r.active === false || r.active === 0 ? 0 : 1 };
      if (r.id) {
        const old = byId(d.recurring, r.id) || fail('Düzenli işlem bulunamadı');
        if (old.mode === 'bill' && mode === 'auto') {
          // Faturadan otomatiğe geçerken geçmiş ayları tekrar eklememek için
          const paid = d.transactions.filter((t) => t.recurring_id === old.id).map((t) => t.date.slice(0, 7));
          row.last_month = [old.last_month, ...paid, monthAdd(isoDate(now).slice(0, 7), -1)].filter(Boolean).sort().pop();
        }
        Object.assign(old, row);
      } else {
        const start = String(r.start_month || isoDate(now).slice(0, 7));
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start)) fail('Başlangıç ayı geçersiz');
        insert(d.recurring, { ...row, start_month: start, last_month: null });
      }
      applyRecurring(d, now);
      return true;
    },
    delete_recurring(d, now, id) { d.recurring = d.recurring.filter((r) => r.id !== Number(id)); return true; },
  };

  // ---------- görünüm, dışa / içe aktarma ----------
  const bySort = (a, b) => (a.sort - b.sort) || (a.id - b.id);
  function view(doc) {
    const d = structuredClone(doc);
    d.categories.sort((a, b) => a.kind.localeCompare(b.kind) || bySort(a, b));
    d.methods.sort(bySort);
    d.transactions.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    d.installments.sort((a, b) => b.start_date.localeCompare(a.start_date) || b.id - a.id);
    d.debt_payments.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    return d;
  }
  const toBackup = (doc) => JSON.stringify({ app: APP_NAME, version: 3, ...doc }, null, 1);
  /** Yedek metnini doğrular ve belgeye çevirir (masaüstü yedekleri dahil). Bozuksa hata verir, hiçbir şeyi değiştirmez. */
  function fromBackup(str) {
    let data;
    try { data = JSON.parse(str); } catch { fail('Dosya okunamadı; geçerli bir yedek dosyası değil'); }
    if (!data || data.app !== APP_NAME) fail('Bu dosya bir Muhasebeci yedeği değil');
    const d = emptyDoc();
    for (const t of TABLES) {
      if (data[t] !== undefined && !Array.isArray(data[t])) fail('Yedek dosyası bozuk');
      d[t] = (data[t] || []).map((r) => ({ ...r }));
    }
    if (!d.categories.length || !d.methods.length) fail('Yedek dosyası eksik');
    d.methods.forEach((m) => { for (const k of ['opening_balance', 'opening_date', 'opening_at']) m[k] = m[k] ?? null; });
    d.recurring.forEach((r) => { r.mode = r.mode || 'auto'; });
    d.debts.forEach((x) => { x.person = x.person || ''; x.note = x.note || ''; });
    d.debt_payments.forEach((x) => { x.note = x.note || ''; });
    const cats = new Set(d.categories.map((c) => c.id)), meths = new Set(d.methods.map((m) => m.id));
    for (const t of d.transactions) {
      t.note = t.note || '';
      if (!(t.amount > 0) || !isDate(t.date) || !cats.has(t.category_id) || (t.method_id && !meths.has(t.method_id))) fail('Yedekteki bazı işlemler bozuk; yükleme yapılmadı');
    }
    d.notes = { ...(data.notes || {}) };
    d.settings = { ...(data.settings || {}) };
    seedGift(d);
    updateCategories(d);
    return d;
  }
  function toCsv(doc) {
    const c = new Map(doc.categories.map((x) => [x.id, x.name])), m = new Map(doc.methods.map((x) => [x.id, x.name]));
    const q = (v) => (/[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [...doc.transactions].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
      .map((t) => [t.date, t.type === 'income' ? 'Gelir' : 'Gider', t.amount.toFixed(2).replace('.', ','), c.get(t.category_id) || '', m.get(t.method_id) || '', t.note].map(q).join(';'));
    return '\ufeff' + ['Tarih;Tür;Tutar;Kategori;Ödeme;Not', ...lines].join('\r\n') + '\r\n';
  }

  // ---------- IndexedDB ----------
  let dbp = null;
  const openDb = () => dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open('muhasebeci', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { dbp = null; no(r.error); };
  }));
  /** Belgeyi okur, fn ile değiştirir ve aynı veritabanı işleminde geri yazar; hata olursa hiçbir şey yazılmaz. */
  async function update(fn) {
    const db = await openDb();
    return new Promise((ok, no) => {
      const tx = db.transaction('kv', 'readwrite'), kv = tx.objectStore('kv');
      let result, error;
      const get = kv.get('doc');
      get.onsuccess = () => {
        try { const doc = get.result || newDoc(); updateCategories(doc); const next = fn(doc, kv); result = next.result; kv.put(next.doc || doc, 'doc'); }
        catch (e) { error = e; tx.abort(); }
      };
      tx.oncomplete = () => ok(result);
      tx.onabort = tx.onerror = () => no(error || tx.error || new Error('Kayıt yapılamadı'));
    });
  }

  const call = (name, ...args) => update((d) => ({ result: OPS[name](d, new Date(), ...args) }));
  const api = {
    get_state: () => update((d) => ({ result: view(d) })),
    backup_text: () => update((d) => ({ result: toBackup(d) })),
    csv_text: () => update((d) => ({ result: toCsv(d) })),
    // Geri yüklemeden önceki veriler "onceki" adıyla saklanır; undo_import ile geri alınabilir
    import_backup: (str) => { const next = fromBackup(str); return update((d, kv) => { kv.put(structuredClone(d), 'onceki'); return { doc: next, result: next.transactions.length }; }); },
    async undo_import() {
      const db = await openDb();
      const old = await new Promise((ok, no) => { const r = db.transaction('kv').objectStore('kv').get('onceki'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      if (!old) fail('Geri alınacak bir yükleme yok');
      return update((d, kv) => { kv.delete('onceki'); return { doc: old, result: true }; });
    },
  };
  for (const name of Object.keys(OPS)) api[name] = (...args) => call(name, ...args);

  root.Store = { api, OPS, newDoc, updateCategories, fromBackup, toBackup, toCsv, view, splitAmount };
  if (typeof module !== 'undefined') module.exports = root.Store;
})(typeof window !== 'undefined' ? window : globalThis);
