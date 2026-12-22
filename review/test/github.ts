// A pretend GitHub for tests: issues with ZIPs attached, answered without the internet.
import { DATA_FILE, MARK } from '../../src/lib/submission.ts';
import { zip } from '../../src/lib/zip.ts';

export function pretendGitHub(avatar: Uint8Array) {
  const issues: Record<string, unknown>[] = [];
  const comments: Record<number, unknown[]> = {};
  const files = new Map<string, Uint8Array>();
  const asked: string[] = [];
  let last = 100;
  const attach = (data: unknown, pictures: Record<string, Uint8Array> = {}) => {
    const url = `https://github.com/user-attachments/files/${++last}/store-x.zip`;
    files.set(url, zip([{ name: DATA_FILE, bytes: new TextEncoder().encode(typeof data === 'string' ? data : JSON.stringify(data)) }, ...Object.entries(pictures).map(([id, bytes]) => ({ name: `${id}.png`, bytes }))]));
    return `[store-x.zip](${url})`;
  };
  return {
    asked,
    attach,
    open(number: number, user: { id: number; login: string }, body: string | null, more: object = {}) {
      issues.push({ number, title: `Issue ${number}`, body: body && `${body}\n${MARK}`, html_url: `https://github.com/OpiKula2877/store/issues/${number}`, created_at: '2026-12-24T10:00:00Z', updated_at: '1', comments: 0, comments_url: `https://api.github.com/c/${number}`, user, ...more });
    },
    comment(number: number, user: { id: number; login: string }, body: string) {
      (comments[number] ??= []).push({ user, body });
      Object.assign(issues.find((i) => i.number === number)!, { comments: comments[number].length, updated_at: String(comments[number].length + 1) });
    },
    close: (number: number) => issues.splice(issues.findIndex((i) => i.number === number), 1),
    fetch: (async (input: string) => {
      const url = String(input);
      asked.push(url);
      if (files.has(url)) return new Response(files.get(url) as BodyInit);
      if (url.startsWith('https://avatars.')) return new Response(avatar as BodyInit);
      if (url.startsWith('https://api.github.com/repos/OpiKula2877/store/issues?')) return Response.json(issues);
      const of = /\/c\/(\d+)\?/.exec(url);
      return of ? Response.json(comments[Number(of[1])] ?? []) : new Response('', { status: 404 });
    }) as typeof fetch,
  };
}
