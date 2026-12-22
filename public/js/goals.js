'use strict';
// Personal goals, the album and friends.
const Goals = (() => {
  const C = Catalog, { h, btn, panels, act, meter, tabs } = UI;
  const open = (...a) => UI.open(...a);
  let S;
  const prize = (r) => [r.money && `$${r.money}`, r.packs && `🎁 ×${r.packs}`].filter(Boolean).join(' + ');
  const stat = (id) => (id === 'unique' ? new Set(Object.keys(UI.allCards(S.me)).map(C.baseOf)).size : id === 'streak' ? S.me.goals.gift.best || S.me.goals.gift.streak : S.me.stats[id] || 0);
  const steps = (id) => S.me.goals.ach[id] || 0;
  const achReady = (id) => { const a = C.ACHIEVEMENTS[id], g = a.goals[steps(id)]; return g !== undefined && stat(id) >= g; };

  // How many rewards are waiting to be picked up.
  function ready() {
    if (!S || !S.me || !S.me.goals) return 0;
    const g = S.me.goals, d = g.daily;
    return (g.gift.ready ? 1 : 0) + d.quests.filter((q) => !q.got && q.n >= C.DAILY[q.type].goal).length + (!d.bonus && d.quests.every((q) => q.got) ? 1 : 0) + Object.keys(C.ACHIEVEMENTS).filter(achReady).length;
  }
  const cheer = (el) => { Sound.quest(); FX.coins(el); };
  const claim = (a, args) => async (e) => { const el = e.currentTarget; if (await act(a, args)) cheer(el); };

  function daily() {
    const g = S.me.goals, d = g.daily, streak = g.gift.alive ? g.gift.streak : 0, at = g.gift.ready ? streak % 7 : (streak + 6) % 7;
    return [
      h('div', { class: 'box' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Daily gift'), h('span', { class: 'dim' }, `🔥 ${streak} days in a row`)),
        h('div', { class: 'gifts' }, C.GIFTS.map((r, i) => h('div', { class: 'gift' + (i < at || (i === at && !g.gift.ready) ? ' had' : i === at ? ' now' : '') }, h('span', { class: 'dim' }, `Day ${i + 1}`), h('b', {}, r.packs ? '🎁' : '💵'), h('span', {}, prize(r).replace('🎁 ', ''))))),
        btn(g.gift.ready ? '🎁 Take today’s gift' : 'Come back tomorrow', claim('claimGift'), { class: 'good', style: 'width:100%', id: 'claim-gift', disabled: !g.gift.ready })),
      h('div', { class: 'row' }, h('h3', { class: 'grow' }, 'Today’s quests'), h('span', { class: 'dim' }, 'new in ', Market.timer(g.resetAt))),
      d.quests.map((q) => { const def = C.DAILY[q.type], full = q.n >= def.goal; return h('div', { class: 'box' + (q.got ? ' got' : ''), 'data-quest': q.type }, h('div', { class: 'row' }, h('span', { class: 'grow' }, def.text), q.got ? h('b', {}, '✅') : full ? btn(`Collect $${def.money}`, claim('claimQuest', { type: q.type }), { class: 'small good' }) : h('b', {}, `$${def.money}`)), meter(q.n, def.goal), h('span', { class: 'dim' }, `${q.n} / ${def.goal}`)); }),
      h('div', { class: 'box row' }, h('span', { class: 'grow' }, `All three: ${prize(C.DAILY_BONUS)}`), d.bonus ? h('b', {}, '✅') : btn('Collect', claim('claimBonus'), { class: 'small good', id: 'claim-bonus', disabled: !d.quests.every((q) => q.got) })),
    ];
  }
  function achievements() {
    const ids = Object.keys(C.ACHIEVEMENTS).sort((a, b) => achReady(b) - achReady(a));
    return ids.map((id) => {
      const a = C.ACHIEVEMENTS[id], n = steps(id), max = n >= a.goals.length, goal = a.goals[Math.min(n, a.goals.length - 1)], have = stat(id);
      return h('div', { class: 'box ach' + (max ? ' got' : ''), 'data-ach': id }, h('div', { class: 'row' }, h('span', { class: 'medal m' + n }, a.icon), h('div', { class: 'grow' }, h('b', {}, a.name, ' ', h('span', { class: 'stars' }, '★'.repeat(n) + '☆'.repeat(a.goals.length - n))), h('div', { class: 'dim' }, a.text.replace('{n}', goal.toLocaleString('en-US')))),
        max ? h('b', {}, '✅') : achReady(id) ? btn(`$${C.ACH_REWARD[n]}`, claim('claimAch', { id }), { class: 'good' }) : h('span', { class: 'dim' }, `$${C.ACH_REWARD[n]}`)),
      !max && [meter(have, goal), h('span', { class: 'dim' }, `${Math.min(have, goal).toLocaleString('en-US')} / ${goal.toLocaleString('en-US')}`)]);
    });
  }
  function team() {
    return [h('p', { class: 'dim' }, 'Everybody who owns this shop works on these together. The money goes into the till.'),
      S.shop.challenges.map((c) => h('div', { class: 'box' }, h('div', { class: 'row' }, h('span', { class: 'grow' }, c.text), h('b', {}, `$${c.money}`)), meter(c.progress, c.goal), h('span', { class: 'dim' }, `${c.progress} / ${c.goal}`)))];
  }
  panels.goals = {
    deps: ['me', 'challenges'], title: () => 'Goals & rewards',
    body: (a) => {
      a.tab = a.tab || 'daily';
      const g = S.me.goals, d = g.daily, daily_ = (g.gift.ready ? 1 : 0) + d.quests.filter((q) => !q.got && q.n >= C.DAILY[q.type].goal).length + (!d.bonus && d.quests.every((q) => q.got) ? 1 : 0);
      return [tabs([['daily', '📜 Today', daily_], ['ach', '🏅 Achievements', Object.keys(C.ACHIEVEMENTS).filter(achReady).length], ['team', '🤝 Team']], a.tab, (tab) => open('goals', { tab })), a.tab === 'ach' ? achievements() : a.tab === 'team' ? team() : daily()];
    },
  };

  /* ---------- album: a ring binder with nine pockets a page ---------- */
  const page = { set: 'ember', n: 0 };
  function album() {
    const set = C.SETS[page.set], have = UI.owned(UI.allCards(S.me), page.set), step = S.me.goals.sets[page.set] || 0, next = C.SET_REWARDS[step], pages = Math.ceil(set.cards.length / 9);
    const turn = (d) => () => { page.n = (page.n + d + pages) % pages; Sound.swish(); UI.renderSheet(true); };
    const pocket = (c) => {
      const base = `${page.set}-${c.n}`, slab = S.me.slabs.filter((x) => C.baseOf(x.card) === base).sort((x, y) => y.grade - x.grade)[0], key = [base + '*', base].find((k) => S.me.cards[k]);
      if (slab) return h('div', { class: 'pocket' }, CardArt.slab(slab, { onClick: () => open('slab', { id: slab.id, back: ['binder', { tab: 'album' }] }) }));
      if (key) return h('div', { class: 'pocket' }, CardArt.el(key, { count: S.me.cards[key], onClick: () => open('card', { key, back: ['binder', { tab: 'album' }] }) }));
      return h('div', { class: 'pocket' }, h('button', { type: 'button', class: 'empty r-' + c.rarity, on: { click: () => open('info', { key: base, back: ['binder', { tab: 'album' }] }) } }, h('b', {}, `#${c.n}`), h('span', {}, S.me.seen[base] ? c.name : '???'), h('small', {}, C.RARITY[c.rarity].name)));
    };
    return [
      h('div', { class: 'row wrap' }, Object.entries(C.SETS).map(([id, s]) => btn(`${s.name} ${UI.owned(UI.allCards(S.me), id)}/${s.cards.length}`, () => { page.set = id; page.n = 0; UI.renderSheet(true); }, { class: 'small' + (page.set === id ? ' on' : '') }))),
      h('div', { class: 'box', style: 'margin-top:8px' }, meter(have, set.cards.length, C.PRODUCTS['pack_' + page.set].color),
        next ? h('div', { class: 'row', style: 'margin-top:6px' }, h('span', { class: 'grow dim' }, `${Math.min(have, next.need)} of ${next.need} cards for the next reward`), btn(`$${Math.round(next.money * set.mult)}`, claim('claimSet', { set: page.set }), { class: 'small good', id: 'claim-set', disabled: have < next.need })) : h('b', {}, '🏆 Set complete!')),
      h('div', { class: 'album' }, h('div', { class: 'rings' }, h('i'), h('i'), h('i')), h('div', { class: 'pockets' }, set.cards.slice(page.n * 9, page.n * 9 + 9).map(pocket))),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:8px' }, btn('‹', turn(-1), { 'aria-label': 'Previous page' }), h('b', {}, `Page ${page.n + 1} / ${pages}`), btn('›', turn(1), { 'aria-label': 'Next page' })),
    ];
  }

  /* ---------- friends ---------- */
  // People standing in this shop who are not co-owners: trade with them or become friends.
  function guests() {
    const owners = new Set((S.shop.members || []).map((m) => m.id)), list = [...S.others.entries()].filter(([id]) => (S.role === 'visitor' ? true : !owners.has(id)));
    if (!list.length) return null;
    return h('div', { class: 'box' }, h('b', {}, 'In the shop right now'), list.map(([id, p]) => h('div', { class: 'row', style: 'margin-top:6px' }, h('span', { class: 'dot on' }), h('span', { class: 'grow' }, p.name),
      (S.role === 'owner' || p.role === 'owner') && btn('🔁 Trade', async () => { if (await act('invite', { type: 'trade', to: id })) UI.close(); }, { class: 'small good', 'data-trade': id }), btn('＋ Friend', () => Net.send({ t: 'friendAdd', id }), { class: 'small', 'data-befriend': id }))));
  }
  const face = (look) => h('span', { class: 'face', style: `background:${/^#[0-9a-f]{6}$/i.test((look || {}).skin) ? look.skin : '#e8b48c'};border-color:${/^#[0-9a-f]{6}$/i.test((look || {}).shirt) ? look.shirt : '#5b7cfa'}` });
  panels.friends = {
    deps: ['friends', 'directory', 'peers', 'me'], title: () => 'Friends & other shops',
    body: () => {
      const f = S.friends;
      if (!f || !S.friendsAt || Date.now() - S.friendsAt > 20000) { S.friendsAt = Date.now(); Net.send({ t: 'friends' }); Net.send({ t: 'directory' }); }
      if (!f) return h('p', { class: 'dim' }, 'Loading…');
      const code = h('input', { placeholder: 'Friend code (F…)', maxlength: 8, autocapitalize: 'characters', autocomplete: 'off', 'aria-label': 'Friend code', id: 'friend-code' });
      const seat = S.role === 'owner' && S.shop.members.length < S.shop.seats;
      return [
        guests(),
        h('div', { class: 'box', style: 'text-align:center' }, h('p', { class: 'dim' }, 'Your friend code'), h('div', { class: 'code', id: 'my-friend-code', style: 'font-size:28px' }, f.code), btn('Copy', () => UI.copy(f.code), { class: 'small' }), h('div', { class: 'row', style: 'margin-top:8px' }, code, btn('Add', () => { code.blur(); Net.send({ t: 'friendAdd', code: code.value }); }, { class: 'primary', id: 'friend-add' }))),
        f.requests.map((p) => h('div', { class: 'box row', style: 'border:2px solid var(--amber)' }, face(p.look), h('span', { class: 'grow' }, h('b', {}, p.name), ' wants to be your friend'), btn('✓', () => Net.send({ t: 'friendAnswer', id: p.id, accept: true }), { class: 'small good', 'data-accept': p.id, 'aria-label': 'Accept' }), btn('✕', () => Net.send({ t: 'friendAnswer', id: p.id, accept: false }), { class: 'small bad', 'aria-label': 'Decline' }))),
        h('h3', {}, `Friends (${f.friends.length})`),
        f.friends.map((p) => h('div', { class: 'box', 'data-friend': p.id }, h('div', { class: 'row' }, face(p.look), h('div', { class: 'grow' }, h('b', {}, p.name), h('div', { class: 'dim' }, h('span', { class: 'dot' + (p.online ? ' on' : ''), style: 'display:inline-block;margin-right:5px' }), p.online ? (p.at ? `in ${p.at}` : 'online') : 'offline', p.shop ? ` · ${p.shop.name}, ⭐ ${p.shop.level}` : ''))),
          h('div', { class: 'row wrap', style: 'margin-top:6px' }, p.shop && !p.mine && btn('🚶 Visit', () => Net.send({ t: 'friendVisit', id: p.id }), { class: 'small good grow', 'data-visit': p.id }), p.online && btn(seat ? '📨 Invite as co-owner' : '📨 Call over', () => Net.send({ t: 'friendCall', id: p.id, own: seat }), { class: 'small grow', 'data-call': p.id }), btn('Remove', () => { if (confirm(I18N.t(`Remove ${p.name}?`))) Net.send({ t: 'friendRemove', id: p.id }); }, { class: 'small ghost' })))),
        !f.friends.length && h('p', { class: 'dim' }, 'Send your friend code to a friend, or tap ＋ Friend when you meet somebody in a shop.'),
        h('h3', {}, 'Shops open to everyone'),
        (S.directory || []).map((x) => h('div', { class: 'box row' }, h('div', { class: 'grow' }, h('b', {}, x.name), h('div', { class: 'dim' }, `⭐ ${x.level} · ${x.by}${x.here ? ` · ${x.here} inside` : ''}`)), btn('Visit', () => UI.app.visit(x.code), { class: 'small good' }))),
        !(S.directory || []).length && h('p', { class: 'dim' }, 'No shop is open to everyone right now. You can open yours under ☰.'),
      ];
    },
  };

  return { init: (app) => { S = app.S; }, ready, album, guests };
})();
