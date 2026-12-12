// Accessible entity picker shared by the resource gallery filter and the gallery
// cover field.
//
// The picker is deliberately network-free. Callers inject `search(query, page)`
// and `resolve(id)` callbacks that are already bound to one selected daemon, so
// this module cannot be pointed at an arbitrary URL. All remote values are
// rendered with textContent; HTML is never built from API data.
//
// Expected static markup (rendered by app.js):
//   .entity-picker[data-entity]
//     .entity-picker-control
//       input[type=hidden][name]                 <- submitted value
//       input[role=combobox]
//       button[data-picker-clear]
//     [data-picker-popup]
//       [role=listbox]
//       [data-picker-status]
//       [data-picker-error]
//       [data-picker-retry]
//       [data-picker-more]
//     [data-picker-notice]

const DEBOUNCE_MS = 250;
const dialogsWithCancel = new WeakSet();
const openControllers = new Set();
let optionSequence = 0;

function entityId(entity) {
  return entity?.id === undefined || entity?.id === null ? '' : String(entity.id);
}

function sameId(left, right) {
  return String(left ?? '') === String(right ?? '');
}

function pageNumber(value, fallback = 1) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

// Only http(s) images are ever loaded; relative or exotic URLs are ignored.
function safeHttpUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function defaultLabel(entity) {
  return String(entity?.name || entity?.title || entity?.original_name || entity?.relative_path || '未命名项目');
}

export function createEntityPicker(container, options = {}) {
  if (!container) return null;
  if (container.__entityPicker) return container.__entityPicker;

  const hidden = container.querySelector('input[type="hidden"]');
  const input = container.querySelector('[role="combobox"]');
  const clearButton = container.querySelector('[data-picker-clear]');
  const popup = container.querySelector('[data-picker-popup]');
  const list = container.querySelector('[role="listbox"]');
  const status = container.querySelector('[data-picker-status]');
  const error = container.querySelector('[data-picker-error]');
  const retryButton = container.querySelector('[data-picker-retry]');
  const moreButton = container.querySelector('[data-picker-more]');
  const notice = container.querySelector('[data-picker-notice]');
  if (!hidden || !input || !popup || !list) return null;

  const labelOf = typeof options.label === 'function' ? options.label : defaultLabel;
  const metaOf = typeof options.meta === 'function' ? options.meta : () => '';
  const thumbnailOf = typeof options.thumbnail === 'function' ? options.thumbnail : () => '';
  const unavailableReasonOf = typeof options.unavailableReason === 'function' ? options.unavailableReason : () => '';
  const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
  const kind = String(options.kind || container.dataset.entity || 'gallery');
  const resourceMode = kind !== 'gallery';
  const emptyLabel = String(options.emptyLabel ?? container.dataset.emptyLabel ?? '');
  const messages = {
    resolving: '正在读取当前选择…',
    missing: '当前选择已不存在或不可用。请清除后重新选择。',
    unavailable: '当前选择不可用',
    typedInvalid: '请从搜索结果中选择一个项目，或清除输入后再继续。',
    loading: '正在搜索…',
    loadingMore: '正在加载…',
    noMatch: '没有找到匹配项，请调整关键词。',
    empty: '暂无符合条件的项目。',
    emptyCover: '此图库暂无可用于封面的素材。',
    loadError: '暂时无法加载搜索结果。',
    retry: '重试',
    more: '加载更多',
    refine: '结果较多，请输入更精确的关键词。',
    noneUsable: '当前结果均不可用作封面（需要状态正常且已有预览的素材）',
    ...(options.messages || {}),
  };

  let selected = null;
  let items = [];
  let currentPage = 0;
  let lastPage = 0;
  let total = 0;
  let searchSequence = 0;
  let searchTimer = 0;
  let activeIndex = -1;
  let pendingMove = 0;
  let composing = false;
  let open = false;
  let mutation = 0;
  let lastQuery = '';
  let lastRequest = null;
  let ignoreFocus = false;

  function setNotice(text, tone = 'warn') {
    if (!notice) return;
    if (!text) {
      notice.hidden = true;
      notice.textContent = '';
      notice.removeAttribute('data-tone');
      return;
    }
    notice.hidden = false;
    notice.dataset.tone = tone;
    notice.textContent = text;
  }

  function setStatus(text, tone = '') {
    if (!status) return;
    status.textContent = text || '';
    if (tone) status.dataset.tone = tone;
    else status.removeAttribute('data-tone');
  }

  function showError(message) {
    setStatus('');
    if (error) {
      error.textContent = message;
      error.hidden = false;
    }
    if (retryButton) {
      retryButton.textContent = messages.retry;
      retryButton.hidden = false;
    }
  }

  function hideError() {
    if (error) {
      error.hidden = true;
      error.textContent = '';
    }
    if (retryButton) retryButton.hidden = true;
  }

  function syncClearButton() {
    if (clearButton) clearButton.disabled = hidden.value === '' && input.value === '';
  }

  function focusInput() {
    ignoreFocus = true;
    input.focus();
    ignoreFocus = false;
  }

  function optionElements() {
    return Array.from(list.querySelectorAll('[role="option"]'));
  }

  function selectableOptions() {
    return optionElements().filter(option => option.getAttribute('aria-disabled') !== 'true');
  }

  function applyActive() {
    const options = selectableOptions();
    options.forEach((option, index) => option.classList.toggle('is-active', index === activeIndex));
    const current = options[activeIndex];
    if (current) {
      input.setAttribute('aria-activedescendant', current.id);
      current.scrollIntoView?.({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function moveActive(delta) {
    const options = selectableOptions();
    if (!options.length) return false;
    if (activeIndex < 0) activeIndex = delta > 0 ? 0 : options.length - 1;
    else activeIndex = (activeIndex + delta + options.length) % options.length;
    applyActive();
    return true;
  }

  function applyPendingMove() {
    if (!pendingMove) return;
    const options = selectableOptions();
    if (options.length) {
      activeIndex = pendingMove > 0 ? 0 : options.length - 1;
      applyActive();
    }
    pendingMove = 0;
  }

  function close(reason = 'close') {
    if (!open) return;
    open = false;
    popup.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    container.classList.remove('is-open');
    activeIndex = -1;
    openControllers.delete(controller);
    clearTimeout(searchTimer);
    // Invalidate any in-flight request so a late response cannot repaint a
    // closed picker.
    searchSequence++;
    list.removeAttribute('aria-busy');
    if (moreButton) moreButton.disabled = false;
    setStatus('');
  }

  // Open upward when the viewport (or a scrolling dialog) leaves too little
  // room below the field. The popup stays attached to its field, so only the
  // direction needs recalculating on resize/scroll.
  function positionPopup() {
    if (!open) return;
    const rect = container.getBoundingClientRect();
    const needed = Math.min(360, window.innerHeight * 0.6);
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    popup.classList.toggle('opens-up', spaceBelow < needed && spaceAbove > spaceBelow);
  }

  function openPicker() {
    if (open || input.disabled) return;
    open = true;
    popup.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    container.classList.add('is-open');
    for (const other of Array.from(openControllers)) {
      if (other !== controller) other.close('other');
    }
    openControllers.add(controller);
    positionPopup();
    startSearch(0, { append: false });
  }

  function clearSelection({ focus = false } = {}) {
    mutation++;
    selected = null;
    hidden.value = '';
    input.value = '';
    input.setCustomValidity('');
    input.removeAttribute('aria-invalid');
    syncClearButton();
    setNotice('');
    close('clear');
    onChange('', null);
    if (focus) focusInput();
  }

  function selectEntity(entity) {
    const id = entityId(entity);
    if (!id) return;
    mutation++;
    selected = { id, label: labelOf(entity), entity };
    hidden.value = id;
    input.value = selected.label;
    input.setCustomValidity('');
    input.removeAttribute('aria-invalid');
    syncClearButton();
    setNotice('');
    close('selected');
    focusInput();
    onChange(id, entity);
  }

  function activateOption(option) {
    if (!option || option.getAttribute('aria-disabled') === 'true') return;
    if (option.dataset.empty === 'true') {
      clearSelection({ focus: true });
      return;
    }
    const index = Number(option.dataset.index);
    const entity = items[index];
    if (entity) selectEntity(entity);
  }

  function chooseActive() {
    const options = selectableOptions();
    activateOption(options[activeIndex]);
  }

  function nextOptionId() {
    optionSequence += 1;
    return `${list.id}-option-${optionSequence}`;
  }

  function renderOptions() {
    const fragment = document.createDocumentFragment();

    items.forEach((entity, index) => {
      const option = document.createElement('li');
      option.className = 'entity-picker-option';
      option.id = nextOptionId();
      option.setAttribute('role', 'option');
      option.dataset.index = String(index);
      const id = entityId(entity);
      option.setAttribute('aria-selected', selected && sameId(selected.id, id) ? 'true' : 'false');

      const reason = String(unavailableReasonOf(entity) || '').trim();
      if (reason) {
        option.classList.add('is-disabled');
        option.setAttribute('aria-disabled', 'true');
      }

      const imageUrl = safeHttpUrl(thumbnailOf(entity));
      if (imageUrl) {
        const thumb = document.createElement('span');
        thumb.className = 'entity-picker-option-thumb';
        const image = document.createElement('img');
        image.src = imageUrl;
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => thumb.remove(), { once: true });
        thumb.append(image);
        option.append(thumb);
      }

      const body = document.createElement('div');
      body.className = 'entity-picker-option-body';

      const name = document.createElement('span');
      name.className = 'entity-picker-option-name';
      name.textContent = labelOf(entity);
      body.append(name);

      const metaText = [String(metaOf(entity) || '').trim(), reason].filter(Boolean).join(' · ');
      if (metaText) {
        const meta = document.createElement('span');
        meta.className = 'entity-picker-option-meta';
        meta.textContent = metaText;
        body.append(meta);
      }

      option.append(body);
      fragment.append(option);
    });

    if (emptyLabel) {
      const empty = document.createElement('li');
      empty.className = 'entity-picker-option entity-picker-option-empty';
      empty.id = nextOptionId();
      empty.setAttribute('role', 'option');
      empty.dataset.empty = 'true';
      empty.setAttribute('aria-selected', hidden.value === '' && input.value === '' ? 'true' : 'false');
      const emptyName = document.createElement('span');
      emptyName.className = 'entity-picker-option-name';
      emptyName.textContent = emptyLabel;
      empty.append(emptyName);
      fragment.append(empty);
    }

    list.replaceChildren(fragment);
    activeIndex = -1;
    input.removeAttribute('aria-activedescendant');
  }

  function appendUnique(rows) {
    const seen = new Set(items.map(entityId));
    for (const row of rows) {
      const id = entityId(row);
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      items.push(row);
    }
  }

  function updateMore() {
    if (!moreButton) return;
    const canLoadMore = open && currentPage > 0 && currentPage < lastPage;
    moreButton.hidden = !canLoadMore;
    moreButton.disabled = false;
    moreButton.textContent = messages.more;
  }

  function updateStatus(query, usedFallbackTotal) {
    if (!items.length) {
      if (resourceMode && !query) setStatus(messages.emptyCover);
      else setStatus(query ? messages.noMatch : messages.empty);
      return;
    }

    let text = `共 ${total} 个结果`;
    if (lastPage > currentPage) text += ` · 第 ${currentPage}/${lastPage} 页`;

    const usable = items.filter(entity => !String(unavailableReasonOf(entity) || '').trim()).length;
    if (resourceMode && usable === 0) {
      text += ` · ${messages.noneUsable}`;
    } else if (!usedFallbackTotal && lastPage <= currentPage && total > items.length) {
      text += ` · ${messages.refine}`;
    }
    setStatus(text);
  }

  function startSearch(delay, request) {
    clearTimeout(searchTimer);
    // Bump immediately (not when the timer fires) so input during the debounce
    // window already invalidates older in-flight responses.
    const token = ++searchSequence;
    pendingMove = 0;
    searchTimer = setTimeout(() => runSearch(token, request), delay);
  }

  async function runSearch(token, request) {
    if (token !== searchSequence || !open) return;

    const append = Boolean(request?.append);
    const requestedPage = append ? pageNumber(request?.page, currentPage + 1) : 1;
    const query = append ? lastQuery : (selected && input.value === selected.label ? '' : input.value.trim());
    const search = typeof options.search === 'function' ? options.search : null;

    lastRequest = { append, page: requestedPage };

    if (!search) {
      showError(messages.loadError);
      return;
    }

    if (!append) {
      if (lastQuery !== query) {
        items = [];
        currentPage = 0;
        lastPage = 0;
        total = 0;
        renderOptions();
      }
      if (moreButton) moreButton.hidden = true;
      setStatus(messages.loading);
    } else {
      setStatus(messages.loadingMore);
    }

    hideError();
    list.setAttribute('aria-busy', 'true');
    if (moreButton) moreButton.disabled = true;

    let result;
    try {
      result = await search(query, requestedPage);
    } catch (failure) {
      if (token !== searchSequence) return;
      list.removeAttribute('aria-busy');
      if (moreButton) moreButton.disabled = false;
      const detail = failure?.message ? ` ${failure.message}` : '';
      showError(`${messages.loadError}${detail}`);
      return;
    }

    if (token !== searchSequence) return;

    const rows = Array.isArray(result?.data) ? result.data : [];
    const current = pageNumber(result?.current_page, requestedPage);
    const last = pageNumber(result?.last_page, current);
    const numericTotal = Number(result?.total);
    const reportedTotal = Number.isFinite(numericTotal) && numericTotal >= 0 ? numericTotal : null;

    if (!append) {
      items = [];
      currentPage = 0;
      lastPage = 0;
      total = 0;
      lastQuery = query;
    }

    currentPage = current;
    lastPage = Math.max(current, last);
    appendUnique(rows);
    total = reportedTotal === null ? items.length : Math.max(reportedTotal, items.length);

    renderOptions();
    applyPendingMove();
    updateMore();
    updateStatus(query, reportedTotal === null);
    positionPopup();
    list.removeAttribute('aria-busy');
    if (moreButton) moreButton.disabled = false;
  }

  function handleTyping() {
    const text = input.value;
    mutation++;
    if (selected || hidden.value !== '') {
      selected = null;
      hidden.value = '';
      onChange('', null);
    }
    syncClearButton();
    if (text.trim() !== '') {
      input.setCustomValidity(messages.typedInvalid);
      input.setAttribute('aria-invalid', 'true');
      setNotice(messages.typedInvalid, 'warn');
    } else {
      input.setCustomValidity('');
      input.removeAttribute('aria-invalid');
      setNotice('');
    }
    hideError();
  }

  function onKeydown(event) {
    if (event.key === 'Escape' && open) {
      // Escape must close only the popup; do not let the native dialog cancel.
      event.preventDefault();
      event.stopPropagation();
      close('escape');
      return;
    }
    if (event.target !== input) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      if (!open) {
        openPicker();
        // openPicker() resets pendingMove as part of starting a fresh search,
        // so arm the pending move afterwards.
        pendingMove = delta;
        if (optionElements().length) {
          pendingMove = 0;
          activeIndex = delta > 0 ? 0 : selectableOptions().length - 1;
          applyActive();
        }
      } else if (!moveActive(delta)) {
        pendingMove = delta;
      }
      return;
    }

    if (event.key === 'Enter') {
      if (!open) return;
      // While the listbox is open Enter chooses; it must never submit the form.
      event.preventDefault();
      event.stopPropagation();
      chooseActive();
      return;
    }
    // Tab is left to the browser. focusout() closes the popup when focus
    // actually leaves the picker, which keeps Retry/Load more reachable.
  }

  function registerDialogCancel() {
    const dialog = container.closest('dialog');
    if (!dialog || dialogsWithCancel.has(dialog)) return;
    dialogsWithCancel.add(dialog);
    dialog.addEventListener('cancel', event => {
      const openInDialog = Array.from(openControllers).filter(controller => dialog.contains(controller.container));
      if (!openInDialog.length) return;
      // Escape closes the picker first, then the dialog on a later press.
      event.preventDefault();
      event.stopPropagation();
      openInDialog.forEach(controller => controller.close('cancel'));
    });
  }

  async function resolveInitial(id) {
    const token = mutation;
    setNotice(messages.resolving, 'info');
    let entity = null;
    if (typeof options.resolve === 'function') {
      try {
        entity = await options.resolve(id);
      } catch {
        entity = null;
      }
    }
    // A user action while resolving wins; never overwrite typed text or a
    // selection made in the meantime.
    if (token !== mutation) return;

    if (!entity) {
      selected = null;
      input.value = '';
      input.setCustomValidity('');
      input.removeAttribute('aria-invalid');
      syncClearButton();
      // Keep the submitted ID: the caller asked us not to silently drop an
      // unresolved initial selection. The warning and clear button let the
      // person repair it.
      setNotice(messages.missing, 'warn');
      return;
    }

    selected = { id: entityId(entity) || String(id), label: labelOf(entity), entity };
    input.value = selected.label;
    input.setCustomValidity('');
    input.removeAttribute('aria-invalid');
    syncClearButton();
    const reason = String(unavailableReasonOf(entity) || '').trim();
    if (reason) setNotice(`${messages.unavailable}：${reason}。请清除或重新选择。`, 'warn');
    else setNotice('');
  }

  const controller = {
    container,
    open: openPicker,
    close,
    reposition: positionPopup,
    clear: clearSelection,
    isOpen: () => open,
    get value() {
      return hidden.value;
    },
    get selection() {
      return selected ? { id: selected.id, label: selected.label } : null;
    },
  };
  container.__entityPicker = controller;

  input.addEventListener('focus', () => {
    if (ignoreFocus) return;
    if (!open) openPicker();
  });
  input.addEventListener('click', () => {
    if (!open) openPicker();
  });
  input.addEventListener('input', event => {
    if (composing || event.isComposing) return;
    if (!open) openPicker();
    handleTyping();
    startSearch(DEBOUNCE_MS, { append: false });
  });
  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    if (!open) openPicker();
    handleTyping();
    startSearch(DEBOUNCE_MS, { append: false });
  });

  container.addEventListener('keydown', onKeydown);
  container.addEventListener('focusout', () => {
    setTimeout(() => {
      if (!container.contains(document.activeElement)) close('blur');
    }, 0);
  });

  clearButton?.addEventListener('click', event => {
    event.preventDefault();
    clearSelection({ focus: true });
  });

  // Keep focus in the combobox when choosing with the pointer; a click on a
  // non-focusable list item would otherwise blur the input and close the popup
  // before the click handler runs.
  list.addEventListener('mousedown', event => {
    if (event.target.closest('[role="option"]')) event.preventDefault();
  });
  list.addEventListener('click', event => {
    const option = event.target.closest('[role="option"]');
    if (option) activateOption(option);
  });

  moreButton?.addEventListener('click', () => {
    if (!open || currentPage < 1 || currentPage >= lastPage) return;
    // The search disables (and may hide) this button. Move focus into the
    // combobox first so the focused element never drops outside the picker,
    // which would blur-close the popup and invalidate the search. The
    // ignoreFocus guard keeps this from opening a duplicate picker.
    focusInput();
    startSearch(0, { append: true, page: currentPage + 1 });
  });

  retryButton?.addEventListener('click', () => {
    if (!lastRequest) return;
    // showError() revealed this button; runSearch() hides it again before
    // awaiting. Focusing it and then hiding it would blur the picker closed
    // and drop the successful retry response, so hand focus back to the
    // combobox before starting the retry.
    focusInput();
    startSearch(0, { ...lastRequest });
  });

  const initialId = hidden.value.trim();
  syncClearButton();
  if (initialId) resolveInitial(initialId);

  registerDialogCancel();
  return controller;
}

export default createEntityPicker;

// Close any open picker when the pointer lands outside it. The listener is
// installed once per document, not once per picker.
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', event => {
    for (const controller of Array.from(openControllers)) {
      if (!controller.container.contains(event.target)) controller.close('outside');
    }
  }, true);
  const repositionOpen = () => {
    for (const controller of Array.from(openControllers)) controller.reposition();
  };
  window.addEventListener('resize', repositionOpen, { passive: true });
  document.addEventListener('scroll', repositionOpen, true);
}
