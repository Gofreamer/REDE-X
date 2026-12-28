// A fila pertence à conta neste navegador. A foto só sai do dispositivo na publicação.
const postDrafts = (() => {
  let editing = null;
  let busy = false;
  let revision = 0;
  let previews = [];
  let connection;
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('rede-x-drafts') : null;

  function owner() {
    const uid = state.user?.uid;
    if (!uid || !isUserAdmin() || auth.currentUser?.uid !== uid) throw new Error('Entre como administrador.');
    return uid;
  }

  function openStore() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const request = indexedDB.open('rede-x-drafts', 1);
        request.onupgradeneeded = () => {
          const store = request.result.createObjectStore('drafts', { keyPath: 'id' });
          store.createIndex('owner', 'owner');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch(error => {
        connection = null;
        throw error;
      });
    }
    return connection;
  }

  async function records(uid, write) {
    const database = await openStore();
    return new Promise((resolve, reject) => {
      const tx = database.transaction('drafts', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('drafts');
      const request = store.index('owner').getAll(uid);
      let rows;
      request.onsuccess = () => {
        rows = request.result.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
        if (write) {
          try { write(store, rows); }
          catch (error) { tx.abort(); reject(error); }
        }
      };
      tx.oncomplete = () => resolve(rows);
      tx.onabort = () => reject(tx.error || new Error('Falha ao salvar no navegador.'));
    });
  }

  function check(uid) {
    if (owner() !== uid) throw new Error('A conta mudou. Abra a central novamente.');
  }

  function current(rows, item) {
    const row = rows.find(d => d.id === item.id);
    if (!row || row.version !== item.version) throw new Error('Rascunho alterado em outra aba. Confira a lista.');
    return row;
  }

  async function change(work) {
    if (busy) {
      showToast('Aguarde a operação atual terminar.');
      return false;
    }
    busy = true;
    try {
      const uid = owner();
      if (!navigator.locks) throw new Error('Use um navegador atualizado em HTTPS para salvar rascunhos.');
      await navigator.locks.request('rede-x-drafts-' + uid, async () => {
        check(uid);
        await work(uid);
      });
      channel?.postMessage('refresh');
      return true;
    } catch (error) {
      showToast(error.name === 'QuotaExceededError' ? 'Espaço insuficiente neste navegador.' : error.message, 'err');
      return false;
    } finally {
      busy = false;
      refresh();
    }
  }

  async function save(options, file, previous = null) {
    const handle = normalizeHandle(options.asHandle);
    if (options.asHandle && !handle) return showToast('Confira o @ do NPC.', 'err');
    if (!file?.blob && !/^https?:\/\//i.test(options.image.trim())) return showToast('Escolha uma foto ou um link válido.', 'err');
    const ok = await change(uid => records(uid, (store, rows) => {
      check(uid);
      const old = previous && current(rows, previous);
      store.put({
        id: old?.id || db.ref('posts').push().key,
        owner: uid, order: old?.order ?? (rows.at(-1)?.order || 0) + 1,
        version: crypto.randomUUID(),
        options: {
          image: file ? '' : options.image.trim(),
          caption: options.caption || '', asHandle: handle,
          asName: options.asName || state.npcProfiles?.[handle]?.name || handle,
          profileOnly: !!options.profileOnly, commentsDisabled: !!options.commentsDisabled
        },
        file: file ? { id: file.id, blob: file.blob } : null
      });
    }));
    if (ok) showToast('Salvo em Admin → Rascunhos neste navegador.');
    return ok;
  }

  function release() {
    revision++;
    previews.forEach(url => URL.revokeObjectURL(url));
    previews = [];
  }

  function resetEditor() {
    if (!editing) return;
    editing = null;
    document.getElementById('compose-form').reset();
    clearComposeImageDraft();
    renderComposeImage('');
    document.querySelector('#compose-modal h3').textContent = 'Nova publicação';
    document.getElementById('compose-share').hidden = false;
    document.getElementById('compose-save').textContent = 'Salvar como rascunho';
  }

  async function edit(item) {
    const pending = composeImageDraft || ['compose-caption', 'compose-image', 'compose-as', 'compose-as-name']
      .some(id => document.getElementById(id).value.trim());
    if (pending && !await rgConfirm({
      title: 'Substituir conteúdo não salvo?',
      body: 'Há uma publicação em preparação em Criar. Você pode voltar e salvá-la antes de editar este rascunho.',
      confirmLabel: 'Substituir', danger: true
    })) return;
    if (busy || state.user?.uid !== item.owner || !isUserAdmin()) return;
    const opts = item.options;
    editing = item;
    clearComposeImageDraft();
    openCompose();
    document.querySelector('#compose-modal h3').textContent = 'Editar rascunho';
    document.getElementById('compose-share').hidden = true;
    document.getElementById('compose-save').textContent = 'Salvar alterações';
    document.getElementById('compose-caption').value = opts.caption;
    document.getElementById('compose-as').value = opts.asHandle;
    document.getElementById('compose-as-name').value = opts.asName;
    document.getElementById('compose-profile-only').checked = opts.profileOnly;
    document.getElementById('compose-comments-disabled').checked = opts.commentsDisabled;
    const link = document.getElementById('compose-image');
    link.value = opts.image;
    link.required = !item.file;
    if (item.file) composeImageDraft = { ...item.file, preview: URL.createObjectURL(item.file.blob) };
    renderComposeImage(composeImageDraft?.preview || opts.image);
  }

  async function publish(item) {
    const ok = await change(async uid => {
      if (!state.profile) throw new Error('Aguarde o carregamento do perfil.');
      const saved = current(await records(uid), item);
      check(uid);
      const image = saved.file ? await uploadComposeImage(saved.file) : saved.options.image;
      check(uid);
      const published = await createPost({ ...saved.options, image, draftId: saved.id });
      if (!published) throw new Error('Publicação pendente. O rascunho foi mantido.');
      await records(uid, store => store.delete(saved.id));
    });
    if (ok) showToast('Publicado.');
  }

  async function remove(item) {
    if (!await rgConfirm({ title: 'Excluir rascunho?', body: 'A cópia neste navegador será apagada.', confirmLabel: 'Excluir', danger: true })) return;
    await change(uid => records(uid, (store, rows) => store.delete(current(rows, item).id)));
  }

  function move(item, offset) {
    return change(uid => records(uid, (store, rows) => {
      const row = current(rows, item);
      const other = rows[rows.indexOf(row) + offset];
      if (!other) return;
      [row.order, other.order] = [other.order, row.order];
      store.put(row);
      store.put(other);
    }));
  }

  function card(item, index, count) {
    const opts = item.options;
    const url = item.file ? URL.createObjectURL(item.file.blob) : opts.image;
    if (item.file) previews.push(url);
    const article = document.createElement('article');
    article.className = 'panel draft-card';
    article.innerHTML = `
      <div class="draft-summary">
        <img loading="lazy" src="${escapeHTML(url)}" alt="Foto do rascunho"/>
        <div><strong>${index + 1}. ${escapeHTML(displayHandle(opts.asHandle || state.profile?.handle))}</strong>
          <p class="draft-caption">${escapeHTML(opts.caption)}</p>
          <small class="text-muted">${opts.profileOnly ? 'Só no perfil' : 'Feed e perfil'}${opts.commentsDisabled ? ' · Comentários desativados' : ''}</small>
        </div>
      </div>
      <div class="draft-actions">
        <button class="btn btn-primary btn-sm">Publicar</button>
        <button class="btn btn-ghost btn-sm" aria-expanded="false">Visualizar</button>
        <button class="btn btn-ghost btn-sm">Editar</button>
        <button class="btn btn-ghost btn-sm" aria-label="Mover para cima" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn btn-ghost btn-sm" aria-label="Mover para baixo" ${index === count - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn btn-ghost btn-sm">Excluir</button>
      </div>`;
    const [send, preview, modify, up, down, discard] = article.querySelectorAll('button');
    send.onclick = async () => {
      if (busy) return;
      send.disabled = true;
      send.textContent = 'Publicando…';
      await publish(item);
    };
    preview.onclick = () => {
      const expanded = article.classList.toggle('expanded');
      preview.textContent = expanded ? 'Recolher' : 'Visualizar';
      preview.setAttribute('aria-expanded', String(expanded));
    };
    modify.onclick = () => { if (!busy) edit(item); };
    up.onclick = () => move(item, -1);
    down.onclick = () => move(item, 1);
    discard.onclick = () => remove(item);
    return article;
  }

  async function refresh() {
    const list = document.getElementById('draft-list');
    if (!list || state.currentView !== 'admin' || adminTab !== 'drafts') return;
    const version = ++revision;
    try {
      const uid = owner();
      const rows = await records(uid);
      if (version !== revision || !list.isConnected) return;
      check(uid);
      release();
      list.replaceChildren(...rows.map((row, i) => card(row, i, rows.length)));
      if (!rows.length) list.textContent = 'Nenhum rascunho salvo neste navegador.';
    } catch {
      if (version === revision) list.textContent = 'Não foi possível abrir os rascunhos neste navegador.';
    }
  }

  function panel() {
    return `<section class="panel">
      <h3>Rascunhos</h3>
      <p class="hint">Só nesta conta e neste navegador. Limpar os dados do site apaga a fila. Use ↑ e ↓ para ordenar.</p>
      <button class="btn btn-primary" onclick="openCompose()">Nova publicação</button>
    </section><div id="draft-list" aria-live="polite">Carregando…</div>`;
  }

  if (channel) channel.onmessage = refresh;
  window.addEventListener('pageshow', event => {
    if (event.persisted) refresh();
  });
  return { panel, refresh, release, save, resetEditor, get editing() { return editing; } };
})();
