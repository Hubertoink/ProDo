import Quill, { Delta, type AttributeMap } from 'quill/core.js';
import Bold from 'quill/formats/bold.js';
import Italic from 'quill/formats/italic.js';
import Underline from 'quill/formats/underline.js';
import Strike from 'quill/formats/strike.js';
import Header from 'quill/formats/header.js';
import List from 'quill/formats/list.js';

Quill.register({
  'formats/bold': Bold,
  'formats/italic': Italic,
  'formats/underline': Underline,
  'formats/strike': Strike,
  'formats/header': Header,
  'formats/list': List,
});

type Span = [number, number, AttributeMap];
type Description = { description: string; descriptionStyle?: Span[] };
const marks = ['bold', 'italic', 'underline', 'strike'];

// Store only formatting ranges. The plain description remains readable by search,
// workflows, MCP and clients that do not know about the editor.
function cleanFormat(input?: AttributeMap): AttributeMap {
  const result: AttributeMap = {};
  for (const mark of marks) if (input?.[mark] === true) result[mark] = true;
  if (input?.header) result.header = 2;
  else if (input?.list === 'bullet' || input?.list === 'ordered') result.list = input.list;
  return result;
}
function contents(card: Description) {
  const text = (card.description || '') + '\n';
  const delta = new Delta();
  let start = 0;
  if (Array.isArray(card.descriptionStyle)) {
    for (const span of card.descriptionStyle) {
      if (!Array.isArray(span)) continue;
      const [from, to, format] = span;
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < start || to <= from || to > text.length)
        continue;
      delta.insert(text.slice(start, from)).insert(text.slice(from, to), cleanFormat(format));
      start = to;
    }
  }
  return delta.insert(text.slice(start));
}

export function bindDescription(form: HTMLElement, card: Description, readOnly = false) {
  const host = form.querySelector<HTMLElement>('.description-editor');
  if (!host) return;
  const editor = new Quill(host, {
    readOnly,
    placeholder: readOnly ? '' : host.dataset.placeholder,
    modules: { uploader: { mimetypes: [] }, history: { delay: 500 } },
  });
  editor.root.setAttribute('role', 'textbox');
  editor.root.setAttribute('aria-multiline', 'true');
  editor.root.setAttribute('aria-label', host.dataset.label || 'Beschreibung');
  editor.root.setAttribute('aria-readonly', String(readOnly));
  editor.setContents(contents(card), 'silent');
  editor.history.clear();
  if (readOnly) return;
  const plain = form.querySelector<HTMLTextAreaElement>('[name=description]')!;
  const style = form.querySelector<HTMLInputElement>('[name=descriptionStyle]')!;
  const warning = form.querySelector<HTMLElement>('.description-error')!;
  const buttons = Array.from(form.querySelectorAll<HTMLButtonElement>('[data-format]'));
  function sync() {
    // Quill represents the last paragraph with a mandatory final newline.
    plain.value = editor.getText().slice(0, -1);
    const spans: Span[] = [];
    let pos = 0;
    for (const op of editor.getContents().ops) {
      if (typeof op.insert !== 'string') continue;
      const end = pos + op.insert.length;
      const format = cleanFormat(op.attributes);
      if (Object.keys(format).length) spans.push([pos, end, format]);
      pos = end;
    }
    style.value = spans.length ? JSON.stringify(spans) : '';
    warning.hidden = plain.value.length <= 16000;
    editor.root.setAttribute('aria-invalid', String(!warning.hidden));
  }
  function refresh() {
    const range = editor.getSelection();
    if (!range) return;
    const active = editor.getFormat(range);
    for (const button of buttons) {
      const key = button.dataset.format!;
      const pressed = key === 'list' ? active.list === button.value : !!active[key];
      button.setAttribute('aria-pressed', String(pressed));
    }
  }
  for (const button of buttons) {
    button.onmousedown = (e) => e.preventDefault();
    button.onclick = () => {
      const key = button.dataset.format!;
      editor.focus({ preventScroll: true });
      const active = editor.getFormat();
      const value = key === 'header' ? 2 : key === 'list' ? button.value : true;
      const pressed = key === 'list' ? active.list === value : !!active[key];
      editor.history.cutoff();
      editor.format(key, pressed ? false : value, 'user');
      editor.history.cutoff();
      refresh();
    };
  }
  editor.on('text-change', sync);
  editor.on('editor-change', refresh);
  editor.root.addEventListener('focus', () => requestAnimationFrame(refresh));
  form.addEventListener(
    'submit',
    (e) => {
      editor.update();
      if (warning.hidden) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      editor.focus();
      warning.scrollIntoView({ block: 'nearest' });
    },
    true,
  );
  sync();
}
