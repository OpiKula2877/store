// Texts from submissions are only ever put on the page as text, never as HTML.
const $ = (id) => document.getElementById(id);
const main = $('main');
let state = { changed: [], unclosed: [] };
let open;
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
    if (JSON.stringify(state) === before && main.childElementCount) {
      $('refresh').disabled = false;
      return;
    }
  } catch (error) {
    state = { ...state, submissions: state.submissions ?? [], problem: error.message };
  }
  $('refresh').disabled = false;
  if (!state.submissions?.some((s) => s.id === open)) open = state.submissions?.[0]?.id;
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
  $('changed').hidden = !state.changed.length;
  $('changed').querySelector('ul').replaceChildren(
    ...state.changed.map((slug) => {
      const button = el('button', { type: 'button', textContent: slug, title: 'Otevřít složku' });
      button.addEventListener('click', () => call('/api/open', { slug }).catch(() => {}));
      return el('li', {}, button);
    }),
  );
  $('copy').hidden = $('copy-note').hidden = !state.commit;
  $('copy').textContent = 'Zkopírovat popis commitu';
  $('unclosed').hidden = !state.unclosed.length;
  $('unclosed').querySelector('ul').replaceChildren(...state.unclosed.map((a) => el('li', {}, link(a.url, a.name))));
}

function empty(title, text, button) {
  main.replaceChildren(el('div', { className: 'empty' }, el('h2', { textContent: state.problem ? 'Nepovedlo se to načíst' : title }), state.problem ? el('p', { className: 'problem', role: 'alert', textContent: state.problem }) : undefined, el('p', { className: 'soft', textContent: text }), button));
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
  const s = state.submissions?.find((x) => x.id === open);
  if (!s) return empty('Nic nečeká', 'Až někdo pošle aplikaci nebo aktualizaci, objeví se tady a přijde ti e-mail.');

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
  const own = (keys) => (keys ?? []).filter((k) => !state.labels.collections[k]?.own);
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
        row('Kolekce', names('collections', data.collections), was(names('collections', own(now?.collections)))),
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

$('refresh').addEventListener('click', load);
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(state.commit);
  $('copy').textContent = 'Zkopírováno';
});
// Coming back to the window brings the list up to date. GitHub allows 60 questions an hour, so at most once in two minutes.
addEventListener('focus', () => {
  if (Date.now() - looked > 120_000 && !main.querySelector('button:disabled')) load();
});
load();
