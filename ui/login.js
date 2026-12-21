'use strict';

// The hosted app validates a live session before reading the account's browser copy.
async function startHosted() {
  const page = $('#entry');
  document.title = 'Anmelden · ProDo';
  page.hidden = false;
  page.innerHTML = `<div class="entry-card">
    <div class="entry-art">
      <canvas aria-hidden="true"></canvas>
      <div class="entry-brand"><img src="assets/prodo.svg" alt="" width="56" height="56">ProDo</div>
    </div>
    <div class="entry-panel"><p id="entry-heading" role="status">Sitzung wird geprüft …</p></div>
  </div>`;
  const stop = animateEcho($('canvas', page));
  const params = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1)).get('code');
  if (fragment) history.replaceState(null, '', location.pathname + location.search);
  const code = /^[a-f0-9]{64}$/.test(fragment || '') ? fragment : null;
  if (params.has('passwort')) return passwordPage($('.entry-panel', page), false, code);
  if (params.has('verwaltung')) return startOperator(page, stop);
  page.insertAdjacentHTML(
    'beforeend',
    `<a class="entry-admin" href="?verwaltung">${icon('Shield', 15)} Verwaltung</a>`,
  );
  const reveal = () => {
    stop();
    page.hidden = true;
    page.replaceChildren();
    shell.hidden = false;
  };
  if (params.has('einladung')) {
    formFor(true);
    if (code) $('input[name=code]', page).value = code;
    return;
  }
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem('prodo.session'));
  } catch {}
  if (saved?.token && saved.url === location.origin) {
    try {
      await enterAccount(saved.token, reveal);
      return;
    } catch (error) {
      if (error.status === 401) sessionStorage.removeItem('prodo.session');
      return formFor(
        false,
        error.status === 401
          ? 'Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.'
          : 'Sitzung konnte nicht geprüft werden. Prüfe deine Verbindung und lade die Seite neu.',
      );
    }
  }
  formFor(false);

  function formFor(register, message = '') {
    const area = $('.entry-panel', page);
    const heading = register ? 'Zugang einrichten' : 'Anmelden';
    document.title = heading + ' · ProDo';
    area.innerHTML = `<form class="entry-form">
      <h1 id="entry-heading">${heading}</h1>
      ${
        register
          ? field(
              'Einladung oder Einrichtungscode',
              input('code', '', 'type="password" maxlength="256" autocomplete="off" required'),
            ) + field('Anzeigename', input('label', '', 'required maxlength="80" autocomplete="name"'))
          : ''
      }
      ${field('Benutzername', `<div class="entry-input">${icon('UserRound', 18)}${input('login', '', 'required minlength="3" maxlength="64" autocomplete="username" autocapitalize="none" spellcheck="false"')}</div>`)}
      ${field(
        register ? 'Passwort · mindestens 12 Zeichen' : 'Passwort',
        `<div class="entry-input">${icon('LockKeyhole', 18)}
        ${input('password', '', `type="password" required minlength="${register ? 12 : 1}" maxlength="160" autocomplete="${register ? 'new-password' : 'current-password'}"`)}
        <button type="button" class="entry-eye" aria-label="Passwort anzeigen">${icon('Eye', 18)}</button></div>`,
      )}
      ${register ? '' : forgotButton()}
      <p class="entry-error" role="alert">${esc(message)}</p>
      <button type="submit" class="echo">${register ? 'Zugang erstellen' : 'Anmelden'}${icon('ArrowRight', 18)}</button>
      <button class="entry-switch" type="button">${register ? 'Zurück zur Anmeldung' : 'Einladung oder Einrichtungscode verwenden'}</button>
      ${
        register
          ? ''
          : `<div class="entry-divider">oder</div>
        <button class="entry-demo" type="button">${icon('Play', 16)} Demo starten</button>`
      }
    </form>`;
    const form = $('form', area);
    passwordToggle(form);
    if (!register) wireForgot(form);
    $('.entry-switch', form).onclick = () => {
      formFor(!register);
      $('input', area).focus({ preventScroll: true });
    };
    const demoButton = $('.entry-demo', form);
    if (demoButton)
      demoButton.onclick = () => {
        sessionStorage.removeItem('prodo.session');
        inDemo = true;
        vault = { schema: 2, local: demo(), team: null, active: 'local' };
        $('#demo-bar').hidden = false;
        $('#demo-bar button').onclick = leaveDemo;
        reveal();
        switchWorkspace(null);
        setStatus('Demo');
      };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (form.matches('[aria-busy=true]')) return;
      const fields = Object.fromEntries(new FormData(form));
      if (register) {
        fields.name = fields.label;
        delete fields.label;
      }
      const errorBox = $('.entry-error', form);
      errorBox.textContent = '';
      form.setAttribute('aria-busy', 'true');
      for (const element of form.elements) element.disabled = true;
      let issued;
      try {
        issued = await request(register ? 'register' : 'login', fields, location.origin, '');
        await enterAccount(issued.token, reveal);
      } catch (err) {
        if (issued && register) {
          formFor(false, 'Dein Zugang ist angelegt. Bitte melde dich an.');
          return;
        }
        errorBox.textContent =
          err.status === 401
            ? 'Benutzername oder Passwort stimmt nicht.'
            : register && err.status === 403
              ? 'Der Code ist ungültig oder bereits verwendet.'
              : err.status
                ? err.message
                : 'Anmeldung fehlgeschlagen. Prüfe deine Verbindung.';
        form.removeAttribute('aria-busy');
        for (const element of form.elements) element.disabled = false;
      }
    };
  }
}
function passwordToggle(form) {
  const password = form.elements.password;
  $('.entry-eye', form).onclick = ({ currentTarget }) => {
    const shown = password.type === 'text';
    password.type = shown ? 'password' : 'text';
    currentTarget.innerHTML = icon(shown ? 'Eye' : 'EyeOff', 18);
    currentTarget.setAttribute('aria-label', shown ? 'Passwort anzeigen' : 'Passwort ausblenden');
  };
}
async function enterAccount(token, reveal) {
  const url = location.origin;
  const snapshot = await request('sync', null, url, token);
  const workspace = unpack(snapshot.items, snapshot.people);
  const store = await openWorkspace(snapshot.me.id);
  revision = store.revision;
  vault = store.data ? JSON.parse(store.data) : { schema: 2, local: null };
  const old = vault.team;
  const base = pack(workspace, snapshot.items);
  const sameUser = old?.url === url && old.me.id === snapshot.me.id;
  const sameRole = sameUser && old.me.role === snapshot.me.role && old.me.scope === snapshot.me.scope;
  if (sameRole && compare(old.base, pack(old.workspace, old.base)).length) {
    // Let the normal sync resolver merge offline edits with the current server state.
    old.tick = -1;
  } else {
    if (sameUser && !sameRole) clearChats(JSON.stringify([url, snapshot.me.id]));
    vault.team = {
      url,
      workspace,
      base: structuredClone(base),
      me: snapshot.me,
      tick: snapshot.tick,
    };
  }
  sessionStorage.setItem('prodo.session', JSON.stringify({ token, url, id: snapshot.me.id }));
  session = token;
  history.replaceState(null, '', '/');
  reveal();
  switchWorkspace(vault.team);
}
async function lockWebSession(erase = false) {
  session = '';
  sessionStorage.removeItem('prodo.session');
  stopSocket();
  shell.hidden = true;
  dialog.close();
  closeMenu();
  clearChats();
  await queue;
  if (erase) {
    try {
      await persist(JSON.stringify(vault));
    } catch (error) {
      failed(error);
    }
  }
  location.reload();
}
function leaveDemo() {
  clearChats(chatOwner());
  location.reload();
}
function demoOptions() {
  const form = panel(
    'Demo',
    `<p>Die Demo verwendet Beispieldaten. Beim Verlassen werden deine Änderungen verworfen.</p>
    ${btn('team', 'Users', 'Team', 'option')}
    <button class="plain" type="button">Zur Anmeldung</button>`,
  );
  $('.plain', form).onclick = leaveDemo;
}
// Use the Warp Echo fragment on the sign-in page only. CSS draws the fallback.
function animateEcho(surface) {
  const events = new AbortController();
  const { signal } = events;
  let frame, observer;
  const gl = surface.getContext('webgl', {
    alpha: true,
    antialias: false,
    powerPreference: 'low-power',
  });
  if (!gl) return () => {};
  const program = gl.createProgram();
  function attach(type, code) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  function stop() {
    if (signal.aborted) return;
    events.abort();
    cancelAnimationFrame(frame);
    observer?.disconnect();
    surface.parentElement?.classList.remove('has-echo');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  surface.addEventListener('webglcontextlost', stop, { signal });
  fetch('assets/warp-echo.frag', { signal })
    .then((r) => r.text())
    .then((fragment) => {
      if (signal.aborted) return;
      attach(gl.VERTEX_SHADER, 'attribute vec2 pos; void main(){gl_Position=vec4(pos,0.0,1.0);}');
      attach(gl.FRAGMENT_SHADER, fragment);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return stop();
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'pos');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const loc = (name) => gl.getUniformLocation(program, name);
      for (const [name, value] of Object.entries({
        density: 5.2,
        bend: 0.31,
        warp: 0.25,
        opening: 0.41,
        glow: 0.8,
        grain: 0.64,
        shift: 0.57,
        paperGrain: 1,
      }))
        gl.uniform1f(loc(name), value);
      gl.uniform3f(loc('halo'), 0.26, 0.12, 0.54);
      gl.uniform3f(loc('rim'), 0.4, 0.19, 1);
      gl.uniform3f(loc('core'), 0.74, 0.92, 0.21);
      const phase = loc('phase');
      let last = -Infinity;
      function paint(now) {
        if (signal.aborted || document.hidden) return;
        if (now - last >= 40 || reduced.matches) {
          last = now;
          gl.uniform1f(phase, reduced.matches ? 0.24 : (now / 7800) % 1);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          surface.parentElement.classList.add('has-echo');
        }
        if (!reduced.matches) frame = requestAnimationFrame(paint);
      }
      function start() {
        cancelAnimationFrame(frame);
        last = -Infinity;
        const ratio = Math.min(1.5, devicePixelRatio);
        surface.width = Math.max(1, Math.round(surface.clientWidth * ratio));
        surface.height = Math.max(1, Math.round(surface.clientHeight * ratio));
        gl.viewport(0, 0, surface.width, surface.height);
        gl.uniform2f(loc('size'), surface.width, surface.height);
        gl.uniform4f(loc('windowUV'), 0, 0.076, 1, 1);
        gl.uniform1f(loc('aspect'), Math.min(1.12, surface.width / surface.height));
        paint(performance.now());
      }
      observer = new ResizeObserver(start);
      observer.observe(surface);
      document.addEventListener('visibilitychange', start, { signal });
      reduced.addEventListener('change', start, { signal });
      start();
    })
    .catch(stop);
  return stop;
}
