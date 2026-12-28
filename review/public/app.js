// Texts from submissions are only ever put on the page as text, never as HTML.
const $ = (id) => document.getElementById(id);
const main = $('main');
let state = { changed: [], unclosed: [] };
/** Undefined is the list of apps, "draft" a new app from a link, "reviews" the reviews, otherwise the id of a submission. */
let open;
let apps;
let claude = 'ready';
let draft;
let working = false;
let looked = 0;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== undefined && c !== ''));
  return node;
}
async function call(path, body) {
  const response = await fetch(path, body ? { method: 'POST', body: JSON.stringify(body) } : {});
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.problem ?? 'Něco se nepovedlo.');
  return answer;
}
const picture = (s, id) => `/api/picture?${new URLSearchParams({ id, slug: s.slug })}`;
const when = (time) => new Date(time).toLocaleString('cs', { dateStyle: 'long', timeStyle: 'short' });
const link = (url, text = url, className = '') => el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: text, className });

async function load() {
  $('refresh').disabled = true;
  const before = JSON.stringify(state);
  looked = Date.now();
  try {
    state = await call('/api/state');
    // Nothing new, so the place in the text stays where it was.
    if (open === 'draft' || open === 'reviews' || !open) {
      $('refresh').disabled = false;
      if (!main.childElementCount) detail();
      return list();
    }
    if (JSON.stringify(state) === before && main.childElementCount) {
      $('refresh').disabled = false;
      return;
    }
  } catch (error) {
    state = { ...state, submissions: state.submissions ?? [], problem: error.message };
  }
  $('refresh').disabled = false;
  if (open !== 'draft' && open !== 'reviews' && !state.submissions?.some((s) => s.id === open)) open = undefined;
  list();
  detail();
}

function list() {
  $('list').replaceChildren(
    ...(state.submissions ?? []).map((s) => {
      const button = el(
        'button',
        { type: 'button' },
        s.data ? el('img', { src: picture(s, s.data.icon), alt: '' }) : el('span', { className: 'odd', textContent: '!' }),
        el('span', {}, el('b', { textContent: s.data?.name ?? s.title }), el('small', { textContent: s.data ? `${s.update ? 'Aktualizace' : 'Nová'}, ${s.user.name}` : `Nejde schválit, ${s.login}` })),
      );
      if (s.id === open) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => {
        open = s.id;
        list();
        detail();
        main.focus();
      });
      return el('li', {}, button);
    }),
  );
  $('home').toggleAttribute('aria-current', !open);
  $('reviews').toggleAttribute('aria-current', open === 'reviews');
  $('reviews-new').hidden = !reviews?.incoming.length;
  $('reviews-new').textContent = reviews?.incoming.length ?? '';
  $('nobody').hidden = !!state.submissions?.length;
  $('nobody').textContent = state.problem ?? 'Nikdo nic neposlal.';
  const ready = state.changed.length > 0 || state.ahead > 0;
  $('changed').classList.toggle('nothing', !ready);
  $('publish').disabled = working || !ready;
  $('publish-note').textContent = ready ? 'Nejdřív se zkusí sestavit web. Když to nevyjde, nic se neodešle.' : 'Zatím není co odeslat. Nejdřív něco přidej nebo změň.';
  $('changed').querySelector('ul').replaceChildren(
    ...state.changed.map((slug) => {
      if (state.removed?.includes(slug)) {
        const back = el('button', { type: 'button', textContent: 'Vrátit', disabled: working, ariaLabel: `Vrátit ${slug}` });
        back.addEventListener('click', () => change('/api/restore', slug));
        return el('li', {}, `${slug} (odebráno) `, back);
      }
      const button = el('button', { type: 'button', textContent: slug, title: 'Otevřít složku' });
      button.addEventListener('click', () => call('/api/open', { slug }).catch(() => {}));
      return el('li', {}, button);
    }),
  );
  if (!working) $('publish').textContent = state.ahead > 0 && !state.changed.length ? 'Odeslat hotový commit' : 'Commit a push';
  $('unclosed').hidden = !state.unclosed.length;
  $('unclosed').querySelector('ul').replaceChildren(...state.unclosed.map((a) => el('li', {}, link(a.url, a.name))));
}

/* ---------- Apps in the store ---------- */

/** Only one job runs at a time, and nothing else can be pressed meanwhile. */
async function work(job) {
  if (working) return;
  working = true;
  document.body.classList.add('working');
  for (const b of document.querySelectorAll('button')) b.disabled = true;
  try {
    // An answer that is on its way would bring back what the job is about to change.
    await checking;
    await job();
  } finally {
    working = false;
    document.body.classList.remove('working');
    for (const b of document.querySelectorAll('button')) b.disabled = false;
    list();
    await load();
  }
}

let checking;
/** Asks GitHub about new versions of every app. */
function checkApps() {
  checking ??= call('/api/apps')
    .then((answer) => {
      apps = answer.apps.map((a) => ({ ...a, note: apps?.find((b) => b.slug === a.slug)?.note }));
      claude = answer.claude;
    })
    .catch((error) => {
      apps = [];
      lookProblem = error.message;
    })
    .finally(() => {
      checking = undefined;
      if (!open) home();
    });
  return checking;
}
let lookProblem;
let linkText = '';
let linkProblem;

/** The app whose removal waits for a yes. */
let asking;
let changeProblem;
/** Removes an app or brings it back, and shows the list as it is then. */
function change(path, slug) {
  return work(async () => {
    asking = undefined;
    changeProblem = undefined;
    try {
      await call(path, { slug });
      if (path === '/api/remove') apps = apps?.filter((a) => a.slug !== slug);
      else await checkApps();
    } catch (error) {
      changeProblem = error.message;
    }
    if (!open) home();
  });
}

function row(a) {
  const waits = a.state === 'new';
  const status = {
    new: () => `${a.version} → ${a.next?.[0]}`,
    current: () => `${a.version}, aktuální`,
    manual: () => `${a.version}, jen ručně (${a.why})`,
    failed: () => `Nejde zjistit: ${a.why}`,
    busy: () => 'Aktualizuju…',
  }[a.state]();
  const button = waits ? el('button', { type: 'button', textContent: 'Aktualizovat', disabled: working }) : undefined;
  button?.addEventListener('click', () => work(() => updateOne(a.slug)));
  const remove = el('button', { type: 'button', className: 'quiet', textContent: 'Odebrat', disabled: working, ariaLabel: `Odebrat ${a.name}` });
  remove.addEventListener('click', () => {
    asking = a.slug;
    home();
    main.querySelector('.asking .quiet')?.focus();
  });
  if (asking === a.slug) {
    const yes = el('button', { type: 'button', className: 'danger', textContent: 'Odebrat', disabled: working });
    yes.addEventListener('click', () => change('/api/remove', a.slug));
    const no = el('button', { type: 'button', className: 'quiet', textContent: 'Nechat', disabled: working });
    no.addEventListener('click', () => {
      asking = undefined;
      home();
    });
    const lost = state.changed.includes(a.slug) ? 'Má změny, které ještě nejsou odeslané, a ty se ztratí.' : 'Z webu zmizí, až dáš Commit a push. Do té doby ji můžeš vrátit.';
    return el(
      'li',
      { className: 'asking' },
      el('img', { src: `/api/picture?${new URLSearchParams({ id: `keep:${a.icon}`, slug: a.slug })}`, alt: '' }),
      el('div', {}, el('b', { textContent: `Odebrat ${a.name} z obchodu?` }), el('small', { textContent: lost })),
      el('div', { className: 'buttons' }, yes, no),
    );
  }
  return el(
    'li',
    { className: waits ? 'waits' : '' },
    el('img', { src: `/api/picture?${new URLSearchParams({ id: `keep:${a.icon}`, slug: a.slug })}`, alt: '' }),
    el('div', {}, el('b', { textContent: a.name }), el('small', { textContent: `${a.by}, ${status}` }), a.note ? el('p', { className: a.bad ? 'problem' : 'note', textContent: a.note }) : undefined),
    el('div', { className: 'buttons' }, button, remove),
  );
}

async function updateOne(slug) {
  const a = apps.find((x) => x.slug === slug);
  a.state = 'busy';
  a.note = undefined;
  home();
  try {
    const { versions, warning } = await call('/api/update', { slug: a.slug });
    a.state = 'current';
    a.version = versions[0] ?? a.version;
    a.bad = false;
    a.note = versions.length ? `Přidáno: ${versions.join(', ')}${warning ? `. ${warning}` : ''}` : 'Nic nového.';
  } catch (error) {
    a.state = 'new';
    a.bad = true;
    a.note = error.message;
  }
  if (!open) home();
}

function home() {
  const field = el('input', { type: 'text', id: 'link', placeholder: 'https://github.com/…', autocomplete: 'off', spellcheck: false, value: linkText });
  field.addEventListener('input', () => (linkText = field.value));
  const addButton = el('button', { type: 'submit', textContent: 'Přidat', disabled: working });
  const form = el('form', { className: 'link-form' }, field, addButton);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!linkText.trim()) return field.focus();
    work(async () => {
      linkProblem = undefined;
      addButton.textContent = 'Čtu repo…';
      try {
        draft = await call('/api/draft', { link: linkText });
        open = 'draft';
        linkText = '';
      } catch (error) {
        linkProblem = error.message;
      }
      list();
      detail();
    });
  });
  const waiting = apps?.filter((a) => a.state === 'new') ?? [];
  const all = el('button', { type: 'button', textContent: `Aktualizovat vše (${waiting.length})`, disabled: working });
  all.addEventListener('click', () =>
    work(async () => {
      for (const a of apps.filter((x) => x.state === 'new')) await updateOne(a.slug);
    }),
  );
  const again = el('button', { type: 'button', className: 'quiet', textContent: checking ? 'Hledám nové verze…' : 'Zkontrolovat verze', disabled: working || !!checking });
  again.addEventListener('click', () => {
    checkApps();
    home();
  });
  const signIn = el('button', { type: 'button', className: 'quiet', textContent: 'Přihlásit Claude' });
  signIn.addEventListener('click', () => call('/api/sign-in', {}).catch(() => {}));
  const top = main.scrollTop;
  main.replaceChildren(
    el('h2', { className: 'title', textContent: 'Přidat aplikaci' }),
    el('label', { htmlFor: 'link', className: 'soft', textContent: 'Vlož odkaz na repo na GitHubu, klidně i cizí.' }),
    form,
    linkProblem ? el('p', { className: 'problem', role: 'alert', textContent: linkProblem }) : '',
    claude === 'ready'
      ? ''
      : el('div', { className: 'notice' }, el('p', { textContent: claude === 'missing' ? 'Claude Code v počítači není, takže texty zůstanou v jazyce z GitHubu.' : 'Claude je odhlášený, takže by texty zůstaly v jazyce z GitHubu. Přihlas ho, a až se sem vrátíš, bude překládat.' }), claude === 'signedOut' ? signIn : undefined),
    el('div', { className: 'apps-head' }, el('h2', { className: 'title', textContent: 'Aplikace v obchodě' }), again, waiting.length ? all : ''),
    changeProblem ? el('p', { className: 'problem', role: 'alert', textContent: changeProblem }) : '',
    lookProblem && !apps?.length ? el('p', { className: 'problem', textContent: lookProblem }) : '',
    apps ? el('ul', { className: 'apps' }, ...apps.map(row)) : el('p', { className: 'soft', textContent: 'Hledám nové verze…' }),
  );
  main.scrollTop = top;
}

/* ---------- A new app from a link ---------- */

function draftForm() {
  const { data } = draft;
  const src = (id) => `/api/picture?${new URLSearchParams({ id })}`;
  const field = (label, control, hint) => el('label', { className: 'field' }, el('span', { textContent: label }), hint ? el('small', { textContent: hint }) : undefined, control);
  const input = (from, key, props = {}) => {
    const control = el(props.rows ? 'textarea' : 'input', { value: from[key] ?? '', spellcheck: false, ...props });
    control.addEventListener('input', () => (from[key] = control.value));
    return control;
  };
  const choice = (labels, value, change, blank) => {
    const control = el('select', {}, ...(blank ? [new Option(blank, '')] : []), ...Object.entries(labels).map(([k, l]) => new Option(l.cs, k)));
    control.value = value ?? '';
    control.addEventListener('change', () => change(control.value));
    return control;
  };
  const tags = (key, labels) => {
    const box = el('div', { className: 'tags' });
    const show = () => {
      const more = choice(Object.fromEntries(Object.entries(labels).filter(([k]) => !data[key].includes(k))), '', (k) => {
        data[key].push(k);
        show();
      }, 'Přidat…');
      more.setAttribute('aria-label', key === 'genres' ? 'Přidat žánr' : 'Přidat štítek');
      box.replaceChildren(
        ...data[key].map((k) => {
          const b = el('button', { type: 'button', className: 'quiet', textContent: `${labels[k].cs} ×`, title: 'Odebrat' });
          b.addEventListener('click', () => {
            data[key] = data[key].filter((x) => x !== k);
            show();
          });
          return b;
        }),
        more,
      );
    };
    show();
    return box;
  };
  const both = (label, key, props, from = data) => el('div', { className: 'two' }, field(`${label} česky`, input(from[key], 'cs', props)), field(`${label} anglicky`, input(from[key], 'en', props)));

  const color = input(data, 'color', { type: 'color' });
  const icons = el('div', { className: 'pick icons' });
  const showIcons = () =>
    icons.replaceChildren(
      ...draft.icons.map((i, n) => {
        const b = el('button', { type: 'button', ariaPressed: String(data.icon === i.id), ariaLabel: `Ikona ${n + 1}` }, el('img', { src: src(i.id), alt: '' }));
        b.addEventListener('click', () => {
          data.icon = i.id;
          data.color = color.value = i.color;
          showIcons();
        });
        return b;
      }),
    );
  showIcons();
  const shots = el('div', { className: 'pick' });
  const showShots = () =>
    shots.replaceChildren(
      ...draft.shots.map((id, n) => {
        const b = el('button', { type: 'button', ariaPressed: String(data.shots.includes(id)), ariaLabel: `Obrázek ${n + 1}` }, el('img', { src: src(id), alt: '' }));
        b.addEventListener('click', () => {
          data.shots = draft.shots.filter((s) => (s === id ? !data.shots.includes(id) : data.shots.includes(s)));
          showShots();
        });
        return b;
      }),
    );
  showShots();
  const files = el('ul', { className: 'files' });
  const showFiles = () =>
    files.replaceChildren(
      ...data.version.files.map((f) => {
        const system = choice(state.labels.platforms, f.platform, (v) => (f.platform = v || undefined), 'Vyber systém');
        system.setAttribute('aria-label', `Systém pro ${f.name}`);
        const remove = el('button', { type: 'button', className: 'quiet', textContent: 'Odebrat' });
        remove.addEventListener('click', () => {
          data.version.files = data.version.files.filter((x) => x !== f);
          showFiles();
        });
        return el('li', {}, link(f.url, `${f.name}${f.sizeMB ? ` (${f.sizeMB} MB)` : ''}`), system, remove);
      }),
    );
  showFiles();

  const problem = el('p', { className: 'problem', role: 'alert', hidden: true });
  const save = el('button', { type: 'button', textContent: 'Přidat do obchodu' });
  save.addEventListener('click', () =>
    work(async () => {
      problem.hidden = true;
      save.textContent = 'Vytvářím soubory…';
      try {
        await call('/api/add', { id: draft.id, data });
        draft = undefined;
        open = undefined;
        await checkApps();
      } catch (error) {
        problem.textContent = error.message;
        problem.hidden = false;
        save.textContent = 'Přidat do obchodu';
      }
    }),
  );
  const drop = el('button', { type: 'button', className: 'quiet', textContent: 'Zahodit' });
  drop.addEventListener('click', () => {
    draft = undefined;
    open = undefined;
    list();
    home();
  });

  main.replaceChildren(
    el('header', {}, el('div', {}, el('h2', { textContent: 'Nová aplikace' }), el('p', { className: 'soft' }, 'Od ', link(`https://github.com/${draft.owner}`, draft.owner), '. Zkontroluj to a uprav, co nesedí.'))),
    ...draft.warnings.map((w) => el('div', { className: 'notice' }, el('p', { textContent: w }))),
    el(
      'div',
      { className: 'draft' },
      field('Název', input(data, 'name', { maxLength: 40 })),
      both('Popisek', 'tagline', { maxLength: 90 }),
      both('Popis', 'about', { rows: 12 }),
      el('div', { className: 'two' }, field('Typ', choice(state.labels.type, data.type, (v) => (data.type = v))), field('Barva', color)),
      el('div', { className: 'field' }, el('span', { textContent: 'Žánry' }), tags('genres', state.labels.genres)),
      el('div', { className: 'field' }, el('span', { textContent: 'Štítky' }), tags('features', state.labels.features)),
      el('div', { className: 'field' }, el('span', { textContent: 'Ikona' }), icons),
      el('div', { className: 'field' }, el('span', { textContent: 'Obrázky' }), el('small', { textContent: draft.shots.length ? 'Kliknutím vybereš, které půjdou do obchodu. Nejvýš 12.' : 'V repu žádné nejsou, obchod místo nich udělá plakát.' }), shots),
      el('div', { className: 'two' }, field('Verze', input(data.version, 'version', { maxLength: 30 }))),
      el('div', { className: 'field' }, el('span', { textContent: 'Soubory ke stažení' }), files),
      both('Novinky', 'notes', { rows: 8 }, data.version),
    ),
    el('div', { className: 'decision' }, problem, el('div', { className: 'buttons' }, save, drop)),
  );
  main.scrollTop = 0;
}

/* ---------- Reviews and comments ---------- */

let reviews;
let reading = false;
let reviewProblem;
/** What is being changed: { key, value }. Kept here, so that drawing the page again doesn't lose it. */
let editing;
let deleting;

/** Reads the mailbox. */
async function loadReviews() {
  if (reading) return;
  reading = true;
  if (open === 'reviews') showReviews();
  try {
    reviews = await call('/api/reviews');
    reviewProblem = reviews.problem;
  } catch (error) {
    reviewProblem = error.message;
  }
  reading = false;
  if (working) return;
  list();
  if (open === 'reviews') showReviews();
}
function reviewWork(path, body) {
  return work(async () => {
    try {
      reviews = await call(path, body);
      reviewProblem = undefined;
      editing = undefined;
      deleting = undefined;
    } catch (error) {
      reviewProblem = error.message;
    }
    showReviews();
  });
}

function connectForm() {
  const field = el('input', { type: 'password', id: 'password', autocomplete: 'off', spellcheck: false, placeholder: '16 písmen od Googlu' });
  const form = el('form', { className: 'link-form' }, field, el('button', { type: 'submit', textContent: 'Připojit', disabled: working }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (field.value.trim()) reviewWork('/api/connect', { password: field.value });
  });
  return el(
    'div',
    { className: 'connect' },
    el('h2', { className: 'title', textContent: 'Připojit Gmail' }),
    el('p', { className: 'soft', textContent: `Recenze chodí na ${reviews.address}. Aby je aplikace uměla přečíst, potřebuje heslo aplikace. Udělá se jen jednou.` }),
    el(
      'ol',
      {},
      el('li', {}, 'Zapni u toho účtu ', link('https://myaccount.google.com/signinoptions/twosv', 'dvoufázové ověření'), ', jestli ho ještě nemáš.'),
      el('li', {}, 'Vytvoř si ', link('https://myaccount.google.com/apppasswords', 'heslo aplikace'), '. Pojmenuj ho třeba Kontrola obchodu.'),
      el('li', {}, el('label', { htmlFor: 'password', textContent: 'Vlož ho sem. Normální heslo ke Gmailu sem nepiš.' })),
    ),
    form,
    el('p', { className: 'soft', textContent: 'Uloží se zašifrované jen v tomhle počítači. Aplikace maily jen čte, nic v nich nemění ani nemaže.' }),
  );
}

const starText = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
function reviewCard(a, r, from) {
  const key = `${a.slug} ${r.id}`;
  const waits = from !== undefined;
  const head = el(
    'div',
    { className: 'review-head' },
    el('img', { src: `/api/picture?${new URLSearchParams({ id: `keep:${a.icon}`, slug: a.slug })}`, alt: '' }),
    el('div', {}, el('b', { textContent: r.name }), el('small', { textContent: [a.name, new Date(r.date).toLocaleDateString('cs', { dateStyle: 'long', timeZone: 'UTC' }), from].filter(Boolean).join(', ') })),
    r.stars ? el('span', { className: 'stars', textContent: starText(r.stars), title: `${r.stars} z 5` }) : el('span', { className: 'soft', textContent: 'komentář' }),
  );
  if (editing?.key === key) return el('li', {}, head, editReview(a, waits));

  const buttons = el('div', { className: 'buttons' });
  const button = (text, className, press) => {
    const b = el('button', { type: 'button', textContent: text, className, disabled: working });
    b.addEventListener('click', press);
    buttons.append(b);
    return b;
  };
  if (deleting === key) {
    buttons.append(el('span', { textContent: waits ? 'Smazat a už neukazovat?' : 'Smazat z webu? Vrátit to nepůjde.' }));
    button('Smazat', 'danger', () => reviewWork('/api/delete-review', { slug: a.slug, id: r.id }));
    button('Nechat', 'quiet', () => {
      deleting = undefined;
      showReviews();
    });
  } else {
    if (waits) button('Přidat na web', '', () => reviewWork('/api/save-review', { slug: a.slug, review: { ...r, reply: '' } }));
    button(r.reply ? 'Upravit' : 'Upravit a odpovědět', 'quiet', () => {
      if (editing && !confirm('Zahodit rozdělanou úpravu jiné recenze?')) return;
      deleting = undefined;
      editing = { key, value: { ...r, stars: r.stars ?? '', pros: r.pros.join('\n'), cons: r.cons.join('\n'), reply: r.reply?.text ?? '' } };
      showReviews();
      main.querySelector('.edit textarea')?.focus();
    });
    button('Smazat', 'quiet', () => {
      deleting = key;
      showReviews();
    });
  }
  const points = (sign, list) => (list.length ? el('ul', { className: sign === '+' ? 'pros' : 'cons' }, ...list.map((p) => el('li', { textContent: `${sign} ${p}` }))) : undefined);
  return el(
    'li',
    {},
    head,
    r.text ? el('p', { className: 'review-text', textContent: r.text }) : undefined,
    points('+', r.pros),
    points('−', r.cons),
    r.reply ? el('div', { className: 'reply' }, el('b', { textContent: 'OpiKula' }), el('p', { className: 'review-text', textContent: r.reply.text })) : undefined,
    buttons,
  );
}

function editReview(a, waits) {
  const { value } = editing;
  const max = reviews.limits;
  const field = (label, key, props = {}, hint = '') => {
    const control = el(props.rows ? 'textarea' : 'input', { value: value[key], ...props });
    control.addEventListener('input', () => (value[key] = control.value));
    return el('label', { className: 'field' }, el('span', { textContent: label }), hint ? el('small', { textContent: hint }) : undefined, control);
  };
  const stars = el('select', {}, new Option('Bez hvězdiček, je to komentář', ''), ...[5, 4, 3, 2, 1].map((n) => new Option(starText(n), n)));
  stars.value = String(value.stars);
  stars.addEventListener('change', () => (value.stars = stars.value));
  const save = el('button', { type: 'submit', textContent: waits ? 'Přidat na web' : 'Uložit', disabled: working });
  const drop = el('button', { type: 'button', className: 'quiet', textContent: 'Zrušit', disabled: working });
  drop.addEventListener('click', () => {
    editing = undefined;
    reviewProblem = undefined;
    showReviews();
  });
  const form = el(
    'form',
    { className: 'edit' },
    field('Tvoje odpověď', 'reply', { rows: 3, maxLength: max.reply }, 'Na webu bude pod recenzí jako OpiKula. Když nic nenapíšeš, žádná tam nebude.'),
    el('div', { className: 'two' }, field('Jméno', 'name', { maxLength: max.name }), el('label', { className: 'field' }, el('span', { textContent: 'Hvězdičky' }), stars)),
    field('Text', 'text', { rows: 4, maxLength: max.text }),
    el('div', { className: 'two' }, field('Plusy', 'pros', { rows: 3 }, 'Každý na svůj řádek.'), field('Mínusy', 'cons', { rows: 3 }, 'Každý na svůj řádek.')),
    reviewProblem ? el('p', { className: 'problem', role: 'alert', textContent: reviewProblem }) : undefined,
    el('div', { className: 'buttons' }, save, drop),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    reviewWork('/api/save-review', { slug: a.slug, review: { ...value, pros: value.pros.split('\n'), cons: value.cons.split('\n') } });
  });
  return form;
}

function showReviews() {
  if (!reviews) {
    main.replaceChildren(el('p', { className: reviewProblem ? 'problem' : 'soft', textContent: reviewProblem ?? 'Načítám recenze…' }));
    return;
  }
  const top = main.scrollTop;
  const again = el('button', { type: 'button', className: 'quiet', textContent: reading ? 'Čtu Gmail…' : 'Načíst z Gmailu', disabled: working || reading });
  again.addEventListener('click', loadReviews);
  const off = el('button', { type: 'button', className: 'link', textContent: `Odpojit ${reviews.address}`, disabled: working });
  off.addEventListener('click', () => confirm('Odpojit Gmail? Heslo se z počítače smaže a příště ho budeš muset vložit znovu.') && reviewWork('/api/disconnect', {}));
  const cards = (items) => el('ul', { className: 'reviews' }, ...items);
  main.replaceChildren(
    ...(reviews.connected
      ? [el('div', { className: 'apps-head first' }, el('h2', { className: 'title', textContent: 'Nové recenze a komentáře' }), again)]
      : [connectForm()]),
    ...(reviewProblem && !editing ? [el('p', { className: 'problem', role: 'alert', textContent: reviewProblem })] : []),
    ...(reviews.connected
      ? [
          reviews.incoming.length ? cards(reviews.incoming.map((i) => reviewCard(i, i.review, i.from))) : el('p', { className: 'soft', textContent: 'Nic nového nepřišlo.' }),
          ...(reviews.broken ? [el('p', { className: 'soft', textContent: `Mailů, které nejde přečíst, protože v nich někdo změnil text: ${reviews.broken}. Najdeš je v Gmailu pod „Store review“.` })] : []),
        ]
      : []),
    el('div', { className: 'apps-head' }, el('h2', { className: 'title', textContent: 'Na webu' })),
    reviews.published.length ? cards(reviews.published.flatMap((a) => a.reviews.map((r) => reviewCard(a, r)))) : el('p', { className: 'soft', textContent: 'Zatím žádné.' }),
    ...(reviews.connected ? [off] : []),
  );
  main.scrollTop = top;
}

/** An issue the form didn't make, or one that breaks the rules. Only the owner can say what to do with it. */
function broken(s) {
  main.replaceChildren(
    el(
      'div',
      { className: 'empty' },
      el('h2', { textContent: s.title }),
      el('p', { className: 'soft' }, 'Poslal ', link(`https://github.com/${s.login}`, s.login), ` ${when(s.created)}`),
      el('p', { className: 'problem', textContent: s.problem }),
      el('p', { className: 'soft', textContent: 'Napiš autorovi do issue, ať tam přidá opravený zip do komentáře, nebo ho zavři.' }),
      link(s.url, 'Otevřít na GitHubu', 'button'),
    ),
  );
}

function detail() {
  if (open === 'draft') return draftForm();
  if (open === 'reviews') return showReviews();
  const s = state.submissions?.find((x) => x.id === open);
  if (!s) return home();

  if (!s.data) return broken(s);

  const { data, now } = s;
  const names = (kind, keys) => (keys ?? []).map((k) => state.labels[kind][k]?.cs ?? k).join(', ');
  /** One line. For an update it says what was there before, when it's different. */
  const row = (label, value, before, show = (v) => v) => {
    const changed = s.update && before !== undefined && (before ?? '') !== (value ?? '');
    if (!value && !changed) return undefined;
    const dd = el('dd', {}, value ? show(value) : el('span', { className: 'soft', textContent: 'smazáno' }));
    if (changed) dd.append(el('details', {}, el('summary', { textContent: 'Předtím' }), before || 'nic'));
    return el('div', { className: changed ? 'changed-row' : '' }, el('dt', { textContent: label }), dd);
  };
  const was = (value) => (now ? (value ?? '') : undefined);
  // An app in the store has both languages. The writer copies a missing one from the other, so compare it the same way.
  const pair = (label, key) => {
    const to = { cs: data[key].cs || data[key].en, en: data[key].en || data[key].cs };
    return [row(`${label} česky`, s.update ? to.cs : data[key].cs, was(now?.[key]?.cs)), row(`${label} anglicky`, s.update ? to.en : data[key].en, was(now?.[key]?.en))];
  };
  const v = data.version;
  const samePictures = now && data.icon === `keep:${now.icon}` && data.shots.join() === now.shots.map((f) => `keep:${f}`).join();

  const approve = el('button', { type: 'button', textContent: s.update ? 'Schválit aktualizaci' : 'Schválit a přidat do obchodu' });
  const reject = link(s.url, 'Zamítnout na GitHubu', 'button quiet');
  const problem = el('p', { className: 'problem', role: 'alert', hidden: !state.problem, textContent: state.problem ?? '' });
  approve.addEventListener('click', async () => {
    approve.disabled = true;
    const label = approve.textContent;
    approve.textContent = 'Vytvářím soubory…';
    problem.hidden = true;
    try {
      await call('/api/approve', { id: s.id });
      await load();
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
      approve.textContent = label;
      approve.disabled = false;
    }
  });

  main.replaceChildren(
    el(
      'header',
      {},
      el('img', { src: picture(s, data.icon), alt: '' }),
      el(
        'div',
        {},
        el('h2', { textContent: data.name }),
        el('p', {}, s.update ? 'Aktualizace od ' : 'Nová aplikace od ', el('a', { href: `https://github.com/${s.user.login}`, target: '_blank', rel: 'noopener noreferrer', textContent: s.user.name })),
        el('p', { className: 'soft', textContent: when(s.created) }),
      ),
    ),
    data.shots.length ? el('div', { className: 'shots', tabIndex: 0 }, ...data.shots.map((id) => el('img', { src: picture(s, id), alt: '' }))) : '',
    el(
      'dl',
      {},
      ...[
        data.message ? row('Vzkaz pro tebe', data.message) : undefined,
        v ? row('Nová verze', `${v.version}${v.prerelease ? ' (beta)' : ''}`) : row('Verze', 'Beze změny, mění se jen údaje'),
        v &&
          row('Ke stažení', 'x', undefined, () =>
            el('span', {}, ...v.files.flatMap((f, i) => [i ? '\n' : '', `${state.labels.platforms[f.platform].cs}${f.sizeMB ? ` (${f.sizeMB} MB)` : ''}: `, link(f.url)])),
          ),
        v && row('Co je nového česky', v.notes.cs),
        v && row('Co je nového anglicky', v.notes.en),
        s.update ? row('Obrázky', samePictures ? 'Beze změny' : 'Změněné, vidíš je nahoře') : undefined,
        row('Název', data.name, was(now?.name)),
        ...pair('Popisek', 'tagline'),
        row('Typ', names('type', [data.type]), was(names('type', [now?.type]))),
        row('Žánry', names('genres', data.genres), was(names('genres', now?.genres))),
        row('Štítky', names('features', data.features), was(names('features', now?.features))),
        row('Barva', data.color, was(now?.color), (color) => {
          const swatch = el('span', { className: 'swatch' });
          swatch.style.background = color;
          return el('span', {}, swatch, color);
        }),
        row('Zdrojový kód', data.repo, was(now?.repo), link),
        ...pair('Popis', 'about'),
        row('Složka', `src/content/apps/${s.slug}`),
        row('Žádost', s.url, undefined, link),
      ].filter(Boolean),
    ),
    el('div', { className: 'decision' }, problem, el('div', { className: 'buttons' }, approve, reject), el('p', { className: 'soft', textContent: 'Když zamítáš, napiš do issue důvod a dej Close with comment.' })),
  );
  main.scrollTop = 0;
}

$('refresh').addEventListener('click', () => {
  load();
  if (!working) loadReviews();
});
/** False when there is something unfinished that the owner wants to keep. */
function leave() {
  if (open === 'draft' && !confirm('Zahodit rozdělanou aplikaci?')) return false;
  if (editing && open === 'reviews' && !confirm('Zahodit rozdělanou úpravu recenze?')) return false;
  draft = undefined;
  editing = undefined;
  return true;
}
$('home').addEventListener('click', () => {
  if (!leave()) return;
  open = undefined;
  list();
  home();
});
$('reviews').addEventListener('click', () => {
  if (open === 'reviews' || !leave()) return;
  open = 'reviews';
  list();
  showReviews();
  main.scrollTop = 0;
});
$('publish').addEventListener('click', () =>
  work(async () => {
    $('published').hidden = true;
    $('publish').textContent = 'Sestavuju a odesílám…';
    try {
      const { commit } = await call('/api/publish', {});
      $('published').className = 'done';
      $('published').replaceChildren(`Odesláno (${commit}). Na webu to bude asi za minutu. `, link('https://github.com/OpiKula2877/store/actions', 'Průběh na GitHubu'));
    } catch (error) {
      $('published').className = 'problem';
      $('published').textContent = error.message;
    }
    $('published').hidden = false;
  }),
);
// Coming back to the window brings the list up to date. GitHub allows 60 questions an hour, so at most once in two minutes.
addEventListener('focus', () => {
  if (Date.now() - looked > 120_000 && !working && !main.querySelector('button:disabled')) load();
  if (claude === 'signedOut' && !working && !open) checkApps();
});
load();
checkApps();
loadReviews();
