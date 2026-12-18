export type Action = { kind: string; title?: string; steps?: { kind: string; value: string }[] };
type Message = { role: 'user' | 'assistant'; content: string; incomplete?: boolean };
export type Thread = {
  id: string;
  board: string;
  scope: string;
  effort: string;
  updated: number;
  title: string;
  input: string;
  messages: Message[];
  draft: Action[];
  omit: number[];
};
export type Generate = (
  request: { prompt: string; scope: string; effort: string; history: Message[]; draft: Action[] },
  signal: AbortSignal,
  progress: (value: string) => void,
) => Promise<{ summary: string; actions: Action[] }>;

export function titleFor(t: Thread) {
  const first = t.messages.find((m) => m.role === 'user')?.content;
  return (
    t.title ||
    (first || t.input)
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^Erstelle ein Projekt mit passenden Boards, Spalten, Aufgaben und Workflows für (.+)/i, '$1')
      .slice(0, 100) ||
    'Neuer Chat'
  );
}

const prefix = (owner: string) => 'prodo.chat.v1.' + encodeURIComponent(owner) + '.';
const hasContent = (t: Thread) => !!(t.title || t.messages.length || t.input.trim());

// The drawer may unmount while a response is still streaming. Only serializable
// conversation data lives on disk, separate from the synced workspace.
class ChatStore {
  readonly records = new Map<string, Thread>();
  readonly jobs = new Map<string, { controller: AbortController; started: number; partial: string }>();
  readonly errors = new Map<string, string>();
  private listeners = new Set<() => void>();
  private version = 0;
  private key: string;
  warning = '';
  constructor(readonly owner: string) {
    this.key = prefix(owner);
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(this.key + 'thread.')) continue;
      try {
        const t: Thread = JSON.parse(localStorage.getItem(key)!);
        if (
          key !== this.key + 'thread.' + t.id ||
          !['board', 'project', 'workspace'].includes(t.scope) ||
          typeof t.board !== 'string' ||
          typeof t.input !== 'string' ||
          typeof t.title !== 'string' ||
          !Array.isArray(t.messages) ||
          !Array.isArray(t.draft) ||
          !Array.isArray(t.omit) ||
          !t.messages.every((m) => typeof m.content === 'string' && ['user', 'assistant'].includes(m.role))
        )
          throw Error();
        this.records.set(t.id, t);
      } catch {
        this.warning = 'Ein gespeicherter Chat konnte nicht geladen werden.';
      }
    }
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  snapshot = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  private persist(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(this.key + key);
      else localStorage.setItem(this.key + key, value);
    } catch {
      this.warning = 'Chat konnte nicht gespeichert werden. Prüfe den freien Speicher auf diesem Gerät.';
    }
  }
  select(t: Thread) {
    this.persist('active.' + t.board, t.id);
    return t;
  }
  list() {
    return Array.from(this.records.values())
      .filter(hasContent)
      .sort((a, b) => b.updated - a.updated);
  }
  blank(board: string, scope: string) {
    const empty = Array.from(this.records.values()).find((t) => t.board === board && !hasContent(t));
    const t: Thread = {
      id: empty?.id || crypto.randomUUID(),
      board,
      scope,
      effort: 'medium',
      updated: Date.now(),
      messages: [],
      draft: [],
      omit: [],
      input: '',
      title: '',
    };
    this.records.set(t.id, t);
    return this.select(t);
  }
  open(board: string, scope?: string, prompt = '') {
    const id = localStorage.getItem(this.key + 'active.' + board);
    const active = this.records.get(id || '');
    let t = active && active.board === board && (!scope || scope === active.scope) ? active : undefined;
    if (!t && (scope || !id))
      t = this.list().find((row) => row.board === board && (!scope || row.scope === scope));
    if (!t || (prompt && t.input !== prompt && (t.input.trim() || t.messages.length))) {
      t = this.blank(board, scope || 'board');
    }
    if (prompt && t.input !== prompt) this.update(t, { input: prompt });
    return this.select(t);
  }
  update(t: Thread, patch: Partial<Thread>) {
    Object.assign(t, patch, { updated: Date.now() });
    this.persist('thread.' + t.id, hasContent(t) ? JSON.stringify(t) : null);
    this.emit();
  }
  remove(t: Thread) {
    this.stop(t);
    this.records.delete(t.id);
    this.errors.delete(t.id);
    this.persist('thread.' + t.id, null);
    if (localStorage.getItem(this.key + 'active.' + t.board) === t.id)
      this.persist('active.' + t.board, null);
    this.emit();
  }
  stop(t: Thread) {
    const job = this.jobs.get(t.id);
    if (!job) return;
    this.jobs.delete(t.id);
    job.controller.abort();
    this.errors.set(t.id, 'Abgebrochen. Der bisherige Entwurf bleibt erhalten.');
    this.emit();
  }
  async send(t: Thread, generate: Generate, retry = false) {
    const last = t.messages[t.messages.length - 1];
    const prompt = retry && last?.incomplete ? last.content : t.input.trim();
    if (!prompt || this.jobs.has(t.id)) return;
    const history = t.messages.filter((m) => !m.incomplete).slice(-12);
    const job = { controller: new AbortController(), started: Date.now(), partial: '' };
    this.jobs.set(t.id, job);
    this.errors.delete(t.id);
    if (!retry) {
      t.messages.push({ role: 'user', content: prompt, incomplete: true });
      this.update(t, { input: '' });
    } else this.emit();
    const current = () => this.jobs.get(t.id) === job;
    try {
      const result = await generate(
        { prompt, history, effort: t.effort, scope: t.scope, draft: t.draft },
        job.controller.signal,
        (partial) => {
          if (!current()) return;
          job.partial = partial;
          this.emit();
        },
      );
      if (!current()) return;
      if (typeof result.summary !== 'string' || !Array.isArray(result.actions) || result.actions.length > 150)
        throw Error('Ungültige Antwort.');
      delete t.messages[t.messages.length - 1].incomplete;
      t.messages.push({ role: 'assistant', content: result.summary });
      this.jobs.delete(t.id);
      this.update(t, result.actions.length ? { draft: result.actions, omit: [] } : {});
    } catch (e) {
      if (!current()) return;
      this.jobs.delete(t.id);
      this.errors.set(t.id, String(e instanceof Error ? e.message : e));
      this.emit();
    }
  }
}
let store: ChatStore | undefined;
export function clearChats(eraseOwner?: string) {
  if (store && (!eraseOwner || store.owner === eraseOwner)) {
    for (const t of store.records.values()) store.stop(t);
    store = undefined;
  }
  if (eraseOwner) {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(prefix(eraseOwner))) localStorage.removeItem(key);
  }
}
export function chatsFor(owner: string) {
  if (store?.owner !== owner) {
    clearChats();
    store = new ChatStore(owner);
  }
  return store;
}
