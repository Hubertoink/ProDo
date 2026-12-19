'use strict';

function profilePanel(p) {
  const account = team;
  const mine = p === data.people[0];
  const initial = p?.photo || '';
  const form = panel(
    mine ? 'Mein Profil' : p ? 'Profil bearbeiten' : 'Person hinzufügen',
    `<div class="photo-editor">
      <div class="photo-preview"></div>
      <canvas hidden width="192" height="192" tabindex="0" aria-label="Bildausschnitt mit der Maus oder den Pfeiltasten verschieben"></canvas>
      <div class="photo-actions">
        <input hidden type="file" accept="image/jpeg,image/png,image/webp" aria-label="Profilbild auswählen">
        <button type="button" class="plain">${icon('ImagePlus')}<span></span></button>
        <button type="button" class="text danger">${icon('Trash2', 15)}Bild entfernen</button>
      </div>
      <div hidden class="photo-crop">
        <label>Zoom<input type="range" min="1" max="4" step="0.05" value="1"></label>
        <p class="hint">Ziehe das Bild oder nutze die Pfeiltasten.</p>
      </div>
    </div>` +
      (account
        ? `<div class="inset"><h3>${esc(p.name)}</h3><p>Dein Bild ist im Team „${esc(account.me.teamName || 'Team')}“ sichtbar.</p></div>`
        : field('Name', nameInput(p?.name))),
    p ? 'Speichern' : 'Hinzufügen',
    (fd) => {
      if (submit.disabled) return;
      submitting(form, async () => {
        const name = fd.get('label')?.trim();
        if (bitmap) {
          photo = canvas.toDataURL('image/webp', 0.85);
          if (!photo.startsWith('data:image/webp;') || photo.length > 65000)
            throw Error('Das Profilbild konnte nicht verkleinert werden.');
        }
        if (!account)
          return commit(
            'Profil gespeichert',
            () => {
              if (p) Object.assign(p, { name, photo });
              else data.people.push({ name, photo, id: uid() });
            },
            false,
            false,
          );
        if (!session) throw Error('Melde dich erneut an, um dein Profilbild zu ändern.');
        editor.inert = true;
        submit.textContent = 'Speichere …';
        try {
          const result = await request('avatar', { photo });
          if (!result.ok) throw Error('Das Profilbild wurde nicht gespeichert.');
        } catch (err) {
          if ([404, 405].includes(err.status))
            throw Error('Bitte aktualisiere den Teamserver, um Profilbilder zu speichern.');
          if (err.status === 401) throw Error('Melde dich erneut an, um dein Profilbild zu ändern.');
          throw err;
        } finally {
          editor.inert = false;
          submit.textContent = 'Speichern';
        }
        if (team !== account || !form.isConnected) return;
        p.photo = photo;
        undo = null;
        dialog.close();
        save(false);
        render();
        notify('Profilbild gespeichert');
      });
    },
  );
  const editor = $('.photo-editor', form);
  const preview = $('.photo-preview', editor);
  const canvas = $('canvas', editor);
  const ctx = canvas.getContext('2d');
  const picker = $('input[type=file]', editor);
  const choose = $('.plain', editor);
  const remove = $('.danger', editor);
  const zoom = $('input[type=range]', editor);
  const submit = $('[type=submit]', form);
  const label = $('[name=label]', form);
  let photo = initial,
    bitmap,
    drag,
    x,
    y;
  const update = () => {
    preview.hidden = !!bitmap;
    canvas.hidden = $('.photo-crop', editor).hidden = !bitmap;
    if (!bitmap) preview.innerHTML = face({ name: label?.value.trim() || p?.name || '?', photo });
    $('span', choose).textContent = photo || bitmap ? 'Bild ändern' : 'Bild auswählen';
    remove.hidden = !photo && !bitmap;
    submit.disabled = choose.disabled || (!!account && !bitmap && photo === initial);
  };
  function draw() {
    const size = Math.min(bitmap.width, bitmap.height) / zoom.valueAsNumber;
    x = Math.max(size / 2, Math.min(bitmap.width - size / 2, x));
    y = Math.max(size / 2, Math.min(bitmap.height - size / 2, y));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, x - size / 2, y - size / 2, size, size, 0, 0, canvas.width, canvas.height);
  }
  function move(dx, dy) {
    const scale = Math.min(bitmap.width, bitmap.height) / zoom.valueAsNumber / canvas.clientWidth;
    x -= dx * scale;
    y -= dy * scale;
    draw();
  }
  canvas.onpointerdown = (e) => {
    if (e.button || !e.isPrimary || form.dataset.busy) return;
    canvas.setPointerCapture(e.pointerId);
    drag = e;
  };
  canvas.onpointermove = (e) => {
    if (drag?.pointerId !== e.pointerId || !bitmap) return;
    move(e.clientX - drag.clientX, e.clientY - drag.clientY);
    drag = e;
  };
  canvas.onlostpointercapture = () => (drag = null);
  canvas.onkeydown = (e) => {
    const delta = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, -3], ArrowDown: [0, 3] }[e.key];
    if (delta && !form.dataset.busy) {
      e.preventDefault();
      move(...delta);
    }
  };
  zoom.oninput = draw;
  if (label)
    label.oninput = () => {
      if (!photo && !bitmap) update();
    };
  choose.onclick = () => picker.click();
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.value = '';
    $('.form-feedback', form)?.remove();
    choose.disabled = remove.disabled = submit.disabled = true;
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 ** 2)
        return feedback(form, 'Wähle ein JPG-, PNG- oder WebP-Bild bis 12 MB.');
      const image = await createImageBitmap(file);
      if (!form.isConnected || !dialog.open) return image.close();
      bitmap?.close();
      bitmap = image;
      x = image.width / 2;
      y = image.height / 2;
      zoom.value = '1';
      draw();
    } catch {
      feedback(form, 'Das Bild lässt sich nicht öffnen. Wähle eine andere Datei.');
    } finally {
      choose.disabled = remove.disabled = false;
      update();
    }
  };
  remove.onclick = () => {
    $('.form-feedback', form)?.remove();
    bitmap?.close();
    bitmap = null;
    photo = '';
    update();
  };
  dialog.addEventListener(
    'close',
    () => {
      bitmap?.close();
      bitmap = null;
    },
    { once: true },
  );
  dialog.oncancel = (e) => {
    if (form.dataset.busy) e.preventDefault();
  };
  update();
}
