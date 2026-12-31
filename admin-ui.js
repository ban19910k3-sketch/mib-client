// Panel admina (widoczny tylko dla konta admina; uprawnienia sprawdza baza).
// Tylko po polsku — panel widzi wyłącznie właściciel.
(() => {
  const { h, msg, fmtDate, itemImage } = window.mibUI;
  const mibConfirm = (t, o) => window.mibConfirm(t, o); // okno potwierdzenia w launcherze (confirm() psuje pisanie w Electronie na Windowsie)
  const ERR = {
    emote_new: 'Nowej emotki nie da się dodać w panelu — jej ruch jest w modzie i launcherze. Przy emotkach ze sklepu zmienisz nazwę, cenę i rzadkość.',
    min_version_invalid: 'Wersja w postaci 1.2.0 (trzy liczby z kropkami).',
    bad_mod_invalid: 'Id moda: małe litery, cyfry, _ . - (do 64 znaków); wersja gry jak 1.21 albo 1.21.11; powód od 3 do 200 znaków.',
    bad_mod_missing: 'Tego wpisu już nie ma.',
    config_key: 'Nieznane ustawienie.',
    poll_question_invalid: 'Pytanie: od 5 do 200 znaków.',
    poll_options_invalid: 'Ankieta potrzebuje od 2 do 6 odpowiedzi, każda do 80 znaków.',
    poll_end_past: 'Koniec ankiety musi być w przyszłości.',
    poll_has_votes: 'Ktoś już zagłosował — możesz zmienić pytanie i datę końca, ale nie odpowiedzi.',
    poll_missing: 'Tej ankiety już nie ma.',
    not_admin: 'To konto nie jest adminem.',
    cosmetic_id_invalid: 'ID przedmiotu: 2–32 znaki, tylko małe litery, cyfry i _ (np. cape_turniej).',
    cosmetic_name_invalid: 'Nazwa przedmiotu musi mieć od 1 do 40 znaków.',
    cosmetic_type_invalid: 'Nieznany rodzaj przedmiotu.',
    aura_id_invalid: 'Wybierz ruch aury: ID aury kończy się na _souls, _pumpkins, _ghosts albo _magic.',
    cosmetic_in_use: 'Tego przedmiotu nie można usunąć: mają go gracze albo są do niego kody.',
    cosmetic_missing: 'Najpierw dodaj ten przedmiot w zakładce Kosmetyki.',
    rarity_invalid: 'Nieznana rzadkość.', role_invalid: 'Nieznana rola.', mute_minutes: 'Pomocnik może wyciszyć najwyżej na 24 godziny.', ban_days: 'Ban czasowy: od 1 do 365 dni.', appeal_missing: 'To odwołanie jest już rozpatrzone.', broadcast_minutes: 'Komunikat: od 1 minuty do 1 dnia.', discount_end: 'Rabat musi kończyć się w przyszłości.', discount_invalid: 'Rabat: od 5 do 90%.', refund_invalid: 'Tego wpisu nie da się zwrócić.', refund_done: 'Ten zakup jest już zwrócony.', refund_claimed: 'Znajomy odebrał już ten prezent — zabierz go ręcznie w Przedmiotach.', name_missing: 'Tej nazwy już nie ma.', message_empty: 'Wpisz tytuł i treść.', message_long: 'Za długi komunikat (najwyżej 200 znaków).', colors_invalid: 'Kolory: najwyżej 8 tekstur PNG.',
    codes_invalid: 'Kody: od 1 do 100 naraz, użyć od 1 do 100 000, MiB Coins od 0 do 1 000 000, data końca w przyszłości; kod o własnej nazwie tylko jeden.',
    code_name_invalid: 'Nazwa kodu: 4–24 znaki, litery A–Z, cyfry i myślnik.',
    code_exists: 'Taki kod już istnieje. Wybierz inną nazwę.',
    code_empty: 'Kod musi coś dawać: wybierz przedmiot albo wpisz liczbę MiB Coins.',
    warn_reason: 'Wpisz powód (najwyżej 300 znaków). Gracz go zobaczy.',
    cannot_ban_admin: 'Konta admina nie można ostrzec ani zbanować.',
    already_banned: 'Ten gracz ma już bana.',
    report_missing: 'Tego zgłoszenia już nie ma.',
    cannot_delete_admin: 'Nie można usunąć konta admina.',
    announcement_missing: 'Ta aktualność została już usunięta.',
    texture_not_png: 'To nie jest plik PNG.',
    texture_size: 'Tekstura musi mieć 64×32 piksele (albo 128×64, 256×128, 512×256). Animowana: klatki 64×32 jedna pod drugą, najwyżej 32 (np. 64×128 to 4 klatki).',
    texture_too_big: 'Plik jest za duży (najwyżej 100 KB).',
    idea_missing: 'Ten pomysł został już usunięty.',
    idea_rewarded: 'Ten pomysł jest już nagrodzony.',
    idea_reply_long: 'Odpowiedź może mieć najwyżej 500 znaków.',
    gift_message_long: 'Wiadomość może mieć najwyżej 200 znaków.',
    player_missing: 'Tego gracza już nie ma.',
    coins_amount: 'Podaj liczbę coinsów inną niż 0 (najwyżej milion). Minus zabiera coinsy.',
    coins_not_enough: 'Gracz nie ma tylu coinsów, żeby je zabrać.',
    shop_url_invalid: 'Link do sklepu musi zaczynać się od https:// i mieć najwyżej 300 znaków.',
    price_invalid: 'Cena: liczba coinsów od 1 do 1 000 000 (puste = nie na sprzedaż).',
    offer_name_invalid: 'Nazwa oferty musi mieć od 1 do 40 znaków.',
    offer_items_invalid: 'Zaznacz od 1 do 20 przedmiotów.',
    offer_end_past: 'Koniec oferty musi być w przyszłości.',
    offer_missing: 'Tej oferty już nie ma.',
    theme_missing: 'Nie ma takiego motywu.',
    theme_date_invalid: 'Data: MM-DD (np. 12-01) albo dni od Wielkanocy: E-7, E+2.',
    theme_items_invalid: 'Któregoś przedmiotu z kolekcji nie ma już w katalogu.',
    theme_bonus_invalid: 'Dodatek do nagrody dziennej: od 0 do 1000 coinsów.',
    advent_day_invalid: 'Dzień kalendarza: od 1 do 24.',
    advent_empty: 'Każdy dzień kalendarza musi coś dawać: coinsy albo przedmiot.',
  };
  // Prezent dla gracza: kosmetyk i wiadomość (gracz odbiera w launcherze przyciskiem „Odbierz”); idea = nagroda za ten pomysł
  async function giftForm(user, idea, done, owned = []) {
    const cos = await allWithTextures();
    const pick = h('select', { class: 'gift-pick', 'aria-label': 'Kosmetyk' }, ...cos.filter(c => !owned.some(o => o.id === c.id)).map(c => h('option', { value: c.id }, c.name + ' (' + (TYPES[c.type] || c.type) + ')')));
    const note = h('input', { class: 'gift-note', maxlength: 200, placeholder: idea ? 'Wiadomość, np. Dzięki za znalezienie błędu z czatem!' : 'Wiadomość dla gracza (nieobowiązkowa)' });
    const send = h('button', { class: 'b', type: 'button', on: { click: async () => {
      if (!pick.value) return toast('Najpierw dodaj przedmiot w zakładce Kosmetyki.', 1);
      send.disabled = true;
      const r = await call('admin_gift', { p_user: user, p_cosmetic: pick.value, p_message: note.value, p_idea: idea || null });
      send.disabled = false;
      if (failed(r)) return toast(err(r), 1);
      toast('Prezent wysłany. Gracz odbierze go w launcherze.');
      done();
    } } }, idea ? 'Wyślij nagrodę' : 'Wyślij prezent');
    return h('div', { class: 'row gift-form' }, pick, note, send, pickPreview(pick, cos));
  }
  const err = r => (r && ERR[r.error]) || msg(r && r.error || 'unknown', r && r.detail);
  const call = (fn, args) => mib.call('prof:admin', { fn, args });
  const failed = r => r && !Array.isArray(r) && r.error;
  const TYPES = { cape: 'Peleryna', hat: 'Czapka', mask: 'Maska', wings: 'Skrzydła', aura: 'Aura', pet: 'Pet', tail: 'Ogon', back: 'Plecak', emote: 'Emotka' };
  const TYPES_MANY = { cape: 'Peleryny', hat: 'Czapki', mask: 'Maski', wings: 'Skrzydła', aura: 'Aury', pet: 'Pety', tail: 'Ogony', back: 'Plecaki', emote: 'Emotki' };
  const SOURCES = { code: 'kod', admin: 'od admina', gift: 'prezent', shop: 'sklep', theme: 'nagroda świąteczna', advent: 'kalendarz adwentowy', founder: 'pierwsze 1000 graczy' };
  const coins = n => Number(n || 0).toLocaleString('pl-PL');
  // Ruch cząsteczek aury: końcówka ID (launcher i mod znają tylko te)
  const MOTIONS = { souls: 'Unoszą się z ziemi (dusze, serca, bańki)', pumpkins: 'Krążą i lecą w górę, z iskrami', ghosts: 'Trzy krążą wokół (duszki, prezenty, bloki)',
    magic: 'Spirala iskier w górę', snow: 'Opadają z góry (śnieg, płatki, konfetti)', burst: 'Fajerwerki nad głową' };
  const copy = async t => toast(await window.mibUI.copyText(t) ? 'Skopiowano' : 'Nie udało się skopiować');
  let tab = 'home';
  // Jeden podgląd 3D na cały panel (każdy nowy SkinViewer zajmuje kontekst WebGL)
  let capeCanvas = null, capeViewer = null, capeLast = [];
  // Podgląd 3D przedmiotu na postaci (peleryna, skrzydła, czapka jak hełm, aura; animowane też się ruszają)
  function capePreview(dataUrl, type = 'cape', id = '') {
    if (!capeCanvas) capeCanvas = h('canvas', { width: 180, height: 220, class: 'cape3d', hidden: true });
    capeLast = [dataUrl, type, id];
    try {
      if (dataUrl && !capeViewer) {
        // bez kontekstu WebGL (mib3d w ui.js): nowe płótno w tym samym miejscu i ten sam przedmiot
        capeViewer = mib3d.view({ canvas: capeCanvas, width: 180, height: 220 }, () => {
          const c = h('canvas', { width: 180, height: 220, class: 'cape3d', hidden: capeCanvas.hidden });
          capeCanvas.replaceWith(c); capeCanvas = c; mib3d.drop(capeViewer); capeViewer = null;
          capePreview(...capeLast);
        });
        capeViewer.autoRotate = true; capeViewer.autoRotateSpeed = 0.8;
        mib.call('skin', 'MHF_Steve').then(s => capeViewer.loadSkin(s)).catch(() => {});
      }
      if (capeViewer) window.mibDress(capeViewer, dataUrl ? window.mibOutfit([{ type, id, texture: dataUrl }]) : {});
      capeCanvas.hidden = !dataUrl;
    } catch { capeCanvas.hidden = true; }
    return capeCanvas;
  }

  // Podgląd przedmiotu przy jego wyborze (od 0.28.0): miniatura obok listy, a po wybraniu postać 3D w tym przedmiocie
  // (jedna na cały panel, przenoszona tam, gdzie ostatnio wybierano). stage: miejsce na postać, gdy lista jest w wąskim wierszu.
  function pickPreview(select, all, stage) {
    const box = h('span', { class: 'pick-prev' });
    itemChooser(select, all);
    const show = big => {
      const c = all.find(x => x.id === select.value), tex = c && (c.texture || c.image_url);
      box.replaceChildren();
      if (big && c && tex) (stage || box).append(capePreview(tex, c.type, c.id));
      else if (big && stage) stage.replaceChildren();
    };
    select.addEventListener('change', () => show(true));
    show(false);
    return box;
  }

  // Wybór przedmiotu (od 0.37.0): zamiast długiej listy przycisk z wybraną rzeczą, a po kliknięciu okno z kafelkami
  // (miniatury), rodzajami i szukaniem. Lista <select> zostaje ukryta pod spodem: wartość, zdarzenie change i podgląd 3D jak dotąd.
  let pickKind = 'all', pickQuery = '';
  const texOf = c => c.texture || c.image_url;
  function itemChooser(select, all) {
    select.hidden = true;
    const btn = h('button', { type: 'button', class: 'ipick', 'aria-haspopup': 'dialog', on: { click: () => openPicker(select, all, btn) } });
    const draw = () => {
      const c = all.find(x => x.id === select.value), opt = select.selectedOptions[0];
      btn.replaceChildren(h('i', { class: 'ipick-i', 'aria-hidden': 'true' }, c && texOf(c) ? window.mibUI.itemImage({ ...c, imageUrl: texOf(c) }, 2) : c ? '◆' : '∅'),
        h('span', { class: 'ipick-t' }, h('b', {}, c ? c.name : opt ? opt.textContent : 'Brak przedmiotów'), h('small', {}, c ? TYPES[c.type] || c.type : 'kliknij, żeby wybrać')),
        h('span', { class: 'ipick-c', 'aria-hidden': 'true' }, 'Zmień'));
      btn.disabled = !select.options.length;
    };
    select.addEventListener('change', draw);
    new MutationObserver(draw).observe(select, { childList: true }); // listy wypełniane później (np. kody)
    draw();
    // przycisk w miejscu listy, gdy ta trafi do strony
    let tries = 0;
    const place = () => { if (!select.isConnected) return ++tries < 600 && requestAnimationFrame(place); if (select.nextSibling !== btn) select.after(btn); };
    place();
  }
  function openPicker(select, all, from) {
    const old = document.getElementById('ipk'); if (old) old.remove();
    const items = [...select.options].filter(o => o.value).map(o => all.find(c => c.id === o.value) || { id: o.value, name: o.textContent, type: '' });
    const empty = [...select.options].find(o => !o.value);
    const kinds = ['all', ...Object.keys(TYPES).filter(t => items.some(c => c.type === t))];
    if (!kinds.includes(pickKind)) pickKind = 'all';
    const q = h('input', { type: 'search', id: 'ipk-q', placeholder: 'Szukaj po nazwie albo ID…', value: pickQuery, 'aria-label': 'Szukaj przedmiotu' });
    const bar = h('div', { class: 'kinds ipk-kinds', role: 'group', 'aria-label': 'Rodzaj' });
    const grid = h('div', { class: 'ipk-grid', id: 'ipk-grid' }), count = h('small', { class: 'mut ipk-n' });
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      const c = e.target._c;
      e.target.querySelector('.ipk-i').replaceChildren(texOf(c) ? window.mibUI.itemImage({ ...c, imageUrl: texOf(c) }, 4) : '◆');
    }), { root: grid, rootMargin: '240px' });
    const close = () => { io.disconnect(); ov.remove(); document.removeEventListener('keydown', key, true); from.focus(); };
    const choose = v => { select.value = v; select.dispatchEvent(new Event('change')); close(); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const tile = c => {
      const t = h('button', { type: 'button', class: 'ipk-t' + (c.id === select.value ? ' on' : ''), 'data-id': c.id, title: c.name + ' — ' + c.id, on: { click: () => choose(c.id) } },
        h('i', { class: 'ipk-i', 'aria-hidden': 'true' }), h('b', {}, c.name), h('small', {}, TYPES[c.type] || c.type || ''));
      t._c = c; io.observe(t);
      return t;
    };
    function draw() {
      const needle = q.value.trim().toLowerCase();
      const match = c => !needle || (c.name + ' ' + c.id).toLowerCase().includes(needle);
      bar.replaceChildren(...kinds.map(k => {
        const n = items.filter(c => (k === 'all' || c.type === k) && match(c)).length;
        return h('button', { type: 'button', class: 'kind' + (k === pickKind ? ' on' : '') + (n ? '' : ' none'), 'data-k': k, 'aria-pressed': String(k === pickKind),
          on: { click: () => { pickKind = k; draw(); } } },
        h('span', { class: 'ki' }, window.mibUI.kindIcon(k), h('span', { class: 'kn' }, String(n))), h('span', { class: 'kl' }, k === 'all' ? 'Wszystko' : TYPES_MANY[k] || TYPES[k]));
      }));
      const shown = items.filter(c => (pickKind === 'all' || c.type === pickKind) && match(c));
      grid.replaceChildren(...(empty && !needle ? [h('button', { type: 'button', class: 'ipk-t none' + (!select.value ? ' on' : ''), 'data-id': '', on: { click: () => choose('') } },
        h('i', { class: 'ipk-i', 'aria-hidden': 'true' }, '∅'), h('b', {}, empty.textContent), h('small', {}, 'bez przedmiotu'))] : []), ...shown.map(tile));
      if (!shown.length && !(empty && !needle)) grid.append(h('p', { class: 'empty' }, needle ? 'Nic nie pasuje do „' + q.value.trim() + '”.' : 'Brak przedmiotów tego rodzaju.'));
      count.textContent = shown.length + ' z ' + items.length;
    }
    q.oninput = () => { pickQuery = q.value; draw(); };
    // Enter wybiera pierwszy kafelek (bez preventDefault Enter trafiłby potem w przycisk wyboru i otworzył okno znowu)
    q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const f = grid.querySelector('.ipk-t:not(.none)'); if (f) f.click(); } };
    const ov = h('div', { class: 'ov on', id: 'ipk', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Wybierz przedmiot', on: { mousedown: e => { if (e.target === ov) close(); } } },
      h('div', { class: 'm ipk-m' },
        h('div', { class: 'ipk-head' }, h('h3', {}, 'Wybierz przedmiot'), count, h('button', { type: 'button', class: 'ipk-x', 'aria-label': 'Zamknij', on: { click: close } }, '✕')),
        q, bar, grid));
    document.body.append(ov);
    document.addEventListener('keydown', key, true);
    draw();
    q.focus();
    const sel = grid.querySelector('.ipk-t.on');
    if (sel) sel.scrollIntoView({ block: 'center' });
  }
  // Pełna lista kosmetyków z teksturami (do podglądu); lite — bez tekstur
  const allWithTextures = async () => { const l = await mib.call('prof:allCosmetics'); return Array.isArray(l) ? l : []; };

  // ===== Aktualności (panel Aktualności na stronie głównej i strona Aktualności) =====
  // ===== Ankiety (od 1.1.0): pytanie z 2–6 odpowiedziami na stronie głównej launchera, wyniki na żywo, koniec i usunięcie =====
  async function viewPolls(box) {
    const q = h('input', { id: 'apl-q', maxlength: 200, placeholder: 'Np. Jaki tryb gry dodać jako następny?' });
    const opts = h('div', { class: 'apl-opts', id: 'apl-opts' });
    const addOpt = v => { if (opts.children.length >= 6) return; opts.append(h('input', { maxlength: 80, placeholder: 'Odpowiedź ' + (opts.children.length + 1), value: v || '' })); more.disabled = opts.children.length >= 6; };
    const more = h('button', { class: 'b ghost', type: 'button', id: 'apl-more', on: { click: () => addOpt() } }, '+ Odpowiedź');
    const until = h('input', { type: 'date', id: 'apl-until' }), e = h('p', { class: 'err' }), list = h('div', { id: 'apl-list' });
    addOpt(); addOpt();
    const save = h('button', { class: 'b', type: 'button', id: 'apl-go', on: { click: async () => {
      e.textContent = ''; save.disabled = true;
      const r = await call('admin_save_poll', { p_id: null, p_question: q.value, p_options: [...opts.children].map(i => i.value), p_ends: until.value ? new Date(until.value + 'T23:59:59').toISOString() : null });
      save.disabled = false;
      if (failed(r)) { e.textContent = err(r); return; }
      q.value = ''; until.value = ''; opts.replaceChildren(); addOpt(); addOpt(); toast('Ankieta dodana — gracze zobaczą ją na stronie głównej.'); load();
    } } }, 'Dodaj ankietę');
    async function load() {
      const l = await call('admin_polls');
      if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
      list.replaceChildren(...(l.length ? l.map(p => h('div', { class: 'card apl', 'data-poll': p.id },
        h('div', { class: 'row', style: 'justify-content:space-between;align-items:flex-start' },
          h('div', {}, h('b', {}, p.question), h('small', { class: 'mut' }, ' · ' + (p.active ? (p.ends_at ? 'trwa do ' + fmtDate(p.ends_at) : 'trwa') : 'zakończona') + ' · głosów: ' + p.total)),
          h('span', { class: 'row' },
            p.active ? h('button', { class: 'b ghost', type: 'button', on: { click: async () => { const r = await call('admin_close_poll', { p_id: p.id }); if (failed(r)) return toast(err(r), 1); load(); } } }, 'Zakończ') : null,
            h('button', { class: 'b danger', type: 'button', on: { click: async () => { if (!(await mibConfirm('Usunąć ankietę „' + p.question + '” razem z głosami?', { danger: true, ok: 'Usuń' }))) return;
              const r = await call('admin_delete_poll', { p_id: p.id }); if (failed(r)) return toast(err(r), 1); load(); } } }, 'Usuń'))),
        h('div', { class: 'af-list' }, ...p.options.map((o, i) => { const n = (p.counts || [])[i] || 0; return h('div', { class: 'af-row' }, h('span', {}, o),
          h('i', { class: 'af-bar', 'aria-hidden': 'true' }, h('i', { style: 'width:' + (p.total ? Math.round(n / p.total * 100) : 0) + '%' })), h('b', {}, n + ' · ' + (p.total ? Math.round(n / p.total * 100) : 0) + '%')); }))))
        : [h('p', { class: 'empty' }, 'Nie ma jeszcze ankiet.')]));
    }
    box.append(h('p', { class: 'lead' }, 'Ankieta pokazuje się na stronie głównej launchera graczom z profilem MiB. Gracz widzi wyniki po oddaniu głosu i może go zmienić, dopóki ankieta trwa.'),
      h('div', { class: 'pform' }, h('label', { class: 'sr' }, h('span', {}, 'Pytanie'), q), h('div', { class: 'sr' }, h('span', {}, 'Odpowiedzi'), h('span', { class: 'fld' }, opts, more)),
        h('label', { class: 'sr' }, h('span', {}, 'Koniec'), h('span', { class: 'fld' }, until, h('small', { class: 'mut' }, 'Do końca tego dnia; puste = do zakończenia ręcznie'))), e, h('div', { class: 'row' }, save)),
      h('div', { class: 'sec' }, h('h3', {}, 'Ankiety'), list));
    load();
  }

  // Komunikat do grających (od 1.2.0): okienko w launcherach z włączonym launcherem i w grze, na kilka minut
  function broadcastBox() {
    const t = h('input', { id: 'ab-text', maxlength: 200, placeholder: 'np. Prace na serwerze MiB za 5 minut — zapiszcie postępy.' });
    const m = h('select', { id: 'ab-min' }, ...[[15, '15 minut'], [60, '1 godzina'], [240, '4 godziny'], [1440, '1 dzień']].map(([v, l]) => h('option', { value: v }, l)));
    const go = h('button', { class: 'b', type: 'button', id: 'ab-go', on: { click: async () => {
      if (!t.value.trim()) return toast('Wpisz treść komunikatu.', 1);
      if (!(await mibConfirm('Wysłać komunikat do wszystkich z włączonym launcherem?', { ok: 'Wyślij' }))) return;
      const r = await call('admin_broadcast', { p_body: t.value, p_minutes: Number(m.value) });
      if (failed(r)) return toast(err(r), 1);
      t.value = ''; toast('Komunikat wysłany. Gracze zobaczą go w ciągu minuty.');
    } } }, 'Wyślij komunikat');
    const end = h('button', { class: 'b ghost', type: 'button', on: { click: async () => { const r = await call('admin_end_broadcast'); if (failed(r)) return toast(err(r), 1); toast('Komunikat zakończony.'); } } }, 'Zakończ trwający');
    return h('div', { class: 'sec', id: 'ab' }, h('h3', {}, 'Komunikat do grających'), h('p', { class: 'mut' }, 'Krótkie okienko u każdego, kto ma teraz włączony launcher (także w grze), np. przed przerwą techniczną.'),
      h('div', { class: 'row' }, t, m, go, end));
  }
  async function viewAnn(box) {
    box.append(broadcastBox());
    const title = h('input', { maxlength: 80, id: 'ad-title', placeholder: 'np. Nowa peleryna w Kosmetykach' });
    const body = h('textarea', { maxlength: 1000, id: 'ad-body', placeholder: 'Treść (opcjonalnie)' });
    const pin = h('input', { type: 'checkbox', id: 'ad-pin' }), until = h('input', { type: 'date', id: 'ad-until' }), popup = h('input', { type: 'checkbox', id: 'ad-popup' });
    const e = h('p', { class: 'err' }), save = h('button', { class: 'b', id: 'ad-save', type: 'submit' }, 'Dodaj aktualność');
    let editId = null;
    const cancel = h('button', { class: 'b ghost', type: 'button', hidden: true, on: { click: () => reset() } }, 'Anuluj zmiany');
    const reset = () => { editId = null; title.value = body.value = until.value = ''; pin.checked = popup.checked = false; save.textContent = 'Dodaj aktualność'; cancel.hidden = true; };
    const list = h('div', { id: 'ad-list' });
    async function load() {
      const l = await call('admin_list_announcements');
      if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
      list.replaceChildren(...(l.length ? l.map(a => {
        const expired = a.visible_until && new Date(a.visible_until) < new Date();
        return h('div', { class: 'card arow' },
          h('div', {}, h('b', {}, a.title, a.pinned ? h('em', { class: 'tag' }, 'przypięte') : null, a.popup ? h('em', { class: 'tag' }, 'okno') : null, expired ? h('em', { class: 'tag' }, 'wygasło') : null),
            h('span', { class: 'mut' }, fmtDate(a.created_at) + (a.visible_until ? ', widoczne do ' + fmtDate(a.visible_until) : ''))),
          h('button', { class: 'b ghost', on: { click: () => {
            editId = a.id; title.value = a.title; body.value = a.body; pin.checked = a.pinned; popup.checked = !!a.popup; until.value = a.visible_until ? a.visible_until.slice(0, 10) : '';
            save.textContent = 'Zapisz zmiany'; cancel.hidden = false; title.focus();
          } } }, 'Zmień'),
          h('button', { class: 'b danger', on: { click: async () => {
            if (!(await mibConfirm('Usunąć aktualność „' + a.title + '”?', { danger: true, ok: 'Usuń' }))) return;
            const r = await call('admin_delete_announcement', { p_id: a.id });
            if (failed(r)) return toast(err(r), 1);
            load(); window.mibLoadAnn();
          } } }, 'Usuń'));
      }) : [h('p', { class: 'empty' }, 'Nie ma jeszcze aktualności. Dodaj pierwszą powyżej.')]));
    }
    const form = h('form', { class: 'pform', on: { submit: async ev => {
      ev.preventDefault();
      if (!title.value.trim()) { e.textContent = 'Wpisz tytuł aktualności.'; return; }
      save.disabled = true;
      const r = await call('admin_save_announcement', { p_id: editId, p_title: title.value, p_body: body.value, p_pinned: pin.checked,
        p_until: until.value ? new Date(until.value + 'T23:59:59').toISOString() : null, p_popup: popup.checked });
      save.disabled = false;
      if (failed(r)) { e.textContent = err(r); return; }
      e.textContent = ''; toast(editId ? 'Aktualność zmieniona.' : 'Aktualność dodana.'); reset(); load(); window.mibLoadAnn();
    } } },
    h('label', { class: 'sr' }, h('span', {}, 'Tytuł'), title),
    h('label', { class: 'sr' }, h('span', {}, 'Treść'), body),
    h('label', { class: 'sr' }, h('span', {}, 'Widoczne do'), h('span', { class: 'fld' }, until, h('small', { class: 'mut' }, 'Puste = bez końca'))),
    h('label', { class: 'ck' }, pin, 'Przypnij na górze'),
    h('label', { class: 'ck' }, popup, 'Ważna: pokaż graczom w oknie (każdy zobaczy ją raz, także powiadomienie w grze)'), e, h('div', { class: 'row' }, save, cancel));
    box.append(h('p', { class: 'lead' }, 'Aktualności widzą wszyscy gracze: 3 najnowsze w panelu Aktualności na stronie głównej, wszystkie na stronie Aktualności. Zmiany widać od razu, bez aktualizacji launchera. Kliknij „Zmień”, żeby poprawić wpis.'), form, h('div', { class: 'sec' }, h('h3', {}, 'Dodane aktualności'), list));
    load();
  }

  // ===== Pomysły graczy =====
  const IDEA_CAT = { feature: 'Nowa funkcja', cosmetic: 'Kosmetyk', bug: 'Błąd', other: 'Inne' };
  const IDEA_ST = { new: 'Nowy', seen: 'Przeczytany', planned: 'W planach', done: 'Zrobione', rejected: 'Odrzucony' };
  // Licznik nowych pomysłów przy „Panel admina” i na zakładce; raz na uruchomienie także powiadomienie
  let fresh = 0, freshReports = 0, freshErrors = 0, greeted = false;
  async function badge() {
    const [n, r, e] = await Promise.all([call('admin_count_new_ideas'), call('admin_count_new_reports'), call('admin_count_launcher_errors')]);
    if (typeof n !== 'number') return;
    fresh = n; freshReports = typeof r === 'number' ? r : 0; freshErrors = typeof e === 'number' ? e : 0;
    // błędy launchera tylko na zakładce i w powiadomieniu (licznik przy „Panel admina” to nowe od graczy)
    const all = n + freshReports, nav = document.querySelector('.nav[data-p="admin"]');
    let b = nav.querySelector('.cnt');
    if (!b) { b = h('em', { class: 'cnt' }); nav.append(b); }
    b.textContent = all > 99 ? '99+' : String(all);
    b.hidden = !all;
    for (const k of ['ideas', 'reports', 'errors']) { const e = document.querySelector('#admin-box .anav [data-tab="' + k + '"] em'); if (e) { e.textContent = cnt(k); e.hidden = !cnt(k); } }
    for (const e of document.querySelectorAll('#admin-tab .atodo[data-go]')) todoDraw(e);
    if ((all || freshErrors) && !greeted) {
      greeted = true;
      toast([n ? 'Nowe pomysły od graczy: ' + n + '.' : '', freshReports ? 'Nowe zgłoszenia graczy: ' + freshReports + '.' : '',
        freshErrors ? 'Błędy launchera do naprawy: ' + freshErrors + '.' : ''].filter(Boolean).join(' ') + ' Zobacz w Panelu admina.');
    }
  }
  window.mibAdminBadge = badge;
  setInterval(() => { if (!document.querySelector('.nav[data-p="admin"]').hidden) badge(); }, 5 * 60 * 1000);

  async function viewIdeas(box) {
    const filter = h('select', { id: 'ai-filter' }, h('option', { value: '' }, 'Wszystkie'), ...Object.entries(IDEA_ST).map(([k, v]) => h('option', { value: k }, v)));
    const sort = h('select', { id: 'ai-sort', 'aria-label': 'Kolejność' }, h('option', { value: '' }, 'Nowe na górze'), h('option', { value: 'votes' }, 'Najwięcej głosów graczy'));
    const list = h('div', { id: 'ai-list' });
    let all = [];
    function show() {
      let l = filter.value ? all.filter(i => i.status === filter.value) : all;
      if (sort.value === 'votes') l = l.slice().sort((a, b) => (b.votes || 0) - (a.votes || 0));
      list.replaceChildren(...(l.length ? l.map(i => {
        const status = h('select', { 'aria-label': 'Status pomysłu', on: { change: async () => {
          const r = await call('admin_set_idea_status', { p_id: i.id, p_status: status.value });
          if (failed(r)) { status.value = i.status; return toast(err(r), 1); }
          i.status = status.value; toast('Status: ' + IDEA_ST[i.status] + '.'); show(); badge();
        } } }, ...Object.entries(IDEA_ST).map(([k, v]) => h('option', { value: k, selected: k === i.status }, v)));
        return h('div', { class: 'card idea' + (i.status === 'new' ? ' fresh' : '') },
          h('div', { class: 'ihead' }, h('b', {}, i.nick || 'konto usunięte'), i.num ? h('span', { class: 'mono mut' }, window.MibProfile.formatMibId(i.num)) : null,
            h('em', { class: 'tag' }, IDEA_CAT[i.category] || i.category), i.votes ? h('em', { class: 'tag votes' }, 'Głosy: ' + i.votes) : null, h('span', { class: 'mut' }, fmtDate(i.created_at))),
          h('p', {}, i.body),
          i.has_details ? crashBox(i) : null,
          replyBox(i),
          h('div', { class: 'row', style: 'align-items:center' }, status,
            i.rewarded ? h('em', { class: 'tag hunter' }, 'Nagrodzony') : i.user_id ? h('button', { class: 'b', on: { click: async e => {
              const card = e.currentTarget.closest('.idea');
              if (card.querySelector('.gift-form')) return;
              card.append(await giftForm(i.user_id, i.id, () => { i.rewarded = true; i.status = 'done'; show(); badge(); }));
            } } }, 'Nagródź') : null,
            h('button', { class: 'b ghost', on: { click: () => copy(i.body) } }, 'Kopiuj'),
            h('button', { class: 'b danger', on: { click: async () => {
              if (!(await mibConfirm('Usunąć ten pomysł?', { danger: true, ok: 'Usuń' }))) return;
              const r = await call('admin_delete_idea', { p_id: i.id });
              if (failed(r)) return toast(err(r), 1);
              all = all.filter(x => x.id !== i.id); show(); badge();
            } } }, 'Usuń')));
      }) : [h('p', { class: 'empty' }, all.length ? 'Brak pomysłów z tym statusem.' : 'Gracze nie wysłali jeszcze żadnych pomysłów.')]));
    }
    // Raport awarii wysłany z launchera („Wyślij do twórcy”): pobierany dopiero po kliknięciu
    function crashBox(i) {
      const pre = h('pre', { class: 'crash-log', hidden: true });
      const btn = h('button', { class: 'b ghost', type: 'button', on: { click: async () => {
        if (!pre.hidden) { pre.hidden = true; btn.textContent = 'Pokaż raport awarii'; return; }
        const r = await call('admin_idea_details', { p_id: i.id });
        if (failed(r)) return toast(err(r), 1);
        pre.textContent = r || ''; pre.hidden = false; btn.textContent = 'Schowaj raport';
      } } }, 'Pokaż raport awarii');
      return h('div', { class: 'crash-box' }, h('div', { class: 'row' }, btn, h('button', { class: 'b ghost', type: 'button', on: { click: async () => {
        const r = pre.textContent || await call('admin_idea_details', { p_id: i.id });
        if (failed(r)) return toast(err(r), 1);
        copy(r || '');
      } } }, 'Kopiuj raport')), pre);
    }
    // Odpowiedź dla autora: widzi ją pod swoim pomysłem i dostaje powiadomienie
    function replyBox(i) {
      const t = h('textarea', { class: 'idea-reply', maxlength: 500, rows: 2, placeholder: 'Odpowiedź dla gracza (zobaczy ją pod swoim pomysłem)' });
      t.value = i.reply || '';
      const save = h('button', { class: 'b ghost', type: 'button', on: { click: async () => {
        save.disabled = true;
        const st = i.status === 'new' ? 'seen' : i.status;
        const r = await call('admin_answer_idea', { p_id: i.id, p_status: st, p_reply: t.value });
        save.disabled = false;
        if (failed(r)) return toast(err(r), 1);
        i.reply = t.value.trim() || null; i.status = st; toast('Odpowiedź wysłana.'); show(); badge();
      } } }, 'Wyślij odpowiedź');
      return h('div', { class: 'row idea-answer' }, t, save);
    }
    filter.onchange = sort.onchange = show;
    box.append(h('p', { class: 'lead' }, 'Pomysły z zakładki Pomysły. Nowe są na górze. Gracz widzi status i Twoją odpowiedź i dostaje o nich powiadomienie. „Nagródź” wysyła kosmetyk do odebrania w launcherze. Gracze głosują na pomysły innych (bez zgłoszeń błędów); „Odrzucony” zdejmuje pomysł z głosowania.'),
      h('div', { class: 'row', style: 'align-items:center' }, h('span', { class: 'mut' }, 'Pokaż:'), filter, sort), list);
    const l = await call('admin_list_ideas');
    if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
    all = l; show(); badge();
  }

  // ===== Zgłoszenia graczy: ostrzeżenie (4. = ban), ban od razu, odrzucenie =====
  const REASON = { insult: 'Wyzwiska', spam: 'Spam', scam: 'Oszustwo', impersonation: 'Podszywanie się', other: 'Inne' };
  // szablony powodów (od 1.2.0): gotowe do wybrania przy ostrzeżeniu, wyciszeniu i banie; własne dopisane zostają na tym komputerze
  const TEMPLATES = ['Obrażanie innych graczy', 'Spam w wiadomościach', 'Próba oszustwa (konto albo przedmioty)', 'Podszywanie się pod administrację MiB', 'Nieodpowiedni nick albo opis', 'Reklamowanie innych serwerów', 'Wysyłanie niebezpiecznych linków'];
  const myTemplates = () => { try { const a = JSON.parse(localStorage.getItem('mibadmintpl') || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
  function rememberTemplate(t) { t = String(t || '').trim(); if (!t || TEMPLATES.includes(t)) return; const l = myTemplates().filter(x => x !== t); l.unshift(t); try { localStorage.setItem('mibadmintpl', JSON.stringify(l.slice(0, 20))); } catch {} }
  const tplList = () => { const id = 'adm-tpl'; let d = document.getElementById(id); if (!d) { d = h('datalist', { id }); document.body.append(d); } d.replaceChildren(...[...TEMPLATES, ...myTemplates()].map(t => h('option', { value: t }))); return id; };
  const role = () => window.mibStaffRole || 'admin';
  const WARN_TEXT = { insult: 'Obrażanie innych graczy', spam: 'Spam w wiadomościach', scam: 'Próba oszustwa', impersonation: 'Podszywanie się pod administrację MiB', other: '' };
  const REP_ST = { new: 'Nowe', warned: 'Ostrzeżony', banned: 'Zbanowany', dismissed: 'Odrzucone' };
  // Ostrzeż / Zbanuj / Odbanuj dla gracza; report = zgłoszenie, które to załatwia; done() po zmianie
  function moderation(p, report, done) {
    const uid = p.user_id || p.id, mod = role() !== 'helper';
    if (p.banned) return h('div', { class: 'row mod-row', style: 'align-items:center' }, h('em', { class: 'tag ban' }, 'Zbanowany'),
      mod ? h('button', { class: 'b ghost', type: 'button', on: { click: async () => {
        if (!(await mibConfirm('Zdjąć bana graczowi ' + p.nick + '? Ostrzeżenia wrócą do zera.'))) return;
        const r = await call('admin_unban', { p_user: uid });
        if (failed(r)) return toast(err(r), 1);
        toast('Ban zdjęty.'); done();
      } } }, 'Odbanuj') : null);
    const why = h('input', { class: 'warn-why', maxlength: 300, placeholder: 'Powód (gracz go zobaczy)', value: report ? WARN_TEXT[report.reason] || '' : '', list: tplList() });
    // ban na czas (od 1.2.0): puste = na zawsze
    const days = h('select', { class: 'ban-days', 'aria-label': 'Na ile' }, h('option', { value: '' }, 'na zawsze'), h('option', { value: '1' }, '1 dzień'), h('option', { value: '7' }, '7 dni'), h('option', { value: '30' }, '30 dni'));
    const mute = h('select', { class: 'mute-for', 'aria-label': 'Wycisz na' }, h('option', { value: '60' }, '1 godz.'), h('option', { value: '1440' }, '24 godz.'),
      ...(mod ? [h('option', { value: '10080' }, '7 dni')] : []), h('option', { value: '0' }, 'zdejmij wyciszenie'));
    return h('div', { class: 'mod-box' },
      h('div', { class: 'row mod-row', style: 'align-items:center' }, h('span', { class: 'mut' }, 'Ostrzeżenia: ' + (p.warnings || 0) + '/4 (wygasają po 90 dniach)'), why,
        h('button', { class: 'b', type: 'button', on: { click: async () => {
          const r = await call('admin_warn', { p_user: uid, p_reason: why.value, p_report: report ? report.id : null });
          if (failed(r)) return toast(err(r), 1);
          rememberTemplate(why.value);
          toast(r.banned ? 'Czwarte ostrzeżenie: konto zbanowane.' : 'Ostrzeżenie ' + r.warnings + '/4 wysłane.'); done();
        } } }, 'Ostrzeż (' + Math.min(4, (p.warnings || 0) + 1) + '/4)')),
      h('div', { class: 'row mod-row', style: 'align-items:center' },
        h('span', { class: 'mut' }, 'Wycisz czat:'), mute, h('button', { class: 'b ghost', type: 'button', on: { click: async () => {
          const r = await call('admin_mute', { p_user: uid, p_minutes: Number(mute.value) });
          if (failed(r)) return toast(err(r), 1);
          toast(r ? 'Czat wyciszony do ' + new Date(r).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) + '.' : 'Wyciszenie zdjęte.'); done();
        } } }, 'Wycisz'),
        mod ? h('span', { class: 'mut' }, 'Ban:') : null, mod ? days : null,
        mod ? h('button', { class: 'b danger', type: 'button', on: { click: async () => {
          const d = days.value ? Number(days.value) : null;
          if (!(await mibConfirm('Zbanować ' + p.nick + (d ? ' na ' + days.selectedOptions[0].textContent : ' na zawsze') + '?', { danger: true, ok: 'Zbanuj' }))) return;
          const r = await call('admin_ban', { p_user: uid, p_reason: why.value, p_report: report ? report.id : null, p_days: d });
          if (failed(r)) return toast(err(r), 1);
          rememberTemplate(why.value);
          toast(d ? 'Konto zbanowane na ' + days.selectedOptions[0].textContent + '.' : 'Konto zbanowane.'); done();
        } } }, 'Zbanuj') : null));
  }
  // ===== Błędy launchera (od 0.47.3): launchery graczy same zgłaszają swoje błędy, bez danych osobowych =====
  const ERR_KIND = { ui: 'Okno launchera', promise: 'Okno launchera (w tle)', main: 'Proces główny', gl: 'Postać 3D (WebGL)' };
  const sysName = x => String(x).replace(/^win32/, 'Windows').replace(/^darwin/, 'macOS').replace(/^linux/, 'Linux');
  let errFixed = false;
  // Minimalna wersja launchera (od 1.2.0): starsze launchery nie uruchomią gry i pokażą okno aktualizacji bez „Później”
  function minVersionBox() {
    const inp = h('input', { id: 'amv-v', maxlength: 11, placeholder: 'np. 1.2.0 (puste = bez wymogu)', style: 'max-width:220px' });
    const cur = h('small', { class: 'mut' });
    const show = () => mib.call('prof:minVersion').then(r => { const v = r && r.min; cur.textContent = v ? 'Teraz: launchery starsze niż ' + v + ' muszą się zaktualizować.' : 'Teraz: bez wymogu — gracze mogą grać na każdej wersji.'; if (!inp.value && v) inp.value = v; });
    show();
    const save = h('button', { class: 'b', type: 'button', id: 'amv-save', on: { click: async () => {
      const v = inp.value.trim();
      if (v && !(await mibConfirm('Launchery starsze niż ' + v + ' nie uruchomią gry, dopóki gracz ich nie zaktualizuje. Ustaw tylko wtedy, gdy ta wersja jest już opublikowana na GitHubie.', { ok: 'Wymagaj ' + v }))) return;
      const r = await call('admin_set_config', { p_key: 'min_version', p_value: v });
      if (failed(r)) return toast(err(r), 1);
      toast(v ? 'Zapisano. Starsze launchery poproszą o aktualizację w ciągu 30 minut.' : 'Wymóg wersji usunięty.');
      inp.value = ''; show();
    } } }, 'Zapisz');
    return h('div', { class: 'sec', id: 'amv' }, h('h3', {}, 'Minimalna wersja launchera'),
      h('p', { class: 'lead' }, 'Na wypadek krytycznego błędu: launcher starszy od tej wersji nie uruchomi gry i pokaże okno aktualizacji bez „Później”. Sprawdza przy starcie i co 30 minut.'),
      h('div', { class: 'row' }, inp, save), cur);
  }
  // Zdalna lista złych modów (od 1.2.0): launchery wyłączają te mody przed GRAJ i pokazują powód
  function badModsBox() {
    const list = h('div', { id: 'abm-list' }, h('p', { class: 'mut' }, 'Wczytywanie…'));
    const id = h('input', { id: 'abm-id', maxlength: 64, placeholder: 'id moda, np. sodium' });
    const game = h('input', { id: 'abm-game', maxlength: 12, placeholder: 'wersja gry (puste = każda)' });
    const below = h('input', { id: 'abm-below', maxlength: 40, placeholder: 'złe wersje poniżej (puste = każda)' });
    const why = h('input', { id: 'abm-why', maxlength: 200, placeholder: 'Powód (gracz go zobaczy), np. Wysypuje grę przy starcie' });
    async function load() {
      const l = await mib.call('prof:badMods');
      if (!Array.isArray(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l || {})));
      if (!l.length) return list.replaceChildren(h('p', { class: 'empty' }, 'Lista jest pusta.'));
      list.replaceChildren(...l.map(b => h('div', { class: 'card arow', 'data-id': b.id },
        h('div', {}, h('b', {}, b.mod_id), h('small', { class: 'mut' }, ' · ' + (b.game ? 'Minecraft ' + b.game + (/^\d+\.\d+$/.test(b.game) ? '.x' : '') : 'każda wersja gry') + ' · ' + (b.below ? 'wersje moda poniżej ' + b.below : 'każda wersja moda')),
          h('div', { class: 'mut' }, b.reason)),
        h('button', { class: 'b ghost', type: 'button', on: { click: async () => {
          if (!(await mibConfirm('Usunąć ' + b.mod_id + ' z listy złych modów? Launchery przestaną go wyłączać (już wyłączony gracz włączy sam).', { danger: true, ok: 'Usuń' }))) return;
          const r = await call('admin_delete_bad_mod', { p_id: b.id });
          if (failed(r)) return toast(err(r), 1);
          load();
        } } }, 'Usuń'))));
    }
    load();
    const add = h('button', { class: 'b', type: 'button', id: 'abm-add', on: { click: async () => {
      const r = await call('admin_save_bad_mod', { p_id: null, p_mod: id.value.trim(), p_game: game.value.trim(), p_below: below.value.trim(), p_reason: why.value.trim() });
      if (failed(r)) return toast(err(r), 1);
      toast('Dodano. Launchery wyłączą ten mod przy następnym GRAJ.');
      for (const x of [id, game, below, why]) x.value = '';
      load();
    } } }, 'Dodaj');
    return h('div', { class: 'sec', id: 'abm' }, h('h3', {}, 'Złe mody'),
      h('p', { class: 'lead' }, 'Mod, który wywraca grę albo jest niebezpieczny: launchery graczy wyłączą go przed GRAJ i pokażą powód. Id moda jest w pliku moda (fabric.mod.json, mods.toml albo mcmod.info) i w raporcie awarii.'),
      h('div', { class: 'row', style: 'flex-wrap:wrap' }, id, game, below, why, add), list);
  }
  async function viewErrors(box) {
    const seg = h('div', { class: 'seg', role: 'tablist' }, ...[[false, 'Do naprawy'], [true, 'Naprawione']].map(([v, l]) =>
      h('button', { type: 'button', class: errFixed === v ? 'on' : '', 'data-f': String(v), on: { click: () => { errFixed = v; box.replaceChildren(); viewErrors(box); } } }, l)));
    const list = h('div', { id: 'ae-list' }, h('p', { class: 'mut' }, 'Wczytywanie…'));
    box.append(h('p', { class: 'lead' }, 'Launchery graczy same zgłaszają tu swoje błędy: treść błędu, wersję launchera i system — bez nicku, konta i ścieżek z nazwą użytkownika. ' +
      'Ten sam błąd to jedna karta z liczbą graczy. Naprawiony wraca, jeśli pojawi się w nowszej wersji launchera. Gracz może to wyłączyć w Ustawieniach.'), seg, list, minVersionBox(), badModsBox());
    const l = await call('admin_launcher_errors', { p_fixed: errFixed });
    if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
    if (!l.length) return list.replaceChildren(h('p', { class: 'empty' }, errFixed ? 'Nic jeszcze nie oznaczono jako naprawione.' : 'Brak błędów do naprawy.'));
    list.replaceChildren(...l.map(e => h('div', { class: 'card arow ae-row', 'data-id': e.id },
      h('div', { class: 'ae-main' },
        h('b', {}, ERR_KIND[e.kind] || e.kind, h('em', { class: 'tag ' + (e.players > 1 ? 'st-rejected' : 'st-seen') }, e.players + (e.players === 1 ? ' gracz' : ' graczy') + ' · ' + e.count + '×')),
        h('code', { class: 'ae-msg' }, e.message),
        h('small', { class: 'mut' }, 'Wersje: ' + (e.versions.length ? e.versions.join(', ') : '—') + ' · ' + (e.systems.length ? e.systems.map(sysName).join(', ') : 'system nieznany') +
          ' · ostatnio ' + fmtDate(e.last_at) + (e.fixed_at ? ' · naprawiony ' + fmtDate(e.fixed_at) + (e.fixed_ver ? ' (widziany do ' + e.fixed_ver + ')' : '') : '')),
        e.stack ? h('details', {}, h('summary', {}, 'Szczegóły'), h('pre', { class: 'ae-stack' }, e.stack)) : null),
      h('div', { class: 'row' },
        h('button', { class: 'b ghost', type: 'button', 'data-fix': e.id, on: { click: async () => {
          const r = await call('admin_fix_launcher_error', { p_id: e.id, p_fixed: !errFixed });
          if (failed(r)) return toast(err(r), 1);
          toast(errFixed ? 'Błąd wrócił do naprawy.' : 'Oznaczono jako naprawiony. Wróci, jeśli pojawi się w nowszej wersji launchera.');
          box.replaceChildren(); viewErrors(box); badge();
        } } }, errFixed ? 'Do naprawy' : 'Naprawione'),
        h('button', { class: 'b ghost', type: 'button', on: { click: async () => {
          if (!(await mibConfirm('Usunąć ten błąd z listy? Jeśli pojawi się znowu, wróci jako nowy.', { danger: true, ok: 'Usuń' }))) return;
          const r = await call('admin_delete_launcher_error', { p_id: e.id });
          if (failed(r)) return toast(err(r), 1);
          box.replaceChildren(); viewErrors(box); badge();
        } } }, 'Usuń')))));
  }

  async function viewReports(box) {
    const filter = h('select', { id: 'ar-filter' }, h('option', { value: 'new' }, 'Nowe'), h('option', { value: '' }, 'Wszystkie'));
    const list = h('div', { id: 'ar-list' });
    let all = [];
    async function load() {
      const l = await call('admin_list_reports');
      if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
      all = l; show(); badge();
    }
    function show() {
      const l = filter.value ? all.filter(r => r.status === filter.value) : all;
      list.replaceChildren(...(l.length ? l.map(r => h('div', { class: 'card idea report' + (r.status === 'new' ? ' fresh' : '') },
        h('div', { class: 'ihead' }, h('b', {}, r.nick), h('span', { class: 'mono mut' }, window.MibProfile.formatMibId(r.num)),
          h('em', { class: 'tag' }, REASON[r.reason] || r.reason), h('em', { class: 'tag' + (r.status === 'new' ? ' hunter' : '') }, REP_ST[r.status] || r.status),
          h('span', { class: 'mut' }, 'zgłosił ' + (r.reporter || 'konto usunięte') + ', ' + fmtDate(r.created_at))),
        r.note ? h('p', {}, '„' + r.note + '”') : null,
        Array.isArray(r.messages) && r.messages.length ? h('div', { class: 'rp-log' }, ...r.messages.map(m => h('div', { class: m.reported ? 'on' : '' }, h('b', {}, m.from + ': '), m.body))) : null,
        r.status === 'new' || r.banned ? moderation(r, r.status === 'new' ? r : null, load) : null,
        r.status === 'new' ? h('div', { class: 'row' }, h('button', { class: 'b ghost', type: 'button', on: { click: async () => {
          const x = await call('admin_dismiss_report', { p_id: r.id });
          if (failed(x)) return toast(err(x), 1);
          toast('Zgłoszenie odrzucone.'); load();
        } } }, 'Odrzuć zgłoszenie (bez kary)')) : null))
        : [h('p', { class: 'empty' }, all.length ? 'Brak nowych zgłoszeń.' : 'Gracze nie wysłali jeszcze żadnych zgłoszeń.')]));
    }
    filter.onchange = show;
    box.append(h('p', { class: 'lead' }, 'Zgłoszenia wiadomości i graczy. Ostrzeżenie widzi gracz w launcherze; czwarte to ban: bez wiadomości, znajomych, zaproszeń, pomysłów i kosmetyków w grze. Ban możesz zdjąć w zakładce Gracze.'),
      h('div', { class: 'row', style: 'align-items:center' }, h('span', { class: 'mut' }, 'Pokaż:'), filter), list);
    load();
  }

  // ===== Odwołania od bana (od 1.2.0): gracz pisze w launcherze, przyjęcie zdejmuje bana =====
  async function viewAppeals(box) {
    const all = h('input', { type: 'checkbox', id: 'aa2-all' }), list = h('div', { id: 'aa2-list' });
    async function load() {
      const l = await call('admin_appeals', { p_open: !all.checked });
      if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
      list.replaceChildren(...(l.length ? l.map(a => {
        const ans = h('input', { maxlength: 500, placeholder: 'Odpowiedź dla gracza (opcjonalnie)', list: tplList() });
        const act = acc => async () => { const r = await call('admin_answer_appeal', { p_id: a.id, p_accept: acc, p_answer: ans.value }); if (failed(r)) return toast(err(r), 1); toast(acc ? 'Odwołanie przyjęte — ban zdjęty.' : 'Odwołanie odrzucone.'); load(); };
        return h('div', { class: 'card idea' + (a.status === 'open' ? ' fresh' : '') },
          h('div', { class: 'ihead' }, h('b', {}, a.nick), h('span', { class: 'mono mut' }, window.MibProfile.formatMibId(a.num)), h('em', { class: 'tag' }, { open: 'Czeka', accepted: 'Przyjęte', rejected: 'Odrzucone' }[a.status] || a.status),
            h('span', { class: 'mut' }, fmtDate(a.created_at))),
          a.ban_reason ? h('p', { class: 'mut' }, 'Powód bana: ' + a.ban_reason) : null, h('p', {}, '„' + a.body + '”'),
          a.answer ? h('p', { class: 'mut' }, 'Odpowiedź: ' + a.answer) : null,
          a.status === 'open' ? h('div', { class: 'row' }, ans, h('button', { class: 'b', type: 'button', on: { click: act(true) } }, 'Przyjmij i odbanuj'), h('button', { class: 'b ghost', type: 'button', on: { click: act(false) } }, 'Odrzuć')) : null);
      }) : [h('p', { class: 'empty' }, all.checked ? 'Nikt jeszcze nie pisał odwołania.' : 'Brak odwołań do rozpatrzenia.')]));
    }
    all.onchange = load;
    box.append(h('p', { class: 'lead' }, 'Zbanowany gracz może napisać jedno odwołanie naraz (po odrzuceniu następne po 7 dniach). Przyjęcie zdejmuje bana i zeruje ostrzeżenia.'),
      h('label', { class: 'ck' }, all, ' Pokaż też rozpatrzone'), list);
    load();
  }
  // ===== Nazwy (od 1.2.0): imiona petów i nazwy zestawów; filtr przekleństw zaznacza podejrzane =====
  async function viewNames(box) {
    const only = h('input', { type: 'checkbox', id: 'an-only', checked: true }), list = h('div', { id: 'an-list' });
    let all = [];
    const bad = n => window.MibProfile.cleanText(n) !== n;
    function show() {
      const l = only.checked ? all.filter(x => bad(x.name)) : all;
      list.replaceChildren(...(l.length ? l.map(x => h('div', { class: 'card arow' }, h('div', {}, h('b', {}, '„' + x.name + '”', bad(x.name) ? h('em', { class: 'tag ban' }, 'podejrzana') : null),
        h('span', { class: 'mut' }, (x.kind === 'pet' ? 'imię peta' : 'nazwa zestawu') + ' · ' + x.nick)),
        h('button', { class: 'b ghost', type: 'button', on: { click: async () => { const r = await call('admin_clear_name', { p_kind: x.kind, p_id: x.id }); if (failed(r)) return toast(err(r), 1); toast('Nazwa wyczyszczona.'); load(); } } }, 'Wyczyść')))
        : [h('p', { class: 'empty' }, only.checked ? 'Żadna nazwa nie wygląda podejrzanie.' : 'Gracze nie nazwali jeszcze petów ani zestawów.')]));
    }
    async function load() { const l = await call('admin_names'); if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l))); all = l; show(); }
    only.onchange = show;
    box.append(h('p', { class: 'lead' }, 'Imiona petów (widać je w grze nad petem) i nazwy zestawów. „Wyczyść” usuwa imię peta albo zmienia nazwę zestawu na domyślną.'),
      h('label', { class: 'ck' }, only, ' Tylko podejrzane (filtr przekleństw)'), list);
    load();
  }

  // ===== Kosmetyki =====
  async function viewCos(box) {
    const id = h('input', { id: 'ac-id', maxlength: 32, placeholder: 'np. cape_turniej' }), name = h('input', { id: 'ac-name', maxlength: 40, placeholder: 'np. Peleryna Turniejowa' });
    const type = h('select', { id: 'ac-type' }, ...Object.entries(TYPES).map(([k, v]) => h('option', { value: k }, v)));
    const motion = h('select', { id: 'ac-motion' }, ...Object.entries(MOTIONS).map(([k, v]) => h('option', { value: k }, v)));
    const motionRow = h('label', { class: 'sr', hidden: true }, h('span', {}, 'Ruch aury'), motion);
    // aura: ruch to końcówka ID (np. aura_zimowa_magic)
    const withMotion = () => { if (type.value === 'aura' && !id.disabled) id.value = id.value.trim().replace(/_(souls|pumpkins|ghosts|magic|snow|burst)$/, '') + '_' + motion.value; };
    const prevImg = h('img', { class: 'texprev', alt: '', hidden: true }), cv = capePreview(null);
    const price = h('input', { id: 'ac-price', type: 'number', min: 1, max: 1000000, placeholder: 'np. 800', style: 'width:150px' });
    // rzadkość (od 1.2.0): ramka na kafelku u graczy
    const rarity = h('select', { id: 'ac-rarity' }, h('option', { value: '' }, 'Bez oznaczenia'), h('option', { value: 'common' }, 'Zwykły'), h('option', { value: 'rare' }, 'Rzadki'), h('option', { value: 'epic' }, 'Epicki'), h('option', { value: 'legendary' }, 'Legendarny'));
    // kolory (od 1.2.0): warianty tekstury z przesuniętą barwą, model 3D z PNG zostaje (MibProfile.pngCopyText)
    const colBox = h('div', { class: 'sr', id: 'ac-colors', hidden: true }), colList = h('div', { class: 'ac-cols' });
    let colors = [], colFor = null;
    const HUES = [[0, 'Czerwony'], [25, 'Pomarańczowy'], [50, 'Żółty'], [110, 'Zielony'], [175, 'Turkusowy'], [215, 'Niebieski'], [265, 'Fioletowy'], [310, 'Różowy']];
    const hueName = d => { let best = HUES[0], bd = 999; for (const x of HUES) { const k = Math.min(Math.abs(x[0] - d), 360 - Math.abs(x[0] - d)); if (k < bd) { bd = k; best = x; } } return best[1]; };
    const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
    async function shiftHue(src, deg) {
      const img = await loadImg(src), c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.filter = 'hue-rotate(' + deg + 'deg)'; x.drawImage(img, 0, 0);
      // barwa wyniku: średnia (po okręgu) z nasyconych, widocznych pikseli
      const d = x.getImageData(0, 0, c.width, c.height).data; let sx = 0, sy = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx - mn < .2) continue; let hh = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn); hh = (hh * 60 + 360) % 360; sx += Math.cos(hh * Math.PI / 180); sy += Math.sin(hh * Math.PI / 180); }
      const hue = (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360;
      return { texture: MibProfile.pngCopyText(src, c.toDataURL('image/png')), name: hueName(hue) };
    }
    function drawColors() {
      colList.replaceChildren(...colors.map((c, i) => h('div', { class: 'ac-col' }, h('i', {}, itemImage({ type: type.value, imageUrl: c.texture }, 3)),
        h('input', { value: c.name, maxlength: 24, on: { input: ev => { c.name = ev.target.value; } } }),
        h('button', { class: 'b ghost', type: 'button', title: 'Usuń ten kolor', on: { click: () => { colors.splice(i, 1); drawColors(); } } }, '✕'))));
    }
    const colGen = h('button', { class: 'b ghost', type: 'button', id: 'ac-col-gen', on: { click: async () => {
      if (!shown) return;
      colGen.disabled = true;
      try { colors = []; for (const deg of [60, 120, 180, 240, 300]) colors.push(await shiftHue(shown, deg)); drawColors(); } catch { toast('Nie udało się zrobić kolorów z tej tekstury.', 1); }
      colGen.disabled = false;
    } } }, 'Wygeneruj 5 kolorów');
    const colSave = h('button', { class: 'b', type: 'button', id: 'ac-col-save', on: { click: async () => {
      const r = await call('admin_save_colors', { p_id: colFor, p_colors: colors.map(c => ({ name: (c.name || '').trim() || 'Kolor', texture: c.texture })) });
      if (failed(r)) return toast(err(r), 1);
      toast(r ? 'Zapisano kolory: ' + r + '. Gracze z tym przedmiotem mogą je wybrać.' : 'Kolory usunięte.');
    } } }, 'Zapisz kolory');
    colBox.append(h('span', {}, 'Kolory'), h('span', { class: 'fld' }, h('span', { class: 'row' }, colGen, colSave), colList,
      h('small', { class: 'mut' }, 'Warianty w cenie przedmiotu: gracz wybiera kolor w Moich przedmiotach, a inni gracze MiB widzą go w grze. Nazwy możesz zmienić; „Zapisz kolory” z pustą listą usuwa kolory.')));
    async function editColors(c) {
      colFor = c.id; colors = []; colBox.hidden = !c.texture; drawColors();
      const l = await mib.call('prof:cosColors', { id: c.id });
      if (colFor === c.id && Array.isArray(l)) { colors = l.map(x => ({ name: x.name, texture: x.texture })); drawColors(); }
    }
    const e = h('p', { class: 'err' }), save = h('button', { class: 'b', type: 'submit', id: 'ac-save' }, 'Zapisz przedmiot');
    let texture = null, editing = false, known = new Set();
    let shown = null;
    function preview(dataUrl) { shown = dataUrl; prevImg.src = dataUrl || ''; prevImg.hidden = !dataUrl; capePreview(dataUrl, type.value, id.value.trim()); }
    type.onchange = () => { motionRow.hidden = type.value !== 'aura'; if (type.value === 'aura') withMotion(); preview(shown); };
    motion.onchange = () => { withMotion(); preview(shown); };
    id.onchange = () => { if (type.value === 'aura') withMotion(); preview(shown); };
    const pick = h('button', { class: 'b ghost', type: 'button', on: { click: async () => {
      const r = await mib.call('admin:pickTexture');
      if (!r) return;
      if (r.error) { e.textContent = err(r) + (r.width ? ' Ten plik ma ' + r.width + '×' + r.height + '.' : ''); return; }
      e.textContent = ''; texture = r.dataUrl; preview(texture);
    } } }, 'Wybierz teksturę PNG…');
    const list = h('div', { id: 'ac-list' });
    // katalog jest długi (od 0.34.0 ponad 200 przedmiotów): grupy według rodzaju, zwinięte, gdy są duże, i szukanie po nazwie albo ID
    const q = h('input', { id: 'ac-q', type: 'search', placeholder: 'Szukaj w katalogu (nazwa albo ID)…' });
    let catalog = [];
    // Link do sklepu MiB Coins: przycisk „Kup MiB Coins” w Kosmetykach u graczy (pusty = bez przycisku)
    const shop = h('input', { id: 'ac-shop', maxlength: 300, placeholder: 'https://… (strona, na której gracze kupują MiB Coins)' });
    mib.call('prof:wallet').then(w => { if (w && w.shopUrl && !shop.value) shop.value = w.shopUrl; });
    const shopSave = h('button', { class: 'b', id: 'ac-shop-save', type: 'button', on: { click: async () => {
      const r = await call('admin_set_config', { p_key: 'shop_url', p_value: shop.value.trim() });
      if (failed(r)) return toast(err(r), 1);
      toast(shop.value.trim() ? 'Link do sklepu zapisany. Gracze widzą przycisk „Kup MiB Coins”.' : 'Link usunięty. Przycisk sklepu zniknął.');
    } } }, 'Zapisz link');
    const shopBox = h('div', { class: 'sec' }, h('h3', {}, 'Sklep MiB Coins'),
      h('p', { class: 'lead' }, 'Przycisk „Kup MiB Coins” w Kosmetykach otwiera ten link w przeglądarce, z numerem MiB gracza na końcu (?mib=MIB-000123). Coinsy dodajesz w zakładce Gracze.'),
      h('div', { class: 'row' }, shop, shopSave));
    let first = true;
    async function load() {
      // oferty pokazują ceny z katalogu: po zmianie przedmiotu też się odświeżają
      if (!first) offers.reload();
      first = false;
      const l = await mib.call('prof:allCosmetics');
      if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
      known = new Set(l.map(c => c.id));
      catalog = l;
      draw();
    }
    function draw() {
      const l = catalog, needle = q.value.trim().toLowerCase();
      const shown = needle ? l.filter(c => (c.name + ' ' + c.id).toLowerCase().includes(needle)) : l;
      const card = c => h('div', { class: 'cosi' },
        h('i', {}, c.texture || c.type === 'emote' ? itemImage({ id: c.id, type: c.type, imageUrl: c.texture }, 5) : '◆'),
        h('b', {}, c.name), h('small', { class: 'mut' }, c.id + ', ' + (TYPES[c.type] || c.type)),
        c.price != null ? h('small', { class: 'price' }, coins(c.price) + ' coinsów') : h('small', { class: 'mut' }, 'nie na sprzedaż'),
        h('div', { class: 'row' },
          h('button', { class: 'b ghost', on: { click: () => { editing = true; id.value = c.id; id.disabled = true; name.value = c.name; type.value = c.type; price.value = c.price != null ? c.price : ''; rarity.value = c.rarity || ''; motionRow.hidden = true; texture = null; preview(c.texture); editColors(c); save.textContent = 'Zapisz zmiany'; name.focus(); } } }, 'Edytuj'),
          h('button', { class: 'b danger', on: { click: async () => {
            if (!(await mibConfirm('Usunąć przedmiot „' + c.name + '”?', { danger: true, ok: 'Usuń' }))) return;
            const r = await call('admin_delete_cosmetic', { p_id: c.id });
            if (failed(r)) return toast(err(r), 1);
            load();
          } } }, 'Usuń')));
      if (!l.length) return list.replaceChildren(h('p', { class: 'empty' }, 'Katalog jest pusty. Dodaj pierwszy przedmiot powyżej.'));
      if (!shown.length) return list.replaceChildren(h('p', { class: 'empty' }, 'Nic nie pasuje do „' + q.value.trim() + '”.'));
      // karty grupy powstają dopiero przy rozwinięciu (setki miniatur naraz spowalniały panel)
      list.replaceChildren(...Object.keys(TYPES).concat([...new Set(shown.map(c => c.type))].filter(t => !TYPES[t])).map(t => {
        const g = shown.filter(c => c.type === t);
        if (!g.length) return null;
        const grid = h('div', { class: 'cos-grid' });
        const fill = () => { if (!grid.childElementCount) grid.append(...g.map(card)); };
        const open = needle ? true : t in opened ? opened[t] : g.length <= 12;
        if (open) fill();
        return h('details', { class: 'cat-group', 'data-type': t, open, on: { toggle: ev => {
          if (ev.currentTarget.open) fill();
          if (!q.value.trim()) opened[t] = ev.currentTarget.open;
        } } }, h('summary', {}, h('b', {}, TYPES_MANY[t] || TYPES[t] || t), h('span', { class: 'n' }, g.length)), grid);
      }).filter(Boolean));
    }
    // zwinięte i rozwinięte grupy zostają po zapisaniu albo usunięciu przedmiotu
    const opened = {};
    q.oninput = draw;
    const fold = h('button', { class: 'b ghost', id: 'ac-fold', type: 'button', on: { click: () => {
      const groups = [...list.querySelectorAll('details.cat-group')], close = groups.some(d => d.open);
      groups.forEach(d => { d.open = !close; });
    } } }, 'Zwiń / rozwiń wszystko');
    const form = h('form', { class: 'pform', on: { submit: async ev => {
      ev.preventDefault();
      if (!editing && known.has(id.value.trim())) { e.textContent = 'Przedmiot o takim ID już istnieje. Kliknij „Edytuj” przy nim, żeby go zmienić.'; return; }
      save.disabled = true;
      const pv = price.value.trim() === '' ? null : Number(price.value);
      if (pv != null && !(Number.isInteger(pv) && pv >= 1 && pv <= 1000000)) { save.disabled = false; e.textContent = ERR.price_invalid; return; }
      const r = await call('admin_save_cosmetic', { p_id: id.value.trim(), p_name: name.value, p_type: type.value, p_texture: texture });
      // cena osobno (od 0.24.0); stara baza jej nie zna
      const rp = failed(r) ? null : await call('admin_set_price', { p_id: id.value.trim(), p_price: pv });
      // rzadkość (od 1.2.0); stara baza jej nie zna — wtedy bez niej
      if (!failed(r) && !failed(rp)) { const rr = await call('admin_set_rarity', { p_id: id.value.trim(), p_rarity: rarity.value || null }); if (failed(rr) && rr.error !== 'schema_outdated') toast(err(rr), 1); }
      save.disabled = false;
      if (failed(r)) { e.textContent = err(r); return; }
      if (failed(rp)) { e.textContent = err(rp); load(); return; }
      toast('Przedmiot zapisany.'); e.textContent = ''; id.value = name.value = price.value = ''; rarity.value = ''; colBox.hidden = true; colFor = null; id.disabled = false; editing = false; texture = null; motionRow.hidden = type.value !== 'aura'; preview(null); save.textContent = 'Zapisz przedmiot'; load();
    } } },
    h('label', { class: 'sr' }, h('span', {}, 'ID (stałe)'), id), h('label', { class: 'sr' }, h('span', {}, 'Nazwa'), name),
    h('label', { class: 'sr' }, h('span', {}, 'Rodzaj'), type), motionRow,
    h('label', { class: 'sr' }, h('span', {}, 'Cena w sklepie'), h('span', { class: 'fld' }, price, h('small', { class: 'mut' }, 'W MiB Coins. Puste = nie na sprzedaż (np. nagrody i kody).'))),
    h('label', { class: 'sr' }, h('span', {}, 'Rzadkość'), h('span', { class: 'fld' }, rarity, h('small', { class: 'mut' }, 'Kolorowa ramka i napis na kafelku w Kosmetykach i Sklepie.'))),
    h('div', { class: 'sr' }, h('span', {}, 'Tekstura'), h('span', { class: 'fld' }, h('span', { class: 'row', style: 'align-items:center' }, pick, prevImg),
      h('small', { class: 'mut' }, 'PNG 64×32 jak peleryna w Minecrafcie. Animowana: klatki jedna pod drugą (64×128 = 4 klatki), 10 klatek na sekundę. ' +
        'Skrzydła jak u wróżki: klatka 128×64, przód skrzydła w polu 32×40 od lewego górnego rogu, obok jego lustro (węższe skrzydła wyglądają jak elytra). ' +
        'Aura: obrazki cząsteczek 8×8 w pierwszym rzędzie tekstury 64×32.'))),
    colBox, cv, e, h('div', { class: 'row' }, save));
    const offers = await offersBox();
    box.append(shopBox, await discountBox(), offers, form, h('div', { class: 'sec' }, h('h3', {}, 'Katalog'), h('div', { class: 'row cat-tools' }, q, fold), list));
    load();
  }

  // Rabat na rodzaj (od 1.2.0): np. −30% na wszystkie pety do niedzieli; z okazją dnia gracz płaci niższą cenę
  async function discountBox() {
    const kind = h('select', { id: 'ad-kind' }, h('option', { value: 'all' }, 'Wszystko'), ...Object.entries(TYPES).map(([k, v]) => h('option', { value: k }, TYPES_MANY[k] || v)));
    const pct = h('input', { id: 'ad-pct', type: 'number', min: 5, max: 90, value: 20, style: 'width:90px' }), until = h('input', { id: 'ad-until-d', type: 'date' });
    const list = h('div', { id: 'ad-list' });
    async function load() {
      const l = await call('admin_discounts');
      if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
      list.replaceChildren(...(l.length ? l.map(d => h('div', { class: 'card arow' }, h('div', {}, h('b', {}, '−' + d.percent + '% · ' + (d.kind === 'all' ? 'wszystko' : (TYPES_MANY[d.kind] || d.kind))),
        h('span', { class: 'mut' }, (d.active ? 'trwa do ' : 'skończył się ') + new Date(d.ends_at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }))),
        h('button', { class: 'b ghost', type: 'button', on: { click: async () => { const r = await call('admin_delete_discount', { p_id: d.id }); if (failed(r)) return toast(err(r), 1); load(); } } }, 'Usuń')))
        : [h('p', { class: 'mut' }, 'Brak rabatów.')]));
    }
    const add = h('button', { class: 'b', type: 'button', id: 'ad-add', on: { click: async () => {
      if (!until.value) return toast('Wybierz dzień końca rabatu.', 1);
      const r = await call('admin_save_discount', { p_kind: kind.value, p_percent: Number(pct.value), p_ends: new Date(until.value + 'T23:59:59').toISOString() });
      if (failed(r)) return toast(err(r), 1);
      toast('Rabat dodany — gracze widzą go od razu w Sklepie.'); load();
    } } }, 'Dodaj rabat');
    load();
    return h('div', { class: 'sec', id: 'ad' }, h('h3', {}, 'Rabat na rodzaj przedmiotów'), h('p', { class: 'mut' }, 'Zniżka procentowa na wszystkie przedmioty danego rodzaju do wybranego dnia (włącznie). Z okazją dnia gracz płaci niższą cenę.'),
      h('div', { class: 'row', style: 'align-items:center' }, kind, h('span', {}, '−'), pct, h('span', {}, '% do'), until, add), list);
  }
  // Oferty w sklepie (od 0.24.0): pakiet kilku przedmiotów albo jeden przedmiot taniej, z datą końca. Gracz, który ma
  // część pakietu, płaci tylko za brakujące (baza liczy to ze zwykłych cen).
  async function offersBox() {
    let all = [];
    const name = h('input', { id: 'ao-name', maxlength: 40, placeholder: 'np. Pakiet Halloween' });
    const price = h('input', { id: 'ao-price', type: 'number', min: 1, max: 1000000, placeholder: 'np. 4900', style: 'width:150px' });
    const until = h('input', { id: 'ao-until', type: 'date' }), e = h('p', { class: 'err' }), sum = h('small', { class: 'mut', id: 'ao-sum' });
    const picks = h('div', { class: 'ao-items', id: 'ao-items' });
    const chosen = () => [...picks.querySelectorAll('input:checked')].map(x => x.value);
    // lista przedmiotów z cenami; odświeżana po zmianie katalogu (zaznaczenia zostają)
    async function items() {
      const cos = await mib.call('prof:allCosmetics', { lite: true }), on = new Set(chosen());
      all = Array.isArray(cos) ? cos : [];
      picks.replaceChildren(...all.map(c => h('label', { class: 'ck' }, h('input', { type: 'checkbox', value: c.id, checked: on.has(c.id) }), c.name + (c.price != null ? ' · ' + coins(c.price) : ''))));
      recalc();
    }
    const full = ids => ids.reduce((a, id) => a + ((all.find(c => c.id === id) || {}).price || 0), 0);
    const recalc = () => {
      const f = full(chosen()), p = Number(price.value);
      sum.textContent = f ? 'Zwykłe ceny razem: ' + coins(f) + (p > 0 && p < f ? ' → taniej o ' + Math.round((1 - p / f) * 100) + '%' : '') : 'Zaznacz przedmioty z ceną, żeby gracze widzieli zniżkę.';
    };
    picks.onchange = recalc; price.oninput = recalc;
    await items();
    let editing = null;
    const save = h('button', { class: 'b', id: 'ao-save', type: 'submit' }, 'Dodaj ofertę');
    const list = h('div', { id: 'ao-list' });
    const reset = () => { editing = null; name.value = price.value = until.value = ''; for (const x of picks.querySelectorAll('input')) x.checked = false; save.textContent = 'Dodaj ofertę'; e.textContent = ''; recalc(); };
    async function load() {
      const l = await call('admin_list_offers');
      if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
      list.replaceChildren(...(l.length ? l.map(o => {
        const ended = o.ends_at && new Date(o.ends_at) < new Date(), names = o.items.map(id => (all.find(c => c.id === id) || { name: id }).name);
        return h('div', { class: 'card arow' },
          h('div', {}, h('b', {}, o.name, ended ? h('em', { class: 'tag' }, 'zakończona') : null, o.full_price > o.price ? h('em', { class: 'tag sale' }, '−' + Math.round((1 - o.price / o.full_price) * 100) + '%') : null),
            h('span', { class: 'mut' }, names.join(', ') + ' · ' + coins(o.price) + ' coinsów' + (o.full_price > o.price ? ' zamiast ' + coins(o.full_price) : '') +
              (o.ends_at ? ' · do ' + new Date(o.ends_at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : ' · bez końca') + ' · sprzedane: ' + o.sold)),
          h('button', { class: 'b ghost', on: { click: () => {
            editing = o.id; name.value = o.name; price.value = o.price; until.value = o.ends_at && !ended ? new Date(new Date(o.ends_at) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10) : '';
            for (const x of picks.querySelectorAll('input')) x.checked = o.items.includes(x.value);
            save.textContent = 'Zapisz zmiany'; recalc(); name.focus();
          } } }, 'Edytuj'),
          h('button', { class: 'b danger', on: { click: async () => {
            if (!(await mibConfirm('Usunąć ofertę „' + o.name + '”? Kupione przedmioty zostają u graczy.', { danger: true, ok: 'Usuń' }))) return;
            const r = await call('admin_delete_offer', { p_id: o.id });
            if (failed(r)) return toast(err(r), 1);
            if (editing === o.id) reset();
            load();
          } } }, 'Usuń'));
      }) : [h('p', { class: 'empty' }, 'Nie ma jeszcze ofert.')]));
    }
    const form = h('form', { class: 'pform', on: { submit: async ev => {
      ev.preventDefault();
      save.disabled = true;
      const r = await call('admin_save_offer', { p_id: editing, p_name: name.value, p_items: chosen(), p_price: price.value ? Number(price.value) : null,
        p_ends: until.value ? new Date(until.value + 'T23:59:59').toISOString() : null });
      save.disabled = false;
      if (failed(r)) { e.textContent = err(r); return; }
      toast(editing ? 'Oferta zapisana.' : 'Oferta dodana. Gracze widzą ją w Sklepie.');
      reset(); load();
    } } },
      h('label', { class: 'sr' }, h('span', {}, 'Nazwa'), name),
      h('div', { class: 'sr' }, h('span', {}, 'Przedmioty'), h('span', { class: 'fld' }, picks, sum)),
      h('label', { class: 'sr' }, h('span', {}, 'Cena oferty'), h('span', { class: 'fld' }, price, h('small', { class: 'mut' }, 'Kto ma już część przedmiotów, płaci mniej (część ceny za brakujące).'))),
      h('label', { class: 'sr' }, h('span', {}, 'Do kiedy'), h('span', { class: 'fld' }, until, h('small', { class: 'mut' }, 'Do końca tego dnia; puste = bez końca. Gracze widzą, ile zostało.'))),
      e, h('div', { class: 'row' }, save, h('button', { class: 'b ghost', type: 'button', on: { click: reset } }, 'Wyczyść')));
    load();
    const box = h('div', { class: 'sec', id: 'ao' }, h('h3', {}, 'Oferty i pakiety'), h('p', { class: 'lead' }, 'Pakiet kilku przedmiotów albo jeden przedmiot taniej, z datą końca — w Sklepie u graczy na samej górze, z przekreśloną zwykłą ceną.'), form, list);
    box.reload = () => { items(); load(); };
    return box;
  }

  // ===== Kody prezentowe =====
  async function viewCodes(box) {
    const item = h('select', { id: 'ak-item' }), count = h('input', { type: 'number', min: 1, max: 100, value: 1, id: 'ak-count' });
    const uses = h('input', { type: 'number', min: 1, max: 100000, value: 1, id: 'ak-uses' }), until = h('input', { type: 'date', id: 'ak-until' });
    const own = h('input', { id: 'ak-code', maxlength: 24, placeholder: 'np. TURNIEJ2026 (puste = losowe kody)', autocomplete: 'off' });
    // MiB Coins z kodu (od 0.47.4): same coinsy (przedmiot „bez przedmiotu”) albo przedmiot i coinsy
    const coins = h('input', { type: 'number', min: 0, max: 1000000, value: 0, id: 'ak-coins' });
    own.oninput = () => { count.disabled = !!own.value.trim(); if (count.disabled) count.value = 1; };
    const e = h('p', { class: 'err' }), out = h('div', { id: 'ak-out' }), list = h('div', { id: 'ak-list' });
    const cos = await allWithTextures();
    item.replaceChildren(h('option', { value: '' }, 'bez przedmiotu (tylko MiB Coins)'), ...cos.map(c => h('option', { value: c.id }, c.name + ' (' + (TYPES[c.type] || c.type) + ')')));
    item.value = cos.length ? cos[0].id : '';
    const itemPrev = pickPreview(item, cos);
    async function load() {
      const l = await call('admin_list_codes');
      if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
      list.replaceChildren(...(l.length ? l.map(k => h('div', { class: 'card arow' },
        h('div', {}, h('b', { class: 'mono' }, k.code, k.expires_at && new Date(k.expires_at) < new Date() ? h('em', { class: 'tag' }, 'wygasł') : null),
          h('span', { class: 'mut' }, [k.cosmetic_name, k.coins ? Number(k.coins).toLocaleString('pl-PL') + ' MiB Coins' : null].filter(Boolean).join(' + ') + ', użyto ' + k.used_count + ' z ' + k.max_uses + (k.expires_at ? ', ważny do ' + fmtDate(k.expires_at) : ''))),
        h('button', { class: 'b ghost', on: { click: () => copy(k.code) } }, 'Kopiuj'),
        h('button', { class: 'b danger', on: { click: async () => { if (!(await mibConfirm('Usunąć kod ' + k.code + '?', { danger: true, ok: 'Usuń' }))) return; const r = await call('admin_delete_code', { p_code: k.code }); if (failed(r)) return toast(err(r), 1); load(); } } }, 'Usuń')))
        : [h('p', { class: 'empty' }, 'Nie ma jeszcze kodów.')]));
    }
    const gen = h('button', { class: 'b', type: 'submit', id: 'ak-go' }, 'Wygeneruj kody');
    const form = h('form', { class: 'pform', on: { submit: async ev => {
      ev.preventDefault();
      if (!item.value && !(+coins.value > 0)) { e.textContent = ERR.code_empty; return; }
      gen.disabled = true;
      const r = await call('admin_create_codes', { p_cosmetic: item.value || null, p_count: +count.value, p_max_uses: +uses.value, p_days: null,
        p_until: until.value ? new Date(until.value + 'T23:59:59').toISOString() : null, p_code: own.value.trim() || null, p_coins: Math.max(0, Math.floor(+coins.value || 0)) });
      gen.disabled = false;
      if (failed(r)) { e.textContent = err(r); return; }
      e.textContent = ''; own.value = ''; count.disabled = false;
      out.replaceChildren(h('div', { class: 'card' }, h('p', { class: 'mut' }, 'Nowe kody:'), h('pre', { class: 'mono codes' }, r.join('\n')),
        h('button', { class: 'b ghost', on: { click: () => copy(r.join('\n')) } }, 'Kopiuj wszystkie')));
      load();
    } } },
    h('div', { class: 'sr' }, h('span', {}, 'Przedmiot'), h('span', { class: 'row', style: 'align-items:flex-start' }, item, itemPrev)),
    h('label', { class: 'sr' }, h('span', {}, 'MiB Coins'), h('span', { class: 'fld' }, coins, h('small', { class: 'mut' }, 'Ile coinsów daje kod (0 = bez coinsów). Bez przedmiotu kod daje same coinsy; gracz, który ma już przedmiot, i tak dostaje coinsy.'))),
    h('label', { class: 'sr' }, h('span', {}, 'Ile kodów'), count),
    h('label', { class: 'sr' }, h('span', {}, 'Użyć na jeden kod'), h('span', { class: 'fld' }, uses, h('small', { class: 'mut' }, '1 = kod dla jednej osoby (np. zwycięzcy)'))),
    h('label', { class: 'sr' }, h('span', {}, 'Własna nazwa kodu'), h('span', { class: 'fld' }, own, h('small', { class: 'mut' }, 'Jeden kod, który łatwo podać na streamie albo Discordzie'))),
    h('label', { class: 'sr' }, h('span', {}, 'Ważny do'), h('span', { class: 'fld' }, until, h('small', { class: 'mut' }, 'Do końca tego dnia; puste = bez końca'))), e, h('div', { class: 'row' }, gen));
    box.append(form, out, h('div', { class: 'sec' }, h('h3', {}, 'Wszystkie kody'), list));
    load();
  }

  // ===== Gracze =====
  async function viewPlayers(box) {
    const q = h('input', { id: 'ap-q', placeholder: 'Nick, MIB-000001 albo e-mail' }), res = h('div', { id: 'ap-res' }), detail = h('div', { id: 'ap-detail' });
    async function search() {
      const l = await call('admin_find_players', { p_q: q.value });
      if (failed(l)) return res.replaceChildren(h('p', { class: 'err' }, err(l)));
      res.replaceChildren(...(l.length ? l.map(p => h('div', { class: 'card arow click', on: { click: () => show(p) } },
        h('div', {}, h('b', {}, p.nick, p.founder ? h('em', { class: 'tag founder' }, 'Założyciel') : null, p.banned ? h('em', { class: 'tag ban' }, 'ban') : p.warnings ? h('em', { class: 'tag' }, p.warnings + '/4') : null),
          h('span', { class: 'mut' }, window.MibProfile.formatMibId(p.num) + ', ' + p.email + ', od ' + fmtDate(p.created_at))),
        h('span', { class: 'mut' }, window.MibProfile.formatPlaytime(p.playtime_min || 0))))
        : [h('p', { class: 'empty' }, 'Nikogo nie znaleziono.')]));
    }
    async function show(p) {
      // moderator i pomocnik (od 1.2.0): tylko podgląd gracza i moderacja
      if (role() !== 'admin') {
        const v = await call('admin_player_view', { p_user: p.id });
        if (failed(v)) return toast(err(v), 1);
        detail.replaceChildren(h('div', { class: 'sec' }, h('h3', {}, p.nick + ' (' + window.MibProfile.formatMibId(p.num) + ')'), playerView(v),
          h('div', { class: 'sr' }, h('span', {}, p.banned ? 'Ban' + (p.ban_reason ? ': ' + p.ban_reason : '') : 'Ostrzeżenia i kary'),
            moderation(p, null, async () => { await search(); if (role() !== 'helper') loadBanned(); const x = (await call('admin_find_players', { p_q: window.MibProfile.formatMibId(p.num) }))[0]; if (x) show(x); }))));
        return;
      }
      const [owned, cos, view] = await Promise.all([call('admin_player_cosmetics', { p_user: p.id }), allWithTextures(), call('admin_player_view', { p_user: p.id })]);
      if (failed(owned)) return toast(err(owned), 1);
      const pick = h('select', { class: 'grant-pick', 'aria-label': 'Przedmiot' }, ...cos.filter(c => !owned.some(o => o.id === c.id)).map(c => h('option', { value: c.id }, c.name + ' (' + (TYPES[c.type] || c.type) + ')')));
      detail.replaceChildren(h('div', { class: 'sec' },
        h('h3', {}, p.nick + ' (' + window.MibProfile.formatMibId(p.num) + ')'),
        h('div', { class: 'sr' }, h('span', {}, 'E-mail'), h('b', {}, p.email)),
        h('div', { class: 'sr' }, h('span', {}, 'Czas gry'), h('b', {}, window.MibProfile.formatPlaytime(p.playtime_min || 0) + ', uruchomień: ' + (p.launches || 0))),
        h('div', { class: 'sr', id: 'ap-card' }, h('span', {}, 'Wizytówka'), h('span', { class: 'row' }, h('span', { class: 'mut' }, p.bio || p.fav_server ? [p.bio ? '„' + p.bio + '”' : null, p.fav_server].filter(Boolean).join(' · ') : '—'),
          p.bio || p.fav_server ? h('button', { class: 'b ghost', type: 'button', on: { click: async () => { if (!(await mibConfirm('Wyczyścić opis i ulubiony serwer gracza ' + p.nick + '?', { danger: true, ok: 'Wyczyść' }))) return;
            const r = await call('admin_clear_card', { p_user: p.id }); if (failed(r)) return toast(err(r), 1); toast('Wizytówka wyczyszczona.'); show({ ...p, bio: null, fav_server: null }); } } }, 'Wyczyść') : null)),
        h('div', { class: 'sr' }, h('span', {}, 'Przedmioty'), ownedBox(p, owned, cos)),
        h('div', { class: 'sr' }, h('span', {}, 'Daj przedmiot'), h('span', { class: 'row' }, pick,
          h('button', { class: 'b', on: { click: async () => { if (!pick.value) return; const r = await call('admin_grant', { p_user: p.id, p_cosmetic: pick.value }); if (failed(r)) return toast(err(r), 1); toast('Przedmiot dodany.'); show(p); } } }, 'Daj'), pickPreview(pick, cos))),
        coinsRow(p),
        h('div', { class: 'sr' }, h('span', {}, 'Wyślij prezent (z oknem „Odbierz”)'), await giftForm(p.id, null, () => show(p), owned)),
        h('div', { class: 'sr' }, h('span', {}, p.banned ? 'Ban' + (p.ban_reason ? ': ' + p.ban_reason : '') : 'Ostrzeżenia i kary'),
          moderation(p, null, async () => { await search(); loadBanned(); const x = (await call('admin_find_players', { p_q: window.MibProfile.formatMibId(p.num) }))[0]; if (x) show(x); })),
        failed(view) ? null : h('div', { class: 'sr' }, h('span', {}, 'Oczami gracza'), playerView(view)),
        failed(view) ? null : staffRow(p, view, () => show(p)),
        messageRow(p),
        delBox(p)));
    }
    // Podgląd gracza (od 1.2.0): to, co widzi on sam — rola, twórca, wyciszenie, ban czasowy, przedmioty, lista życzeń, odwołanie
    function playerView(v) {
      const dt = d => new Date(d).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }), ROLE = { admin: 'Admin', moderator: 'Moderator', helper: 'Pomocnik' };
      const line = (l, x) => (x == null || x === '' ? null : h('div', { class: 'pv-l' }, h('span', { class: 'mut' }, l), h('b', {}, String(x))));
      return h('div', { class: 'pview', id: 'ap-view' },
        line('Rola', v.role ? ROLE[v.role] || v.role : null), line('Twórca', v.creator ? 'tak (znaczek ✓ Twórca)' : null),
        line('Wyciszony do', v.muted_until ? dt(v.muted_until) : null), line('Ban do', v.banned && v.banned_until ? dt(v.banned_until) : v.banned ? 'na zawsze' : null),
        line('Ostrzeżenia (90 dni)', v.warnings), line('MiB Coins', v.coins), line('Przedmioty', v.owned), line('Znajomi', v.friends), line('Zalogowane urządzenia', v.sessions),
        line('Opis', v.bio), line('Ulubiony serwer', v.fav_server), line('Lista życzeń', (v.wishlist || []).length ? v.wishlist.join(', ') : null),
        v.appeal ? line('Odwołanie (' + ({ open: 'czeka', accepted: 'przyjęte', rejected: 'odrzucone' }[v.appeal.status] || v.appeal.status) + ')', '„' + v.appeal.body + '”') : null);
    }
    // Rola i znaczek twórcy (tylko admin)
    function staffRow(p, v, again) {
      const sel = h('select', { id: 'ap-role' }, h('option', { value: '' }, 'Gracz'), h('option', { value: 'helper' }, 'Pomocnik'), h('option', { value: 'moderator' }, 'Moderator'));
      sel.value = v.role === 'helper' || v.role === 'moderator' ? v.role : '';
      sel.disabled = v.role === 'admin';
      const cr = h('input', { type: 'checkbox', id: 'ap-creator', checked: !!v.creator });
      sel.onchange = async () => { const r = await call('admin_set_staff', { p_user: p.id, p_role: sel.value || null }); if (failed(r)) { toast(err(r), 1); return again(); } toast(sel.value ? 'Rola nadana.' : 'Rola odebrana.'); };
      cr.onchange = async () => { const r = await call('admin_set_creator', { p_user: p.id, p_on: cr.checked }); if (failed(r)) { toast(err(r), 1); return again(); } toast(cr.checked ? 'Gracz ma znaczek ✓ Twórca.' : 'Znaczek twórcy zdjęty.'); };
      return h('div', { class: 'sr' }, h('span', {}, 'Rola i znaczek'), h('span', { class: 'fld' }, h('span', { class: 'row', style: 'align-items:center' }, sel, h('label', { class: 'ck' }, cr, ' Twórca (YouTube, Twitch, TikTok)')),
        h('small', { class: 'mut' }, 'Pomocnik: zgłoszenia, ostrzeżenia, wyciszenie do 24 godz. Moderator: do tego bany, odwołania, nazwy i wizytówki. Panel otwiera się im po potwierdzeniu konta Minecraft.')));
    }
    // Wiadomość od administracji: okno w launcherze gracza i okienko w grze
    function messageRow(p) {
      const t = h('input', { id: 'ap-msg-t', maxlength: 80, placeholder: 'Tytuł, np. Ważne o Twoim koncie' }), b = h('textarea', { id: 'ap-msg-b', maxlength: 1000, rows: 2, placeholder: 'Treść wiadomości' });
      const go = h('button', { class: 'b', type: 'button', id: 'ap-msg-go', on: { click: async () => {
        const r = await call('admin_message', { p_user: p.id, p_title: t.value, p_body: b.value });
        if (failed(r)) return toast(err(r), 1);
        t.value = b.value = ''; toast('Wiadomość wysłana. Gracz zobaczy ją w launcherze i w grze.');
      } } }, 'Wyślij');
      return h('div', { class: 'sr' }, h('span', {}, 'Wiadomość od administracji'), h('span', { class: 'fld' }, t, b, h('span', { class: 'row' }, go)));
    }
    // Przedmioty gracza (od 0.34.0): zwijana lista (zwinięta, gdy jest ich dużo), Zabierz przy każdym, a dla całego
    // katalogu „Daj wszystkie” (brakujące) i „Zabierz wszystkie” (też zdejmuje założone)
    function ownedBox(p, owned, cos) {
      const missing = cos.filter(c => !owned.some(o => o.id === c.id)).length;
      const all = async (fn, ask, done) => {
        if (!(await mibConfirm(ask, fn === 'admin_revoke_all' ? { danger: true, ok: 'Zabierz' } : { ok: 'Daj' }))) return;
        const r = await call(fn, { p_user: p.id });
        if (failed(r)) return toast(err(r), 1);
        toast(done.replace('%d', r));
        show(p);
      };
      const giveAll = h('button', { class: 'b', id: 'ap-grant-all', type: 'button', disabled: !missing,
        on: { click: () => all('admin_grant_all', 'Dać graczowi ' + p.nick + ' wszystkie brakujące przedmioty (' + missing + ')?', 'Dodano przedmiotów: %d.') } }, 'Daj wszystkie' + (missing ? ' (' + missing + ')' : ''));
      const takeAll = h('button', { class: 'b danger', id: 'ap-revoke-all', type: 'button', disabled: !owned.length,
        on: { click: () => all('admin_revoke_all', 'Zabrać graczowi ' + p.nick + ' wszystkie przedmioty (' + owned.length + ')? Tego nie da się cofnąć.', 'Zabrano przedmiotów: %d.') } }, 'Zabierz wszystkie');
      const chips = owned.map(o => h('span', { class: 'own-chip', title: (SOURCES[o.source] || o.source) },
        h('span', {}, o.name), h('button', { class: 'x', type: 'button', title: 'Zabierz', 'aria-label': 'Zabierz ' + o.name,
          on: { click: async () => { const r = await call('admin_revoke', { p_user: p.id, p_cosmetic: o.id }); if (failed(r)) return toast(err(r), 1); show(p); } } }, '✕')));
      return h('span', { class: 'fld' },
        h('span', { class: 'row' }, giveAll, takeAll),
        owned.length ? h('details', { class: 'own-box', id: 'ap-owned', open: owned.length <= 8 },
          h('summary', {}, h('b', {}, 'Ma ' + owned.length + ' ' + (owned.length === 1 ? 'przedmiot' : owned.length % 10 >= 2 && owned.length % 10 <= 4 && (owned.length % 100 < 10 || owned.length % 100 >= 20) ? 'przedmioty' : 'przedmiotów'))),
          h('div', { class: 'own-chips' }, ...chips)) : h('span', { class: 'mut' }, 'brak'));
    }
    // MiB Coins gracza: dodanie albo zabranie (minus) z powodem, np. „zakup na stronie”
    function coinsRow(p) {
      const amount = h('input', { id: 'ap-coins', type: 'number', step: 100, placeholder: 'np. 1000 albo -500', style: 'width:150px' });
      const why = h('input', { id: 'ap-coins-why', maxlength: 200, placeholder: 'Powód (opcjonalnie)' });
      const bal = h('b', { id: 'ap-coins-bal' }, (p.coins || 0).toLocaleString('pl-PL'));
      const go = h('button', { class: 'b', id: 'ap-coins-go', type: 'button', on: { click: async () => {
        const n = Number(amount.value);
        if (!Number.isInteger(n) || !n) return toast(ERR.coins_amount, 1);
        // duża kwota (od 1.2.0): jeszcze jedno pytanie — łatwo dopisać zero za dużo
        if (Math.abs(n) > 5000 && !(await mibConfirm((n > 0 ? 'Dodać ' : 'Zabrać ') + Math.abs(n).toLocaleString('pl-PL') + ' MiB Coins graczowi ' + p.nick + '? To duża kwota.', { ok: n > 0 ? 'Dodaj' : 'Zabierz', danger: n < 0 }))) return;
        go.disabled = true;
        const r = await call('admin_give_coins', { p_user: p.id, p_amount: n, p_reason: why.value });
        go.disabled = false;
        if (failed(r)) return toast(err(r), 1);
        p.coins = r; bal.textContent = Number(r).toLocaleString('pl-PL'); amount.value = why.value = '';
        toast(n > 0 ? 'Dodano ' + n + ' MiB Coins.' : 'Zabrano ' + -n + ' MiB Coins.');
      } } }, 'Zmień saldo');
      // historia coinsów gracza (zakupy, prezenty, nagrody dzienne, zmiany od admina)
      const hist = h('div', { class: 'coin-log', id: 'ap-coins-log', hidden: true });
      const histBtn = h('button', { class: 'b ghost', id: 'ap-coins-hist', type: 'button', on: { click: async () => {
        if (!hist.hidden) { hist.hidden = true; return; }
        const l = await call('admin_coin_log', { p_user: p.id });
        if (failed(l)) return toast(err(l), 1);
        const what = x => ({ buy: 'Zakup: ' + x.label, gift: 'Prezent dla ' + (x.friend || '?') + ': ' + x.label, offer: 'Pakiet: ' + x.label,
          daily: 'Nagroda dzienna (' + x.item + '. dzień)', code: 'Kod: ' + x.label, refund: x.label || 'Zwrot' })[x.kind] || (x.delta > 0 ? 'Od admina' : 'Zabrane przez admina') + (x.label ? ': ' + x.label : '');
        // zwrot zakupu (od 1.2.0): kupiony przedmiot albo nieodebrany prezent
        const refund = x => (x.kind === 'buy' || x.kind === 'gift') && x.delta < 0 ? h('button', { class: 'b ghost sm', type: 'button', on: { click: async e => {
          if (!(await mibConfirm('Zwrócić ' + coins(-x.delta) + ' MiB Coins graczowi ' + p.nick + '? ' + (x.kind === 'buy' ? 'Kupiony przedmiot zniknie z jego profilu.' : 'Nieodebrany prezent zniknie.'), { ok: 'Zwróć' }))) return;
          e.target.disabled = true;
          const r = await call('admin_refund', { p_log: x.id });
          if (failed(r)) { e.target.disabled = false; return toast(err(r), 1); }
          p.coins = r; bal.textContent = Number(r).toLocaleString('pl-PL'); toast('Zwrócono coinsy.'); hist.hidden = true; histBtn.click();
        } } }, 'Zwrot') : null;
        hist.replaceChildren(...(l.length ? l.map(x => h('div', { class: 'cl-row' }, h('span', { class: 'cl-t' }, h('span', {}, what(x)), h('small', { class: 'mut' }, new Date(x.created_at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }))),
          h('b', { class: 'cl-d ' + (x.delta > 0 ? 'plus' : 'minus') }, (x.delta > 0 ? '+' : '−') + coins(Math.abs(x.delta))), h('small', { class: 'mut cl-b' }, coins(x.balance)), refund(x)))
          : [h('p', { class: 'mut' }, 'Brak zmian.')]));
        hist.hidden = false;
      } } }, 'Historia');
      return h('div', { class: 'sr' }, h('span', {}, 'MiB Coins'), h('span', { class: 'fld' }, h('span', {}, 'Saldo: ', bal), h('span', { class: 'row' }, amount, why, go, histBtn), hist));
    }
    // Usunięcie konta: potwierdzenie wpisaniem nicku (Electron nie obsługuje prompt())
    function delBox(p) {
      const conf = h('input', { id: 'ap-del-nick', placeholder: 'Wpisz nick: ' + p.nick, autocomplete: 'off' });
      const del = h('button', { class: 'b danger', id: 'ap-del', disabled: true, on: { click: async () => {
        del.disabled = true;
        const r = await call('admin_delete_player', { p_user: p.id });
        if (failed(r)) { del.disabled = false; return toast(err(r), 1); }
        toast('Konto usunięte.'); detail.replaceChildren(); search();
      } } }, 'Usuń konto');
      conf.oninput = () => { del.disabled = conf.value !== p.nick; };
      return h('div', { class: 'sr' }, h('span', {}, 'Usuń konto (nieodwracalne)'), h('span', { class: 'row' }, conf, del));
    }
    // Zbanowani (od 0.38.0): od razu lista z „Odbanuj”, bez szukania gracza
    const banned = h('details', { class: 'own-box ban-box', id: 'ap-banned' });
    async function loadBanned() {
      const l = await call('admin_list_banned');
      if (failed(l)) return banned.replaceChildren(h('summary', {}, h('b', {}, 'Zbanowani')), h('p', { class: 'err pf-other-in' }, err(l)));
      banned.hidden = false;
      banned.replaceChildren(h('summary', {}, h('b', {}, 'Zbanowani gracze: ' + l.length)),
        h('div', { class: 'ban-list' }, ...(l.length ? l.map(b => h('div', { class: 'card arow', 'data-id': b.id },
          h('div', {}, h('b', {}, b.nick, h('em', { class: 'tag ban' }, 'ban')),
            h('span', { class: 'mut' }, window.MibProfile.formatMibId(b.num) + ', od ' + fmtDate(b.banned_at) + (b.ban_reason ? ' — ' + b.ban_reason : '') + ', ostrzeżenia: ' + (b.warnings || 0) + '/4')),
          h('button', { class: 'b', type: 'button', on: { click: async e => {
            if (!(await mibConfirm('Zdjąć bana graczowi ' + b.nick + '? Ostrzeżenia wrócą do zera.', { ok: 'Odbanuj' }))) return;
            e.target.disabled = true;
            const r = await call('admin_unban', { p_user: b.id });
            if (failed(r)) { e.target.disabled = false; return toast(err(r), 1); }
            toast(b.nick + ' odbanowany.');
            loadBanned(); search();
          } } }, 'Odbanuj'))) : [h('p', { class: 'empty' }, 'Nikt nie jest zbanowany.')])));
      if (l.length) banned.open = true;
    }
    box.append(...(role() === 'admin' ? [await giftAllBox()] : []), ...(role() !== 'helper' ? [banned] : []), h('form', { class: 'row', on: { submit: ev => { ev.preventDefault(); search(); } } }, q, h('button', { class: 'b', type: 'submit' }, 'Szukaj')), res, detail);
    search(); if (role() !== 'helper') loadBanned();
  }
  // Prezent dla wszystkich (np. święta, 1000 graczy): każdy, kto nie ma tego kosmetyku, dostanie okno „Masz prezent!”
  async function giftAllBox() {
    const cos = await allWithTextures();
    const pick = h('select', { id: 'ga-pick', 'aria-label': 'Kosmetyk' }, ...cos.map(c => h('option', { value: c.id }, c.name + ' (' + (TYPES[c.type] || c.type) + ')')));
    const note = h('input', { id: 'ga-note', maxlength: 200, placeholder: 'Wiadomość, np. Wesołych Świąt od MiB!' });
    const go = h('button', { class: 'b', id: 'ga-go', type: 'button', on: { click: async () => {
      if (!pick.value) return toast('Najpierw dodaj przedmiot w zakładce Kosmetyki.', 1);
      if (!(await mibConfirm('Wysłać „' + pick.selectedOptions[0].textContent + '” wszystkim graczom, którzy go nie mają?'))) return;
      go.disabled = true;
      const r = await call('admin_gift_all', { p_cosmetic: pick.value, p_message: note.value });
      go.disabled = false;
      if (failed(r)) return toast(err(r), 1);
      toast(r ? 'Prezent wysłany do ' + r + ' graczy.' : 'Wszyscy gracze już mają ten przedmiot.');
      note.value = '';
    } } }, 'Wyślij wszystkim');
    return h('div', { class: 'sec', id: 'ga' }, h('h3', {}, 'Prezent dla wszystkich'), h('p', { class: 'mut' }, 'Każdy gracz bez bana, który nie ma tego przedmiotu, zobaczy okno „Masz prezent!”.'),
      h('div', { class: 'row gift-form' }, pick, note, go, pickPreview(pick, cos)));
  }

  // ===== Wykres graczy: dzień po dniu profile w launcherze i w grze (linie) oraz nowe profile (słupki) =====
  // Kolory sprawdzone walidatorem dataviz na tle --slab (ametyst, morski, pomarańczowy); tekst zawsze w kolorach tekstu.
  const SERIES = [['players', 'W launcherze', '#a855f7'], ['played', 'W grze', '#199e70'], ['new_profiles', 'Nowe profile', '#d95926']];
  function activityChart(rows) {
    const W = 640, H = 200, L = 34, R = 34, T = 10, B = 24, pw = W - L - R, ph = H - T - B, n = rows.length;
    const max = Math.max(1, ...rows.flatMap(r => [r.players, r.played, r.new_profiles]));
    const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(x => x * 4 >= max) || Math.ceil(max / 4);
    const top = step * 4, x = i => L + (n === 1 ? pw / 2 : (i + 0.5) * pw / n), y = v => T + ph - (v / top) * ph;
    const fmtD = d => d.slice(8, 10) + '.' + d.slice(5, 7), bw = Math.max(2, Math.min(24, pw / n - 4));
    let svg = '';
    for (let k = 0; k <= 4; k++) svg += `<line x1="${L}" x2="${L + pw}" y1="${y(k * step)}" y2="${y(k * step)}" class="ac-grid"/><text x="${L - 6}" y="${y(k * step) + 4}" class="ac-tick" text-anchor="end">${k * step}</text>`;
    rows.forEach((r, i) => {
      if (r.new_profiles) { const h2 = Math.max(2, ph * r.new_profiles / top), x0 = x(i) - bw / 2, y0 = T + ph - h2, rr = Math.min(4, bw / 2, h2);
        svg += `<path d="M${x0} ${T + ph}V${y0 + rr}Q${x0} ${y0} ${x0 + rr} ${y0}H${x0 + bw - rr}Q${x0 + bw} ${y0} ${x0 + bw} ${y0 + rr}V${T + ph}Z" fill="${SERIES[2][2]}"/>`; }
      if (i % 7 === (n - 1) % 7) svg += `<text x="${x(i)}" y="${H - 6}" class="ac-tick" text-anchor="middle">${fmtD(r.day)}</text>`;
    });
    const ends = [];
    for (const [key, , color] of SERIES.slice(0, 2)) {
      svg += `<polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${rows.map((r, i) => x(i) + ',' + y(r[key])).join(' ')}"/>`;
      ends.push([key, y(rows[n - 1][key])]);
    }
    // podpisy na końcu linii tylko wtedy, gdy się nie nakładają (inaczej legenda i dymek)
    const apart = Math.abs(ends[0][1] - ends[1][1]) >= 14;
    for (const [key, , color] of SERIES.slice(0, 2)) {
      const yy = y(rows[n - 1][key]);
      svg += `<circle cx="${x(n - 1)}" cy="${yy}" r="4" fill="${color}" class="ac-ring"/>`;
      if (apart) svg += `<text x="${x(n - 1) + 9}" y="${yy + 4}" class="ac-end">${rows[n - 1][key]}</text>`;
    }
    svg += `<line class="ac-cross" x1="0" x2="0" y1="${T}" y2="${T + ph}" visibility="hidden"/><g class="ac-dots" visibility="hidden">${SERIES.slice(0, 2).map(([k, , c]) => `<circle r="4" fill="${c}" class="ac-ring" data-k="${k}"/>`).join('')}</g>`;
    svg += rows.map((r, i) => `<rect class="ac-hit" data-i="${i}" x="${L + i * pw / n}" y="${T}" width="${pw / n}" height="${ph}" fill="transparent"/>`).join('');
    const legend = h('div', { class: 'ac-legend' }, ...SERIES.map(([, l, c], i) => h('span', {}, h('i', { class: i < 2 ? 'ln' : 'sq', style: 'background:' + c }), l)));
    const plot = h('div', { class: 'ac-plot', tabindex: 0, 'aria-label': 'Wykres graczy dziennie, strzałki zmieniają dzień' });
    plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gracze z profilem MiB dziennie, ${n} dni">${svg}</svg>`;
    const tip = h('div', { class: 'ac-tip', hidden: true });
    plot.append(tip);
    const svgEl = plot.querySelector('svg'), cross = svgEl.querySelector('.ac-cross'), dots = svgEl.querySelector('.ac-dots');
    let cur = -1;
    function at(i) {
      cur = i;
      if (i < 0) { cross.setAttribute('visibility', 'hidden'); dots.setAttribute('visibility', 'hidden'); tip.hidden = true; return; }
      const r = rows[i];
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible'); dots.setAttribute('visibility', 'visible');
      for (const d of dots.children) { d.setAttribute('cx', x(i)); d.setAttribute('cy', y(r[d.dataset.k])); }
      tip.replaceChildren(h('b', {}, fmtDate(r.day)), ...SERIES.map(([k, l, c]) => h('div', {}, h('i', { style: 'background:' + c }), l + ': ', h('b', {}, String(r[k])))));
      tip.hidden = false;
      const left = x(i) / W * plot.clientWidth;
      tip.style.left = Math.min(Math.max(0, left - 70), plot.clientWidth - 150) + 'px';
    }
    svgEl.addEventListener('mousemove', e => { const hit = e.target.closest('.ac-hit'); if (hit) at(+hit.dataset.i); });
    svgEl.addEventListener('mouseleave', () => at(-1));
    plot.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); at(Math.max(0, Math.min(n - 1, (cur < 0 ? n : cur) + (e.key === 'ArrowLeft' ? -1 : 1)))); } });
    plot.addEventListener('focus', () => at(n - 1));
    plot.addEventListener('blur', () => at(-1));
    const table = h('details', { class: 'ac-table' }, h('summary', {}, 'Tabela'), h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Dzień'), ...SERIES.map(([, l]) => h('th', {}, l)))),
      h('tbody', {}, ...rows.slice().reverse().map(r => h('tr', {}, h('td', {}, fmtDate(r.day)), ...SERIES.map(([k]) => h('td', {}, String(r[k]))))))));
    return h('div', { class: 'ac', id: 'as-chart' }, legend, plot, table);
  }

  // ===== Statystyki =====
  async function viewStats(box) {
    const r = await call('admin_stats');
    if (failed(r)) return box.append(h('p', { class: 'err' }, err(r)));
    // wersje launchera i systemy z ostatnich 30 dni (od 1.2.0; launcher zgłasza je, gdy gracz ma włączone raporty błędów)
    call('admin_launcher_stats').then(ls => {
      if (failed(ls) || !ls || !ls.total) return;
      const bars = (l, key, name) => l.map(x => h('div', { class: 'lv-row' }, h('span', {}, name(x[key])), h('span', { class: 'lv-bar' }, h('i', { style: 'width:' + Math.max(2, Math.round(x.n / ls.total * 100)) + '%' })), h('b', {}, x.n + ' (' + Math.round(x.n / ls.total * 100) + '%)')));
      box.append(h('div', { class: 'sec', id: 'as-launch' }, h('h3', {}, 'Wersje launchera i systemy (30 dni)'), h('p', { class: 'mut' }, 'Instalacje: ' + ls.total + '. Starsze wersje to gracze, którzy jeszcze nie zaktualizowali launchera.'),
        h('div', { class: 'lv' }, ...bars(ls.versions, 'version', v => window.MibProfile.versionLabel(v))), h('div', { class: 'lv' }, ...bars(ls.systems, 'os', o => ({ win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[o] || o)))));
    });
    const row = (l, v) => h('div', { class: 'sr' }, h('span', {}, l), h('b', {}, String(v)));
    const tile = (l, v) => h('div', { class: 'stat' }, h('b', {}, String(v)), h('span', {}, l));
    const list = (l, key, empty) => l && l.length ? l.map(x => row(x[key], x.players + (x.players === 1 ? ' gracz' : ' graczy'))) : [h('p', { class: 'empty' }, empty)];
    box.append(h('div', { class: 'sec', id: 'as-now' }, h('h3', {}, 'Teraz'), h('div', { class: 'stats' },
      tile('W grze (profile MiB)', r.nowGame || 0), tile('W launcherze', r.nowLauncher || 0), tile('W grze z modem MiB (też bez profilu)', r.nowMod || 0)),
      h('p', { class: 'mut' }, 'Najpopularniejsze serwery (tylko gracze, którzy pokazują serwer znajomym) i wersje gry teraz:'),
      ...list(r.nowServers, 'server', 'Nikt nie gra teraz na serwerze.'), ...list(r.nowVersions, 'version', 'Nikt nie gra teraz.'),
      h('div', { class: 'row' }, h('button', { class: 'b ghost', type: 'button', on: { click: () => { box.replaceChildren(); viewStats(box); } } }, 'Odśwież'))));
    const days = h('select', { id: 'as-days', 'aria-label': 'Zakres wykresu' }, h('option', { value: 30 }, 'Ostatnie 30 dni'), h('option', { value: 90 }, 'Ostatnie 90 dni'));
    const chartBox = h('div', {}, h('p', { class: 'mut' }, 'Wczytywanie…'));
    async function chart() {
      const a = await call('admin_activity', { p_days: +days.value });
      if (failed(a)) return chartBox.replaceChildren(h('p', { class: 'err' }, err(a)));
      chartBox.replaceChildren(activityChart(a));
    }
    days.onchange = chart;
    box.append(h('div', { class: 'sec' }, h('div', { class: 'row', style: 'align-items:center;justify-content:space-between' }, h('h3', {}, 'Gracze dziennie'), days),
      h('p', { class: 'mut' }, 'Profile MiB z otwartym launcherem, z nich w grze, i nowe profile (czas polski). Liczy od wersji 0.20.0.'), chartBox));
    chart();
    box.append(retentionStats(), featureStats());
    box.append(h('div', { class: 'sec' }, h('h3', {}, 'Gracze'), h('div', { class: 'stats' },
      tile('Profile MiB', r.profiles), tile('Nowe w ostatnich 7 dniach', r.new7), tile('Grali w ostatnich 7 dniach', r.active7), tile('Wolne miejsca Założyciela', r.foundersLeft))),
    h('div', { class: 'sec' }, h('h3', {}, 'Kosmetyki'), h('div', { class: 'stats' }, tile('Przedmioty w katalogu', r.cosmetics), tile('Przedmioty u graczy', r.owned))),
    h('div', { class: 'sec' }, h('h3', {}, 'Najpopularniejsze wersje'),
      ...(r.versions.length ? r.versions.map(v => row(v.version, window.MibProfile.formatPlaytime(v.min) + ', uruchomień: ' + v.runs)) : [h('p', { class: 'empty' }, 'Brak danych o grze.')])));
    box.append(shopStats());
  }

  // Powroty graczy (od 1.1.0): ilu z nowych profili MiB wróciło do launchera po 1, 7 i 30 dniach, grupy tygodniowe, aktywni
  const pct = (a, b) => (b ? Math.round(a / b * 100) + '%' : '—');
  function retentionStats() {
    const body = h('div', {}, h('p', { class: 'mut' }, 'Wczytywanie…'));
    const tile = (l, v, hint) => h('div', { class: 'stat', title: hint || null }, h('b', {}, v), h('span', {}, l));
    (async () => {
      const r = await call('admin_retention');
      if (failed(r)) return body.replaceChildren(h('p', { class: 'err' }, err(r)));
      const back = (k, l) => tile(l, pct(r[k].back, r[k].base), r[k].back + ' z ' + r[k].base + ' profili założonych co najmniej tyle dni temu');
      const day = d => new Date(d + 'T12:00:00').toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
      const cell = (n, all, ready) => h('td', {}, ready ? pct(n, all) + (all ? ' (' + n + ')' : '') : '—');
      body.replaceChildren(
        h('div', { class: 'stats', id: 'ar-tiles' }, back('d1', 'Wróciło po 1 dniu'), back('d7', 'Wróciło po 7 dniach'), back('d30', 'Wróciło po 30 dniach'),
          tile('Aktywni dziś', String(r.active.day)), tile('Aktywni w 7 dni', String(r.active.week)), tile('Aktywni w 30 dni', String(r.active.month), 'Stosunek dziś / 30 dni: ' + pct(r.active.day, r.active.month))),
        r.weeks.length ? h('table', { class: 'ac-table ar-weeks', id: 'ar-weeks' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Tydzień założenia'), h('th', {}, 'Nowe profile'), h('th', {}, 'Wrócili po 1 dniu'), h('th', {}, 'Wrócili po 7 dniach'))),
          h('tbody', {}, ...r.weeks.map(w => h('tr', {}, h('td', {}, 'od ' + day(w.week)), h('td', {}, String(w.new)), cell(w.back1, w.new, w.ready1), cell(w.back7, w.new, w.ready7)))))
          : h('p', { class: 'empty' }, 'Brak nowych profili w ostatnich 90 dniach.'));
    })();
    return h('div', { class: 'sec', id: 'ar' }, h('h3', {}, 'Powroty graczy'),
      h('p', { class: 'mut' }, 'Profile MiB założone w ostatnich 90 dniach. „Wrócił po 7 dniach” = otworzył launcher co najmniej tydzień po założeniu profilu. „—” = za wcześnie, żeby to ocenić.'), body);
  }
  // Używane funkcje (od 1.1.0): ilu graczy z profilem MiB czegoś użyło w okresie — na tle aktywnych (byli w launcherze)
  const FEATURES = { game: 'Grali w Minecrafta', friends: 'Mają znajomych', messages: 'Pisali do znajomych', party: 'Dołączyli do party', invites: 'Zapraszali do gry',
    daily: 'Odbierali nagrodę dzienną', shop: 'Kupowali w sklepie', codes: 'Wpisali kod', outfits: 'Zapisali zestaw', ideas: 'Wysłali pomysł', bugs: 'Zgłosili błąd',
    cosmetics: 'Noszą kosmetyki', style: 'Mają własny motyw launchera', parts: 'Zmienili wygląd przycisków i pasków' };
  function featureStats() {
    const period = h('select', { id: 'af-days', 'aria-label': 'Okres' }, h('option', { value: '7' }, 'Ostatnie 7 dni'), h('option', { value: '30', selected: true }, 'Ostatnie 30 dni'), h('option', { value: '90' }, 'Ostatnie 90 dni'));
    const body = h('div', {}, h('p', { class: 'mut' }, 'Wczytywanie…'));
    async function load() {
      const f = await call('admin_features', { p_days: +period.value });
      if (failed(f)) return body.replaceChildren(h('p', { class: 'err' }, err(f)));
      const rows = [...f.rows].sort((a, b) => b.users - a.users), max = Math.max(1, f.active, ...rows.map(x => x.users));
      body.replaceChildren(h('p', { class: 'mut' }, 'Aktywni w tym okresie: ' + f.active + (f.active === 1 ? ' gracz' : ' graczy') + '.'),
        h('div', { class: 'af-list', id: 'af-list' }, ...rows.map(x => h('div', { class: 'af-row', 'data-id': x.id },
          h('span', {}, FEATURES[x.id] || x.id, x.count ? h('small', { class: 'mut' }, ' · ' + coins_(x.count) + ' wiadomości') : null),
          h('i', { class: 'af-bar', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.round(x.users / max * 100) + '%' })),
          h('b', {}, x.users + (f.active ? ' · ' + pct(x.users, f.active) : ''))))));
    }
    period.onchange = load;
    load();
    return h('div', { class: 'sec', id: 'af' }, h('div', { class: 'row', style: 'align-items:center;justify-content:space-between' }, h('h3', {}, 'Używane funkcje'), period),
      h('p', { class: 'mut' }, 'Ilu graczy z profilem MiB użyło danej funkcji w wybranym okresie. Procent liczony od aktywnych (otwierali launcher).'), body);
  }

  // Sklep (od 0.47.3): wydane coinsy, ile zakupów i kupujących, co się sprzedaje, pakiety, kolekcje świąt i wykres dzienny
  function shopStats() {
    const period = h('select', { id: 'ass-days', 'aria-label': 'Okres' }, h('option', { value: '7' }, 'Ostatnie 7 dni'), h('option', { value: '30', selected: true }, 'Ostatnie 30 dni'),
      h('option', { value: '90' }, 'Ostatnie 90 dni'), h('option', { value: '' }, 'Od początku'));
    const body = h('div', {}, h('p', { class: 'mut' }, 'Wczytywanie…'));
    const tile = (l, v, hint) => h('div', { class: 'stat', title: hint || null }, h('b', {}, v), h('span', {}, l));
    const line = (name, sub, sales, coins) => h('div', { class: 'sr' }, h('span', {}, name, sub ? h('small', { class: 'mut' }, ' · ' + sub) : null),
      h('b', {}, sales + (sales === 1 ? ' raz' : ' razy') + ' · ' + coins_(coins) + ' coinsów'));
    const block = (title, rows, empty) => h('div', { class: 'ass-block' }, h('h4', {}, title), ...(rows.length ? rows : [h('p', { class: 'empty' }, empty)]));
    function bars(days) {
      const W = 640, H = 150, L = 40, T = 8, B = 22, pw = W - L - 8, ph = H - T - B, n = days.length, max = Math.max(1, ...days.map(d => d.spent));
      const step = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find(x => x * 4 >= max) || Math.ceil(max / 4), top = step * 4;
      const bw = Math.max(2, Math.min(18, pw / n - 3));
      let svg = '';
      for (let k = 0; k <= 4; k++) { const y = T + ph - (k / 4) * ph; svg += `<line x1="${L}" x2="${L + pw}" y1="${y}" y2="${y}" class="ac-grid"/><text x="${L - 6}" y="${y + 4}" class="ac-tick" text-anchor="end">${coins_(k * step)}</text>`; }
      days.forEach((d, i) => {
        const cx = L + (i + 0.5) * pw / n, hh = d.spent ? Math.max(2, ph * d.spent / top) : 0;
        if (hh) svg += `<rect x="${cx - bw / 2}" y="${T + ph - hh}" width="${bw}" height="${hh}" rx="${Math.min(3, bw / 2)}" fill="${SERIES[0][2]}"><title>${fmtDate(d.day)}: ${coins_(d.spent)} coinsów, zakupów: ${d.sales}</title></rect>`;
        if (i % 7 === (n - 1) % 7) svg += `<text x="${cx}" y="${H - 6}" class="ac-tick" text-anchor="middle">${d.day.slice(8, 10)}.${d.day.slice(5, 7)}</text>`;
      });
      const el = h('div', { class: 'ac-plot', id: 'ass-chart' });
      el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Wydane MiB Coins dziennie, ${n} dni">${svg}</svg>`;
      return el;
    }
    async function load() {
      const r = await call('admin_shop_stats', { p_days: period.value ? +period.value : null });
      if (failed(r)) return body.replaceChildren(h('p', { class: 'err' }, err(r)));
      body.replaceChildren(
        h('div', { class: 'stats', id: 'ass-tiles' }, tile('Wydane coinsy', coins_(r.spent), 'Zakupy dla siebie, prezenty dla znajomych i pakiety'), tile('Zakupy', coins_(r.sales)),
          tile('Kupujący', coins_(r.buyers)), tile('Prezenty dla znajomych', coins_(r.gifts)),
          tile('Dodane przez admina', coins_(r.added), 'Np. coinsy kupione na stronie i dopisane w zakładce Gracze'), tile('Rozdane za darmo', coins_(r.free), 'Nagroda dzienna, świąteczna i kalendarz adwentowy'), tile('Z kodów', coins_(r.codes), 'MiB Coins odebrane z kodów'),
          tile('Coinsy u graczy teraz', coins_(r.held))),
        h('p', { class: 'mut' }, 'Wydane coinsy dziennie' + (period.value ? '' : ' (ostatnie 90 dni)') + ' — najedź na słupek, żeby zobaczyć dzień:'), bars(r.days || []),
        h('div', { class: 'ass-grid' },
          block('Najczęściej kupowane', (r.top || []).map(x => line(x.name || x.id, TYPES[x.type] || '', x.sales, x.coins)), 'Nic jeszcze nie kupiono.'),
          block('Pakiety i oferty', (r.offers || []).map(x => line(x.name, '', x.sales, x.coins)), 'Żadnego pakietu jeszcze nie kupiono.'),
          block('Kolekcje świąt', (r.themes || []).map(x => line(x.name, '', x.sales, x.coins)), 'Nic z kolekcji świątecznych.')));
    }
    period.onchange = load;
    load();
    return h('div', { class: 'sec', id: 'ass' }, h('div', { class: 'row', style: 'align-items:center;justify-content:space-between' }, h('h3', {}, 'Sklep'), period),
      h('p', { class: 'mut' }, 'Za ile MiB Coins gracze kupują i co się sprzedaje najlepiej.'), body);
  }

  // ===== Motywy świąteczne (od 0.25.0): daty, włączanie, nagroda, dodatek do nagrody dziennej, kolekcja i kalendarz =====
  const fmtD = d => (d ? fmtDate(d) : '—');
  async function viewThemes(box) {
    const all = await allWithTextures();
    const list = h('div', { id: 'at-list' }), adv = h('div', { id: 'aa-list', class: 'adv-grid' }), advStage = h('div', { class: 'adv-stage', id: 'aa-stage' });
    let open = null;
    // Podgląd (od 0.47.3): drugie okno launchera w tym święcie, z animacją startową; tylko do oglądania, bez zapisów i gry
    const peek = (id, label) => h('button', { class: 'b ghost', type: 'button', 'data-peek': id, title: 'Otwórz drugie okno launchera w tym motywie', on: { click: async () => {
      if (!(await mib.call('theme:preview', id))) toast('Nie udało się otworzyć podglądu.', 1);
    } } }, label);
    // W grze (od 0.47.3): Minecraft w tym święcie tylko to jedno uruchomienie (-Dmib.theme), wersja z listy na stronie głównej
    const inGame = (id, name) => h('button', { class: 'b ghost', type: 'button', 'data-game': id, title: 'Uruchom grę w tym motywie — tylko ten raz', on: { click: () => {
      if (window.mibPlayTheme && window.mibPlayTheme(id)) toast('Uruchamiam grę ' + (id === 'none' ? 'bez święta' : 'w motywie „' + name + '”') + ' — tylko ten raz.');
    } } }, 'W grze');
    function state(t) {
      if (!t.enabled) return ['wyłączony', 'off'];
      if (t.forced) return ['włączony teraz ręcznie', 'now'];
      if (t.active) return ['trwa do ' + fmtD(t.d_to), 'now'];
      return ['od ' + fmtD(t.d_from) + ' do ' + fmtD(t.d_to), ''];
    }
    function form(t) {
      const starts = h('input', { id: 'at-starts', value: t.starts, maxlength: 5, style: 'width:90px' }), ends = h('input', { id: 'at-ends', value: t.ends, maxlength: 5, style: 'width:90px' });
      const enabled = h('input', { type: 'checkbox', id: 'at-enabled', checked: t.enabled }), forced = h('input', { type: 'checkbox', id: 'at-forced', checked: t.forced });
      const coins = h('input', { id: 'at-coins', type: 'number', min: 0, max: 100000, value: t.gift_coins, style: 'width:120px' });
      const gift = h('select', { id: 'at-gift' }, h('option', { value: '' }, 'bez przedmiotu'), ...all.map(c => h('option', { value: c.id, selected: c.id === t.gift_cosmetic }, c.name + ' (' + (TYPES[c.type] || c.type) + ')')));
      const bonus = h('input', { id: 'at-bonus', type: 'number', min: 0, max: 1000, value: t.daily_bonus, style: 'width:120px' });
      const items = h('div', { class: 'ao-items', id: 'at-items' }, ...all.map(c => h('label', { class: 'ck' }, h('input', { type: 'checkbox', value: c.id, checked: t.items.includes(c.id) }), c.name + (c.price != null ? ' · ' + coins_(c.price) : ''))));
      const e = h('p', { class: 'err' }), save = h('button', { class: 'b', id: 'at-save', type: 'submit' }, 'Zapisz motyw');
      return h('form', { class: 'pform theme-form', id: 'at-form', on: { submit: async ev => {
        ev.preventDefault();
        save.disabled = true;
        const r = await call('admin_save_theme', { p_id: t.id, p_starts: starts.value.trim(), p_ends: ends.value.trim(), p_enabled: enabled.checked, p_forced: forced.checked,
          p_gift_coins: Number(coins.value) || 0, p_gift_cosmetic: gift.value || null, p_daily_bonus: Number(bonus.value) || 0, p_items: [...items.querySelectorAll('input:checked')].map(x => x.value) });
        save.disabled = false;
        if (failed(r)) { e.textContent = err(r); return; }
        toast('Motyw „' + t.name + '” zapisany. Launchery graczy zmienią wygląd przy następnym uruchomieniu albo w ciągu godziny.');
        open = null; load();
      } } },
        h('div', { class: 'sr' }, h('span', {}, 'Daty'), h('span', { class: 'fld' }, h('span', { class: 'row', style: 'align-items:center' }, 'od', starts, 'do', ends),
          h('small', { class: 'mut' }, 'MM-DD, np. 12-01. Wielkanoc: E-7 to 7 dni przed, E+2 to 2 dni po (liczona co roku). Koniec wcześniej niż początek = przez Nowy Rok.'))),
        h('label', { class: 'ck' }, enabled, 'Włączony (w swoich datach)'),
        h('label', { class: 'ck' }, forced, 'Włącz teraz, niezależnie od dat (np. żeby zobaczyć wygląd albo zacząć wcześniej; tylko jeden motyw naraz)'),
        h('div', { class: 'sr' }, h('span', {}, 'Nagroda świąteczna'), h('span', { class: 'fld' }, h('span', { class: 'row', style: 'align-items:center' }, coins, 'MiB Coins i', gift, pickPreview(gift, all)),
          h('small', { class: 'mut' }, 'Każdy gracz odbiera ją raz w roku na stronie głównej launchera. 0 i bez przedmiotu = bez nagrody.'))),
        h('div', { class: 'sr' }, h('span', {}, 'Dodatek do nagrody dziennej'), h('span', { class: 'fld' }, bonus, h('small', { class: 'mut' }, 'Coinsy dodawane do codziennych 10 w czasie święta (0 = bez dodatku).'))),
        h('div', { class: 'sr' }, h('span', {}, 'Kolekcja w sklepie'), h('span', { class: 'fld' }, items, h('small', { class: 'mut' }, 'Te przedmioty (z ceną) są w Sklepie tylko w czasie święta, na górze z odliczaniem. Kto je kupił, ma je dalej.'))),
        e, h('div', { class: 'row' }, save, h('button', { class: 'b ghost', type: 'button', on: { click: () => { open = null; load(); } } }, 'Anuluj')));
    }
    async function load() {
      const l = await call('admin_list_themes');
      if (failed(l)) return list.replaceChildren(h('p', { class: 'err' }, err(l)));
      list.replaceChildren(...l.map(t => {
        const [st, cls] = state(t);
        const row = h('div', { class: 'card arow theme-row' + (t.id === open ? ' on' : ''), 'data-id': t.id },
          h('div', {}, h('b', {}, t.name, h('em', { class: 'tag ' + (cls === 'now' ? 'st-done' : cls === 'off' ? 'st-rejected' : 'st-seen') }, st)),
            h('span', { class: 'mut' }, 'Nagroda: ' + (t.gift_coins ? t.gift_coins + ' MiB Coins' : '') + (t.gift_name ? (t.gift_coins ? ' i ' : '') + t.gift_name : '') + (!t.gift_coins && !t.gift_name ? 'brak' : '') +
              (t.claims ? ' (odebrało ' + t.claims + ')' : '') + ' · kolekcja: ' + t.items.length + (t.daily_bonus ? ' · dzienna +' + t.daily_bonus : ''))),
          h('div', { class: 'row' },
            h('button', { class: 'b ghost', type: 'button', on: { click: () => { open = open === t.id ? null : t.id; load(); } } }, open === t.id ? 'Zwiń' : 'Edytuj'), peek(t.id, 'Podgląd'), inGame(t.id, t.name)));
        return open === t.id ? h('div', {}, row, form(t)) : row;
      }));
    }
    // Kalendarz (od 0.47.0): każdy dzień jako karta z dużą liczbą coinsów, nad kalendarzem suma całego kalendarza
    const advSum = h('div', { class: 'adv-sum', id: 'aa-sum' });
    const coinSvg = () => (window.mibProfileUI && mibProfileUI.coinIcon ? mibProfileUI.coinIcon() : h('span'));
    async function loadAdvent() {
      const l = await call('admin_advent');
      if (failed(l)) return adv.replaceChildren(h('p', { class: 'err' }, err(l)));
      const sum = () => {
        const coins = l.reduce((s, d) => s + (Number(d.coins) || 0), 0), items = l.filter(d => d.cosmetic_id).length;
        advSum.replaceChildren(coinSvg(), h('span', {}, 'Razem w kalendarzu: ', h('b', {}, coins_(coins)), ' i ', h('b', {}, items + ' ' + (items === 1 ? 'przedmiot' : items % 10 >= 2 && items % 10 <= 4 && (items % 100 < 10 || items % 100 >= 20) ? 'przedmioty' : 'przedmiotów')),
          h('small', { class: 'mut' }, ' · jeden gracz może zebrać wszystko, otwierając 24 okienka')));
      };
      adv.replaceChildren(...l.map(d => {
        const coinsIn = h('input', { class: 'adv-coins', type: 'number', min: 0, max: 100000, value: d.coins, 'aria-label': 'MiB Coins, ' + d.day + ' grudnia' });
        const pick = h('select', { class: 'adv-cos', 'aria-label': 'Przedmiot, ' + d.day + ' grudnia' }, h('option', { value: '' }, 'bez przedmiotu'),
          ...all.map(c => h('option', { value: c.id, selected: c.id === d.cosmetic_id }, c.name)));
        const row = h('div', { class: 'adv-row' + (d.cosmetic_id ? ' has-item' : ''), 'data-day': d.day });
        const saveDay = async () => {
          const r = await call('admin_set_advent_day', { p_day: d.day, p_coins: Number(coinsIn.value) || 0, p_cosmetic: pick.value || null });
          if (failed(r)) { toast(err(r), 1); coinsIn.value = d.coins; pick.value = d.cosmetic_id || ''; pick.dispatchEvent(new Event('change')); return; }
          d.coins = Number(coinsIn.value) || 0; d.cosmetic_id = pick.value || null;
          row.classList.toggle('has-item', !!d.cosmetic_id);
          sum();
          toast(d.day + ' grudnia zapisany.');
        };
        coinsIn.onchange = saveDay; pick.onchange = saveDay;
        row.append(h('div', { class: 'adv-top' }, h('b', { class: 'adv-n' }, String(d.day)), h('span', { class: 'mut' }, 'grudnia'),
          d.opened ? h('em', { class: 'tag' }, 'otwarło ' + d.opened) : null),
          h('label', { class: 'adv-c' }, coinSvg(), coinsIn, h('span', {}, 'MiB Coins')),
          pick, pickPreview(pick, all, advStage));
        return row;
      }));
      sum();
    }
    box.append(h('p', { class: 'lead' }, 'Wygląd każdego święta jest wbudowany w launcher i w grę. Tu ustawiasz daty, włączasz i wyłączasz motywy, nagrodę świąteczną, dodatek do nagrody dziennej i kolekcję w sklepie. Zmiany działają bez aktualizacji launchera. „Podgląd” otwiera drugie okno launchera w danym motywie (tylko do oglądania), a „W grze” uruchamia Minecrafta w tym motywie tylko ten jeden raz.'),
      h('div', { class: 'row' }, peek('none', 'Podgląd bez święta'), inGame('none', '')),
      list, h('div', { class: 'sec', id: 'aa' }, h('h3', {}, 'Kalendarz adwentowy'),
        h('p', { class: 'mut' }, 'Gracze otwierają okienka od 1 do 24 grudnia na stronie głównej, zaległe do 26 grudnia, gdy motyw Bożego Narodzenia jest włączony. Nagrodę widać dopiero po otwarciu. Zmiana zapisuje się od razu. Kliknij przedmiot, żeby go zmienić i zobaczyć na postaci.'), advSum, advStage, adv));
    load(); loadAdvent();
  }
  const coins_ = n => Number(n || 0).toLocaleString('pl-PL');

  // Menu panelu (od 1.3.0): zakładki w grupach po lewej, z opisem, po co jest każda; „Start” pokazuje, co czeka
  const GROUPS = [
    ['', [['home', 'Start', viewHome, 'Co czeka na Ciebie i najczęstsze zadania.', 'M4 11h2v9h5v-6h2v6h5v-9h2v11H4zM11 2h2v2h2v2h2v2h2v2h-2V8h-2V6h-2V4h-2v2H9v2H7v2H5V8h2V6h2V4h2z']]],
    ['Od graczy', [
      ['ideas', 'Pomysły', viewIdeas, 'Pomysły i błędy zgłoszone przez graczy. Odpowiedz, zmień status albo nagródź.', 'M8 2h8v2H8zM6 4h2v8H6zm10 0h2v8h-2zm-8 8h2v4h4v-4h2v6H8zm0 8h8v2H8z'],
      ['reports', 'Zgłoszenia', viewReports, 'Gracze zgłoszeni za wiadomości, z kopią rozmowy.', 'M4 2h2v2h12v2h-2v4h2v2H6v10H4z'],
      ['appeals', 'Odwołania', viewAppeals, 'Prośby zbanowanych graczy o zdjęcie bana.', 'M4 4h16v12h-8v2h-2v2H8v-4H4zm2 2v8h12V6z'],
      ['names', 'Nazwy', viewNames, 'Imiona petów i nazwy zestawów wpisane przez graczy.', 'M4 4h10v2H6v6h2v2h2v2h2v2h-2v-2H8v-2H6v-2H4zm10 2h2v2h2v2h2v2h-2v2h-2v2h-2v2h-2v-2h2v-2h2v-2h2v-2h-2V8h-2zM8 8h2v2H8z'],
    ]],
    ['Gracze', [
      ['players', 'Gracze', viewPlayers, 'Znajdź gracza: przedmioty, MiB Coins, kary, wiadomość.', 'M9 4h6v2h2v4h-2v2H9v-2H7V6h2zm0 2v4h6V6zM5 14h14v2h2v4H3v-4h2zm0 2v2h14v-2z'],
      ['codes', 'Kody', viewCodes, 'Kody na przedmioty i MiB Coins.', 'M3 5h18v5h-2v4h2v5H3v-5h2v-4H3zm2 2v1h2v8H5v1h14v-1h-2V8h2V7zm5 2h2v2h-2zm0 4h2v2h-2z'],
    ]],
    ['Launcher', [
      ['ann', 'Aktualności', viewAnn, 'Wpisy, które gracze widzą na stronie głównej.', 'M3 4h18v16H3zm2 2v12h14V6zm2 2h6v4H7zm8 0h2v2h-2zm0 4h2v2h-2zM7 14h10v2H7z'],
      ['polls', 'Ankiety', viewPolls, 'Pytania do graczy i wyniki na żywo.', 'M4 20h16v2H4zM5 11h3v7H5zm5-7h3v14h-3zm5 4h3v10h-3z'],
      ['cos', 'Kosmetyki', viewCos, 'Przedmioty, ceny, oferty, rabaty i link do sklepu.', 'M7 3h3v2h4V3h3v2h4v6h-4v10H7V11H3V5h4zm2 4H5v2h4v10h6V9h4V7h-4z'],
      ['themes', 'Motywy', viewThemes, 'Daty świąt, nagrody świąteczne i kalendarz adwentowy.', 'M7 2h2v2h6V2h2v2h4v18H3V4h4zm-2 8v10h14V10zm0-4v2h14V6z'],
    ]],
    ['Dane', [
      ['stats', 'Statystyki', viewStats, 'Kto gra, co kupują gracze i czy wracają.', 'M3 3h2v16h16v2H3zm5 9h2v5H8zm4-5h2v10h-2zm4 3h2v7h-2z'],
      ['errors', 'Błędy', viewErrors, 'Błędy launcherów graczy, złe mody i najstarsza dozwolona wersja.', 'M11 3h2v2h2v4h2v4h2v4h2v4H3v-4h2v-4h2V9h2V5h2zm0 6v6h2V9zm0 8v2h2v-2z'],
    ]],
  ];
  const ALL_TABS = GROUPS.flatMap(g => g[1]);
  // role (od 1.2.0): pomocnik — zgłoszenia i gracze; moderator — do tego odwołania i nazwy; admin — wszystko
  const ROLE_TABS = { helper: ['home', 'reports', 'players'], moderator: ['home', 'reports', 'appeals', 'names', 'players'] };
  let TABS = ALL_TABS;
  const cnt = k => { const n = k === 'ideas' ? fresh : k === 'reports' ? freshReports : k === 'errors' ? freshErrors : 0; return n ? ' (' + n + ')' : ''; };
  const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = '<path fill="currentColor" d="' + d + '"/>'; return s; };
  const go = k => { tab = k; render(); };
  const can = k => TABS.some(t => t[0] === k);
  // Start: „Do zrobienia” (liczby jak na zakładkach, odwołania z bazy) i skróty do najczęstszych zadań
  const TODO = { reports: [() => freshReports, 'Nowe zgłoszenia', 'Nikt nie czeka na reakcję'], appeals: [() => openAppeals, 'Odwołania od bana', 'Brak odwołań'],
    ideas: [() => fresh, 'Nowe pomysły i błędy', 'Wszystkie przeczytane'], errors: [() => freshErrors, 'Błędy launchera', 'Nic do naprawy'] };
  let openAppeals = 0;
  function todoDraw(e) { const [n, l, none] = TODO[e.dataset.go]; e.classList.toggle('on', !!n()); e.replaceChildren(h('b', {}, String(n())), h('span', {}, l), h('small', {}, n() ? 'Otwórz ›' : none)); }
  async function viewHome(box) {
    const grid = h('div', { class: 'atodos' }, ...['reports', 'appeals', 'ideas', 'errors'].filter(can).map(k => { const e = h('button', { type: 'button', class: 'atodo', 'data-go': k, on: { click: () => go(k) } }); todoDraw(e); return e; }));
    const quickTo = [['players', 'Znajdź gracza', 'przedmioty, coinsy, kary'], ['codes', 'Utwórz kod', 'na przedmiot albo coinsy'], ['ann', 'Dodaj aktualność', 'na stronę główną'], ['cos', 'Zmień cenę lub ofertę', 'sklep i rabaty'], ['polls', 'Zadaj pytanie', 'ankieta dla graczy'], ['themes', 'Sprawdź święta', 'daty i nagrody']];
    box.append(h('div', { class: 'sec' }, h('h3', {}, 'Do zrobienia'), grid),
      h('div', { class: 'sec' }, h('h3', {}, 'Szybkie zadania'), h('div', { class: 'aquick' }, ...quickTo.filter(q => can(q[0])).map(([k, l, d]) => h('button', { type: 'button', class: 'aq', 'data-go': k, on: { click: () => go(k) } }, icon(TABS.find(t => t[0] === k)[4]), h('span', {}, h('b', {}, l), h('small', {}, d)))))));
    if (can('appeals')) call('admin_appeals', { p_open: true }).then(l => { if (Array.isArray(l)) { openAppeals = l.length; const e = grid.querySelector('[data-go="appeals"]'); if (e) todoDraw(e); } });
    if (can('stats')) call('admin_stats').then(r => {
      if (!r || failed(r) || !box.isConnected) return;
      const t = (n, l) => h('div', { class: 'stat' }, h('b', {}, String(n || 0)), h('span', {}, l));
      box.append(h('div', { class: 'sec' }, h('h3', {}, 'Teraz'), h('div', { class: 'stats' }, t(r.nowGame, 'w grze'), t(r.nowLauncher, 'w launcherze'), t(r.nowMod, 'w grze z modem MiB'))));
    });
  }
  function render() {
    TABS = ROLE_TABS[role()] ? ALL_TABS.filter(t => ROLE_TABS[role()].includes(t[0])) : ALL_TABS;
    if (!TABS.some(t => t[0] === tab)) tab = TABS[0][0];
    const box = $('admin-box'), body = h('div', { id: 'admin-tab' }), cur = TABS.find(t => t[0] === tab);
    const nav = h('nav', { class: 'anav', 'aria-label': 'Panel admina' }, h('b', { class: 'anav-t' }, role() === 'admin' ? 'Panel admina' : role() === 'moderator' ? 'Panel moderatora' : 'Panel pomocnika'),
      ...GROUPS.map(([g, l]) => { const mine = l.filter(t => TABS.includes(t)); return mine.length ? h('div', { class: 'anav-g' }, g ? h('small', {}, g) : null,
        ...mine.map(([k, name, , , ic]) => h('button', { class: tab === k ? 'on' : '', type: 'button', 'data-tab': k, 'aria-current': tab === k ? 'page' : 'false', on: { click: () => go(k) } }, icon(ic), h('span', {}, name), h('em', { hidden: !cnt(k) }, cnt(k))))) : null; }).filter(Boolean));
    box.replaceChildren(h('div', { class: 'apanel' }, nav, h('div', { class: 'amain' }, h('div', { class: 'ahead' }, h('h2', {}, cur[1]), h('p', { class: 'mut' }, cur[3])), body)));
    cur[2](body);
  }
  document.querySelector('.nav[data-p="admin"]').addEventListener('click', render);

  // Na stronie Aktualności admin ma skrót do dodawania i zmieniania wpisów
  const quick = h('div', { class: 'row', style: 'padding-bottom:10px', hidden: true },
    h('button', { class: 'b', id: 'ad-quick', type: 'button', on: { click: () => { tab = 'ann'; document.querySelector('.nav[data-p="admin"]').click(); } } }, 'Dodaj lub zmień aktualności'));
  $('ann-all').before(quick);
  document.querySelector('.nav[data-p="news"]').addEventListener('click', () => { quick.hidden = document.querySelector('.nav[data-p="admin"]').hidden; });
})();
