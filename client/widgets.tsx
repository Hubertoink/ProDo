import { createRoot, type Root } from 'react-dom/client';
import { bindDescription } from './description';
import { useRef, useState, useMemo, useEffect, useSyncExternalStore, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { type Action, type Generate, type Thread, chatsFor, clearChats } from './chatStore';
import { type ChatBoard, ChatHistory, SidebarIcon, PlusIcon, ResponseStatus } from './ChatHistory';

type Due = { id: string; title: string; due: string; color: string; done: boolean };
type MonthProps = {
  today: string;
  cards: Due[];
  initial: string;
  onSelect: (id: string) => void;
  onMonth: (day: string) => void;
};
function iso(d: Date) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
}
function Month({ cards, initial, today, onSelect, onMonth }: MonthProps) {
  const [cursor, setCursor] = useState(initial);
  const date = new Date(cursor + 'T12:00:00');
  const go = (d: string) => {
    setCursor(d);
    onMonth(d);
  };
  const start = new Date(date.getFullYear(), date.getMonth(), 1, 12);
  const offset = (start.getDay() + 6) % 7;
  const days = Math.ceil((offset + new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()) / 7) * 7;
  const move = (n: number) => go(iso(new Date(start.getFullYear(), start.getMonth() + n, 1)));
  return (
    <section className="calendar-sheet sheet">
      <div className="month-head">
        <h2>{date.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</h2>
        <button onClick={() => move(-1)} aria-label="Voriger Monat">
          ‹
        </button>
        <button onClick={() => go(today)}>Heute</button>
        <button onClick={() => move(1)} aria-label="Nächster Monat">
          ›
        </button>
      </div>
      <div className="month-grid">
        {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((day) => (
          <b key={day}>{day}</b>
        ))}
        {Array.from({ length: days }, (_, i) => {
          const d = new Date(start);
          d.setDate(i + 1 - offset);
          const key = iso(d);
          return (
            <div
              key={key}
              className={d.getMonth() !== date.getMonth() ? 'outside' : key === today ? 'now' : ''}
            >
              <span>{d.getDate()}</span>
              {cards
                .filter((c) => c.due === key)
                .map((c) => (
                  <button
                    key={c.id}
                    style={{ borderLeftColor: c.color }}
                    className={c.done ? 'finished' : ''}
                    onClick={() => onSelect(c.id)}
                  >
                    {c.title}
                  </button>
                ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}

type AssistantProps = {
  people: { id: string; name: string }[];
  initialPrompt: string;
  initialScope?: string;
  configured: boolean;
  model: string;
  restricted: boolean;
  boardId: string;
  boards: ChatBoard[];
  owner: string;
  tools: HTMLElement;
  sidebar: HTMLElement;
  switchBoard: (id: string) => void;
  generate: Generate;
  inspect: (actions: Action[], scope: string) => { line: string; detail: string; test?: () => string }[];
  accept: (actions: Action[], scope: string) => boolean;
  local: () => void;
  connect: (text: string) => void;
};

const compact = matchMedia('(max-width: 720px)');
function Assistant(props: AssistantProps) {
  const store = chatsFor(props.owner);
  useSyncExternalStore(store.subscribe, store.snapshot);
  const [thread, changeThread] = useState(() =>
    store.open(props.boardId, props.initialScope, props.initialPrompt),
  );
  const [expanded, expand] = useState(
    () => !compact.matches && localStorage.getItem('prodo.history') !== 'closed',
  );
  function toggle(open: boolean) {
    expand(open);
    if (!compact.matches) localStorage.setItem('prodo.history', open ? 'open' : 'closed');
  }
  useEffect(() => {
    const resize = () => {
      (props.sidebar.nextElementSibling as HTMLElement).inert = false;
      expand(!compact.matches && localStorage.getItem('prodo.history') !== 'closed');
    };
    compact.addEventListener('change', resize);
    return () => compact.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    const main = props.sidebar.nextElementSibling as HTMLElement;
    main.inert = compact.matches && expanded;
    if (main.inert) props.sidebar.querySelector('input')?.focus();
    return () => {
      main.inert = false;
    };
  }, [expanded, props.sidebar]);
  const select = (next: Thread) => {
    props.switchBoard(next.board);
    changeThread(store.select(next));
    if (compact.matches) toggle(false);
  };
  const threads = store
    .list()
    .filter(
      (t) => props.boards.some((b) => b.id === t.board) && !(props.restricted && t.scope === 'workspace'),
    );
  return (
    <>
      {createPortal(
        <>
          <button
            type="button"
            className="history-toggle"
            title={expanded ? 'Verlauf ausblenden' : 'Verlauf einblenden'}
            aria-label="Chatverlauf"
            aria-expanded={expanded}
            aria-controls="ai-history"
            onClick={() => toggle(!expanded)}
          >
            <SidebarIcon />
            <span>Verlauf</span>
          </button>
          <button
            className="chat-new"
            type="button"
            onClick={() => select(store.blank(thread.board, 'board'))}
          >
            <PlusIcon />
            Neuer Chat
          </button>
        </>,
        props.tools,
      )}
      {expanded &&
        createPortal(
          <>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Verlauf schließen"
              className="history-backdrop"
              onClick={() => toggle(false)}
            />
            <ChatHistory
              threads={threads}
              boards={props.boards}
              current={thread.id}
              pending={(t) => store.jobs.has(t.id)}
              select={select}
              rename={(t, title) => store.update(t, { title })}
              remove={(t) => {
                store.remove(t);
                if (t === thread) select(store.open(t.board));
              }}
            />
          </>,
          props.sidebar,
        )}
      <Conversation key={thread.id} {...props} store={store} thread={thread} select={select} />
    </>
  );
}

function Conversation(
  props: AssistantProps & { store: ReturnType<typeof chatsFor>; thread: Thread; select: (t: Thread) => void },
) {
  const { configured, model, restricted, store, thread } = props;
  const board = props.boards.find((b) => b.id === thread.board)!;
  const todo = board.todo;
  const { scope, effort, input: prompt, omit } = thread;
  const job = store.jobs.get(thread.id);
  const pending = !!job;
  const [error, setError] = useState('');
  const [test, setTest] = useState<{ index: number; message: string }>();
  const adjust = (index: number, step: number, value: string) => {
    store.update(thread, {
      draft: thread.draft.map((a, i) =>
        i !== index ? a : { ...a, steps: a.steps?.map((s, j) => (j === step ? { ...s, value } : s)) },
      ),
    });
    setTest(undefined);
  };
  const editor = useRef<HTMLTextAreaElement>(null);
  const dialogue = useRef<HTMLDivElement>(null);
  const examples = [
    [
      restricted ? 'Board aufbauen' : 'Projekt aufbauen',
      restricted ? 'Spalten und Aufgaben planen' : 'Von der Idee zum vollständigen Projekt',
      restricted
        ? 'Erstelle ein weiteres Board im Projekt für …'
        : 'Erstelle ein Projekt mit passenden Boards, Spalten, Aufgaben und Workflows für …',
    ],
    [
      'Workflow einrichten',
      'Regeln und Buttons erstellen',
      'Erstelle einen Workflow, der beim Wechsel in die Prüfung eine Frist von zwei Arbeitstagen ergänzt.',
    ],
    todo
      ? ['Doppeltes finden', 'Ähnliche Aufgaben vergleichen', 'Welche offenen Aufgaben überschneiden sich?']
      : [
          'Fristen prüfen',
          'Was wird als Nächstes knapp?',
          'Welche offenen Karten sind überfällig oder in den nächsten sieben Tagen fällig? Nenne die nächsten Schritte.',
        ],
    [
      'Notizen aufteilen',
      'Aus Stichpunkten Aufgaben machen',
      'Schlage für diese Notizen konkrete Aufgaben vor. Vermeide Dopplungen.\n\n',
    ],
    [
      'Projektcheck',
      'Risiken und Lücken erkennen',
      'Prüfe den gewählten Bereich auf fehlende Aufgaben, Engpässe und Abhängigkeiten.',
    ],
    [
      'Übergabe vorbereiten',
      'Stand und offene Punkte bündeln',
      'Fasse den Arbeitsstand für die nächste Teamübergabe zusammen.',
    ],
  ];
  const write = (input: string) => store.update(thread, { input });
  const setOmit = (omit: number[]) => store.update(thread, { omit });
  useLayoutEffect(() => {
    const el = dialogue.current;
    if (!el || !thread.messages.length) return;
    // Keep the start of the newest reply in view, even for long drafts.
    const prompts = el.querySelectorAll<HTMLElement>('.chat-user');
    const latest = prompts[prompts.length - 1];
    if (latest) el.scrollTop = latest.offsetTop - 8;
  }, [thread.messages.length, pending]);
  const plan = useMemo(() => {
    if (!thread.draft.length) return { rows: [], error: '', chosen: [] };
    const chosen = thread.draft.filter((_, i) => !omit.includes(i));
    let rows: ReturnType<AssistantProps['inspect']> = [];
    try {
      rows = props.inspect(thread.draft, scope);
      if (omit.length && chosen.length) props.inspect(chosen, scope);
      return { rows, chosen, error: '' };
    } catch (e) {
      return {
        rows,
        chosen: [],
        error: e instanceof Error ? e.message : 'Entwurf unvollständig. Bitte korrigieren lassen.',
      };
    }
  }, [scope, omit, thread.draft]);
  function send(retry = false) {
    if (!configured || pending || (!retry && !prompt.trim())) return;
    setError('');
    setTest(undefined);
    void store.send(thread, props.generate, retry);
    editor.current?.focus();
  }
  function chooseScope(next: string) {
    props.select(
      !thread.messages.length && !thread.input && !thread.title
        ? store.blank(thread.board, next)
        : store.open(thread.board, next),
    );
  }
  return (
    <div className="ai-box">
      <div className="ai-controls">
        <label htmlFor="chat-scope">Kontext</label>
        <select
          id="chat-scope"
          aria-label="Kontext"
          title="Welche Daten darf die KI sehen?"
          value={scope}
          disabled={pending}
          onChange={(e) => chooseScope(e.target.value)}
        >
          <option value="board">Board · {board.name}</option>
          <option value="project">Projekt · {board.project}</option>
          {!restricted && <option value="workspace">Alle Projekte</option>}
        </select>
        <span title={model}>{model === 'gpt-6.3-astra' ? 'GPT-6.3 Astra' : model}</span>
        {/^(gpt-6|gpt-5)/.test(model) && (
          <select
            aria-label="Reasoning"
            value={effort}
            disabled={pending}
            onChange={(e) => store.update(thread, { effort: e.target.value })}
          >
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        )}
      </div>
      <div ref={dialogue} className="dialogue" aria-busy={pending}>
        {!thread.messages.length && !pending && (
          <div>
            <h2>Womit fangen wir an?</h2>
            <p className="hint">
              Wähle ein Beispiel oder schreib einen Auftrag. Änderungen prüfst du vor dem Übernehmen.
            </p>
            <div className="suggestions">
              {examples.map(([title, hint, value]) => (
                <button
                  type="button"
                  key={title}
                  onClick={() => {
                    write(value);
                    editor.current?.focus();
                    const pos = value.endsWith('…') ? value.length - 1 : value.length;
                    editor.current?.setSelectionRange(pos, value.length);
                  }}
                >
                  <strong>{title}</strong>
                  <small>{hint}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        {thread.messages.map((m, i) => {
          const last = i === thread.messages.length - 1;
          return (
            <div key={i}>
              <p className={'chat-' + m.role}>{m.content}</p>
              {m.incomplete && !(last && pending) && (
                <div className="chat-failure">
                  <p role="alert">{(last && store.errors.get(thread.id)) || 'Anfrage unterbrochen.'}</p>
                  {configured && last && (
                    <button className="plain" type="button" onClick={() => send(true)}>
                      Erneut senden
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {job?.partial && <p className="chat-assistant">{job.partial}</p>}
        {!pending && thread.draft.length > 0 && (
          <div className="draft-box">
            <div className="line">
              <h3 className="row-title">Entwurf · {thread.draft.length} Schritte</h3>
              <button
                className="text"
                type="button"
                onClick={() => {
                  store.update(thread, { draft: [], omit: [] });
                  setTest(undefined);
                }}
              >
                Verwerfen
              </button>
            </div>
            {plan.rows.map(({ line, detail, test: run }, i) => (
              <div key={i}>
                <label className="tick">
                  <input
                    type="checkbox"
                    checked={!omit.includes(i)}
                    onChange={(e) => setOmit(e.target.checked ? omit.filter((x) => x !== i) : [...omit, i])}
                  />
                  <span>
                    {line}
                    {detail && <small>{detail}</small>}
                  </span>
                </label>
                {run && !omit.includes(i) && (
                  <details className="draft-rule">
                    <summary>Regel prüfen</summary>
                    {thread.draft[i].steps?.map((s, j) =>
                      s.kind === 'assign' ? (
                        <label key={j} className="field">
                          <span>Person</span>
                          <select value={s.value} onChange={(e) => adjust(i, j, e.target.value)}>
                            {props.people.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : s.kind === 'due' || s.kind === 'workdays' ? (
                        <label key={j} className="field">
                          <span>Frist in {s.kind === 'due' ? 'Tagen' : 'Arbeitstagen'}</span>
                          <input
                            type="number"
                            min="0"
                            max="999"
                            value={s.value}
                            onChange={(e) =>
                              adjust(
                                i,
                                j,
                                String(Math.max(0, Math.min(999, Math.floor(Number(e.target.value) || 0)))),
                              )
                            }
                          />
                        </label>
                      ) : null,
                    )}
                    <button
                      type="button"
                      className="plain"
                      onClick={() => setTest({ index: i, message: run() })}
                    >
                      Regel testen
                    </button>
                    {test?.index === i && <p role="status">{test.message}</p>}
                  </details>
                )}
              </div>
            ))}
            {plan.error && (
              <p role="alert" className="danger">
                {plan.error}
              </p>
            )}
            <button
              type="button"
              className="primary"
              disabled={!plan.chosen.length}
              onClick={() => {
                try {
                  if (props.accept(plan.chosen, scope)) {
                    thread.messages.push({
                      role: 'assistant',
                      content: 'Auswahl in ProDo übernommen. Aktuelle Daten beachten.',
                    });
                    store.update(thread, { draft: [], omit: [] });
                  }
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              Auswahl übernehmen
            </button>
          </div>
        )}
        {error && (
          <p className="danger" role="alert">
            {error}
          </p>
        )}
      </div>
      {store.warning && (
        <p className="hint danger" role="alert">
          {store.warning}
        </p>
      )}
      {job && <ResponseStatus key={job.started} started={job.started} partial={!!job.partial} />}
      <div className="composer">
        <textarea
          autoFocus={configured}
          ref={editor}
          aria-label="Auftrag"
          maxLength={6000}
          rows={3}
          value={prompt}
          placeholder={
            pending
              ? 'Nächste Nachricht vorbereiten …'
              : thread.draft.length
                ? 'Was möchtest du am Entwurf ändern?'
                : 'Was soll ich für dich tun?'
          }
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="line">
          {configured && (
            <button type="button" className="text" disabled={pending} onClick={() => props.connect(prompt)}>
              API-Zugang
            </button>
          )}
          <div className="spacer" />
          {pending ? (
            <button className="plain" type="button" onClick={() => store.stop(thread)}>
              Abbrechen
            </button>
          ) : (
            configured && (
              <button className="echo" type="button" disabled={!prompt.trim()} onClick={() => send()}>
                An OpenAI senden
              </button>
            )
          )}
        </div>
      </div>
      <div className="chat-settings">
        <button className="text" type="button" disabled={pending} onClick={props.local}>
          Lokale Prüfung
        </button>
        <span className="hint">Umschalt + Enter für Zeilenumbruch</span>
      </div>
      {configured && (
        <p className="hint ai-disclosure">
          OpenAI erhält beim Senden diesen Chatverlauf, den Entwurf und den gewählten Kontext mit Aufgaben,
          Notizen, Ergebnissen, Teamnamen und Regeln. Keine Dateien oder Kommentare.
        </p>
      )}
    </div>
  );
}
let calendarRoot: Root | undefined, assistantRoot: Root | undefined;
Object.assign(window, {
  bindDescription,
  clearChats,
  showCalendar: (el: HTMLElement, props: MonthProps) => {
    calendarRoot = createRoot(el);
    calendarRoot.render(<Month {...props} />);
  },
  unmountCalendar: () => {
    calendarRoot?.unmount();
    calendarRoot = undefined;
  },
  showAssistant: (el: HTMLElement, props: AssistantProps) => {
    assistantRoot = createRoot(el);
    assistantRoot.render(<Assistant {...props} />);
  },
  unmountAssistant: () => {
    assistantRoot?.unmount();
    assistantRoot = undefined;
  },
});
