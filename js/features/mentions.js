// Mentions use the same local directory as profile search.
(() => {
  const fields = '#compose-caption, #comment-input, #adm-caption, #aip-caption, textarea.aic-text';
  const menu = document.createElement('div');
  menu.id = 'mention-options';
  menu.className = 'mention-options';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', 'Sugestões de perfis');
  menu.hidden = true;
  document.body.append(menu);

  let active = null;
  let selected = -1;
  let sources = [];
  let profiles = [];

  function fold(text) {
    return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  }

  function matches(query) {
    const current = [state.profiles, state.npcProfiles, state.posts];
    if (current.some((source, i) => source !== sources[i])) {
      sources = current;
      profiles = collectSearchableProfiles()
        .filter(p => p.kind === 'npc' || p.handle.length >= 2)
        .map(p => ({ handle: p.handle, name: p.name, searchName: fold(String(p.name)) }));
    }
    const needle = fold(query);
    const first = [];
    const other = [];
    for (const p of profiles) {
      if (p.handle.startsWith(needle)) first.push(p);
      else if (other.length < 5 && (p.handle.includes(needle) || p.searchName.includes(needle))) other.push(p);
      if (first.length === 5) break;
    }
    return first.concat(other).slice(0, 5);
  }

  function close() {
    if (!active) return;
    active.removeAttribute('aria-controls');
    active.removeAttribute('aria-activedescendant');
    active.removeAttribute('aria-autocomplete');
    active = null;
    menu.hidden = true;
    selected = -1;
  }

  function token(field) {
    const pos = field.selectionStart;
    if (pos !== field.selectionEnd) return null;
    const before = field.value.slice(0, pos);
    const match = before.match(/(?:^|[^\p{L}\p{N}_@])@([\p{L}\p{M}\d_]{0,24})$/u);
    if (!match) return null;
    const tail = field.value.slice(pos).match(/^[\p{L}\p{M}\d_]*/u)[0];
    return { start: pos - match[1].length - 1, end: pos + tail.length, query: match[1] };
  }

  function position() {
    if (!active) return;
    const rect = active.getBoundingClientRect();
    const view = window.visualViewport;
    const top = (view?.offsetTop || 0) + 8;
    const bottom = top + (view?.height || innerHeight) - 16;
    if (!rect.width || rect.bottom < top || rect.top > bottom) return close();
    const above = rect.top - top - 4;
    const below = bottom - rect.bottom - 4;
    const up = above > below;
    menu.style.maxHeight = Math.max(44, up ? above : below) + 'px';
    menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = (up ? rect.top - menu.offsetHeight - 4 : rect.bottom + 4) + 'px';
  }

  function update(field) {
    if (!field.matches?.(fields) || document.activeElement !== field) return close();
    const part = token(field);
    if (!part) return close();
    const results = matches(part.query).filter(p =>
      field.maxLength < 0 || field.value.length - (part.end - part.start) + p.handle.length + 1 <= field.maxLength);
    if (!results.length) return close();
    close();
    active = field;
    active.setAttribute('aria-controls', menu.id);
    active.setAttribute('aria-autocomplete', 'list');
    menu.replaceChildren(...results.map((p, i) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.tabIndex = -1;
      row.id = 'mention-option-' + i;
      row.setAttribute('role', 'option');
      row.dataset.handle = p.handle;
      row.innerHTML = '<strong>@' + escapeHTML(p.handle) + '</strong><span>' + escapeHTML(p.name) + '</span>';
      return row;
    }));
    selected = 0;
    menu.firstChild.setAttribute('aria-selected', 'true');
    field.setAttribute('aria-activedescendant', menu.firstChild.id);
    menu.hidden = false;
    menu.scrollTop = 0;
    position();
  }

  function choose(row) {
    const field = active;
    const part = field && token(field);
    if (!part || !row) return close();
    let value = '@' + row.dataset.handle;
    const size = field.value.length - (part.end - part.start) + value.length;
    if (field.maxLength >= 0 && size > field.maxLength) return close();
    if (part.end === field.value.length && (field.maxLength < 0 || size < field.maxLength)) value += ' ';
    field.setRangeText(value, part.start, part.end, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  }

  menu.addEventListener('pointerdown', event => event.preventDefault());
  menu.addEventListener('click', event => choose(event.target.closest('button')));
  document.addEventListener('focusin', event => {
    if (event.target.matches('#comment-input') && event.target.value) {
      queueMicrotask(() => update(event.target));
    }
  });
  document.addEventListener('focusout', event => {
    if (event.target === active) close();
  });
  document.addEventListener('input', event => {
    if (!event.isComposing && event.target.matches(fields)) update(event.target);
  });
  document.addEventListener('click', event => {
    if (event.target.matches(fields)) update(event.target);
  });
  document.addEventListener('keyup', event => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) update(event.target);
  });
  document.addEventListener('keydown', event => {
    if (!active || event.target !== active || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(menu.children[selected]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const count = menu.children.length;
      const down = event.key === 'ArrowDown';
      menu.children[selected].setAttribute('aria-selected', 'false');
      selected = (selected + (down ? 1 : -1) + count) % count;
      const row = menu.children[selected];
      row.setAttribute('aria-selected', 'true');
      active.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
    }
  });
  document.addEventListener('scroll', position, true);
  window.addEventListener('resize', position);
  window.visualViewport?.addEventListener('resize', () => requestAnimationFrame(position));
  window.visualViewport?.addEventListener('scroll', () => requestAnimationFrame(position));
})();
