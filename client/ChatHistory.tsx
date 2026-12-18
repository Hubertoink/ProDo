import { useState, useEffect, useRef } from 'react';
import { titleFor, type Thread } from './chatStore';

export type ChatBoard = { id: string; name: string; project: string; todo: boolean };
export function SidebarIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M10 4v16" />
    </svg>
  );
}
export function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
function groupFor(t: Thread) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (t.updated >= today.getTime()) return 'Heute';
  today.setDate(today.getDate() - 1);
  if (t.updated >= today.getTime()) return 'Gestern';
  return 'Älter';
}

type HistoryProps = {
  current: string;
  threads: Thread[];
  boards: ChatBoard[];
  pending: (t: Thread) => boolean;
  select: (t: Thread) => void;
  rename: (t: Thread, title: string) => void;
  remove: (t: Thread) => void;
};
export function ChatHistory({ current, threads, boards, pending, select, rename, remove }: HistoryProps) {
  const [query, search] = useState('');
  const [action, setAction] = useState<{ id: string; mode: 'options' | 'rename' | 'delete' }>();
  const [title, setTitle] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  const context = (t: Thread) => {
    const b = boards.find((b) => b.id === t.board)!;
    return t.scope === 'workspace'
      ? 'Alle Projekte'
      : t.scope === 'project'
        ? 'Projekt · ' + b.project
        : b.name;
  };
  const filter = query.trim().toLocaleLowerCase('de');
  const results = threads.filter(
    (t) => !filter || (titleFor(t) + ' ' + context(t)).toLocaleLowerCase('de').includes(filter),
  );
  return (
    <aside
      aria-label="Chatverlauf"
      className="conversation-list"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && (action || query)) {
          e.preventDefault();
          if (action) setAction(undefined);
          else search('');
        }
      }}
    >
      <label className="history-search">
        <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.8" />
          <path d="m16 16 5 5" />
        </svg>
        <input
          type="search"
          aria-label="Chats durchsuchen"
          placeholder="Chats durchsuchen"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            setAction(undefined);
          }}
        />
      </label>
      <div className="history-scroll" ref={list}>
        {results.length === 0 && (
          <p className="hint">
            {filter
              ? 'Keine passenden Chats.'
              : 'Deine Gespräche erscheinen hier, sobald du etwas schreibst.'}
          </p>
        )}
        {results.map((t, i) => {
          const mode = action?.id === t.id ? action.mode : undefined;
          const name = titleFor(t);
          const save = () => {
            if (!title.trim()) return;
            rename(t, title.trim());
            setAction(undefined);
          };
          return (
            <div key={t.id}>
              {(!i || groupFor(t) !== groupFor(results[i - 1])) && <h3>{groupFor(t)}</h3>}
              <div className="conversation" data-selected={current === t.id}>
                <div className="history-line">
                  <button
                    type="button"
                    className="history-open"
                    title={name}
                    aria-current={current === t.id}
                    onClick={() => {
                      setAction(undefined);
                      select(t);
                    }}
                  >
                    <span>{name}</span>
                    <small>
                      {pending(t) && <i className="thinking" aria-label="In Arbeit" />}
                      {!t.messages.length ? 'Entwurf · ' : ''}
                      {context(t)}
                    </small>
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label={'Optionen für ' + name}
                    aria-expanded={!!mode}
                    onClick={() => setAction(mode ? undefined : { id: t.id, mode: 'options' })}
                  >
                    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeWidth="3.3" d="M5 12h.01M12 12h.01M19 12h.01" />
                    </svg>
                  </button>
                </div>
                {mode && (
                  <div className="history-actions">
                    {mode === 'options' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setAction({ id: t.id, mode: 'rename' });
                            setTitle(name);
                          }}
                        >
                          Umbenennen
                        </button>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => setAction({ id: t.id, mode: 'delete' })}
                        >
                          Löschen
                        </button>
                      </>
                    ) : (
                      <>
                        {mode === 'rename' ? (
                          <input
                            autoFocus
                            aria-label="Chatname"
                            value={title}
                            onFocus={(e) => e.target.select()}
                            maxLength={100}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                save();
                              }
                            }}
                            onChange={(e) => setTitle(e.target.value)}
                          />
                        ) : (
                          <p>
                            {pending(t)
                              ? 'Anfrage stoppen und Chat löschen?'
                              : t.draft.length
                                ? 'Chat mit Entwurf löschen?'
                                : 'Diesen Chat löschen?'}
                          </p>
                        )}
                        <button type="button" onClick={() => setAction(undefined)}>
                          Zurück
                        </button>
                        {mode === 'rename' ? (
                          <button type="button" disabled={!title.trim()} onClick={save}>
                            Speichern
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="danger"
                            onClick={() => {
                              setAction(undefined);
                              remove(t);
                            }}
                          >
                            Chat löschen
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <small className="history-device">
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="5" y="10" width="14" height="11" rx="2" />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>
        Nur auf diesem Gerät
      </small>
    </aside>
  );
}

export function ResponseStatus({ started, partial }: { started: number; partial: boolean }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const elapsed = Math.max(0, Math.floor((now - started) / 1000));
  return (
    <div className="response-status">
      <i className="thinking" aria-hidden="true" />
      <span role="status">{partial ? 'Antwort wird vervollständigt …' : 'Antwort wird erstellt …'}</span>
      <time aria-label="Verstrichene Zeit">
        {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
      </time>
    </div>
  );
}
