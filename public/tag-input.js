// Tag input enhancement.
// An input[data-tag-input] becomes a chip editor. The original control stays
// as a hidden, named source holding the CSV for backward-compatible fallback;
// the visible draft input is unnamed so incomplete text is never submitted.
// When enhanced, committed tags travel as FormData entries named "<name>[]".
// Idempotent.

const MAX_TAGS = 12;
const MAX_LEN = 80;
const DELIMITERS = /[,，;；\r\n]+/;
const HAS_DELIMITER = /[,，;；\r\n]/;
const formControllers = new WeakMap();
let errorIdCounter = 0;

const cpLength = (text) => Array.from(text).length;

export function enhanceTagInputs(root = document) {
  if (!root) return;
  const scope = root.querySelectorAll ? root : document;
  const found = Array.from(scope.querySelectorAll('input[data-tag-input]'));
  if (scope.matches && scope.matches('input[data-tag-input]')) found.unshift(scope);
  found.forEach(enhance);
}

export default enhanceTagInputs;

// Prefer the explicit array form (which preserves literal delimiters inside
// saved values) and fall back to the CSV value only when the attribute is
// absent or is not an array of strings.
function readInitialTags(source) {
  const raw = source.getAttribute('data-tag-values');
  if (raw !== null) {
    try {
      const values = JSON.parse(raw);
      if (Array.isArray(values) && values.every((value) => typeof value === 'string')) {
        return values.filter((value) => value.trim() !== '');
      }
    } catch {
      // Invalid JSON: fall through to the CSV fallback.
    }
  }
  return String(source.value || '')
    .split(DELIMITERS)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function previewOf(tag) {
  const chars = Array.from(tag);
  return chars.length > 24 ? `${chars.slice(0, 24).join('')}…` : tag;
}

function enhance(source) {
  if (source.dataset.tagEnhanced === 'true' || !source.parentNode) return;
  source.dataset.tagEnhanced = 'true';

  const originalId = source.id;
  const placeholder = source.getAttribute('placeholder') || '输入标签后按回车';
  const ariaLabel = source.getAttribute('aria-label');
  const describedBy = source.getAttribute('aria-describedby');
  const required = source.required;
  const disabled = source.disabled;
  const readOnly = source.readOnly;

  const editor = document.createElement('div');
  editor.className = 'tag-editor';

  const chips = document.createElement('div');
  chips.className = 'tag-chips';
  chips.setAttribute('role', 'list');

  const errorId = `tag-error-${++errorIdCounter}`;
  const error = document.createElement('div');
  error.id = errorId;
  error.className = 'tag-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  const draft = document.createElement('input');
  draft.type = 'text';
  draft.className = 'tag-draft';
  draft.removeAttribute('name');
  if (originalId) draft.id = originalId;
  draft.placeholder = placeholder;
  draft.autocomplete = 'off';
  draft.setAttribute('enterkeyhint', 'enter');
  if (ariaLabel) draft.setAttribute('aria-label', ariaLabel);
  draft.disabled = disabled;
  draft.readOnly = readOnly;

  const describedIds = describedBy ? describedBy.split(/\s+/).filter(Boolean) : [];
  if (!describedIds.includes(errorId)) describedIds.push(errorId);
  draft.setAttribute('aria-describedby', describedIds.join(' '));

  const status = document.createElement('div');
  status.className = 'tag-status';
  status.setAttribute('aria-live', 'polite');

  source.parentNode.insertBefore(editor, source);
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'tag-add';
  add.textContent = '添加';
  add.disabled = disabled || readOnly;
  add.addEventListener('click', () => {
    commit();
    draft.focus();
  });
  const row = document.createElement('div');
  row.className = 'tag-entry';
  row.append(draft, add);
  editor.append(source, chips, row, error, status);

  source.type = 'hidden';
  source.removeAttribute('id');
  source.removeAttribute('required');

  const initial = readInitialTags(source);

  const api = {
    tags: initial,
    commit,
    checkValidity,
    reportValidity,
  };

  // Convenient read-only view for callers; the canonical state stays local to
  // this editor.
  Object.defineProperty(source, 'tagValues', {
    configurable: true,
    get: () => api.tags.slice(),
  });

  // Keep the hidden CSV in sync as the fallback/backward-compatible value, but
  // preserve every initial tag (including over-limit ones) rather than
  // truncating the list during initialization.
  source.value = initial.join(',');

  let transientError = '';

  function limitError() {
    const problems = [];
    if (api.tags.length > MAX_TAGS) {
      problems.push(
        `最多${MAX_TAGS}个标签，当前有 ${api.tags.length} 个，` +
        `请删除至少 ${api.tags.length - MAX_TAGS} 个后再保存。`,
      );
    }
    const longTags = api.tags.filter((tag) => cpLength(tag) > MAX_LEN);
    if (longTags.length === 1) {
      const tag = longTags[0];
      problems.push(
        `单个最多${MAX_LEN}字，“${previewOf(tag)}”有 ${cpLength(tag)} 字，` +
        '请删除或修改后再保存。',
      );
    } else if (longTags.length > 1) {
      problems.push(
        `单个最多${MAX_LEN}字，有 ${longTags.length} 个标签超长` +
        `（如“${previewOf(longTags[0])}”），请删除或修改后再保存。`,
      );
    }
    return problems.join(' ');
  }

  function clearError() {
    error.hidden = true;
    error.textContent = '';
    draft.setCustomValidity('');
    draft.removeAttribute('aria-invalid');
  }

  function updateError() {
    const message = limitError() || transientError;
    if (!message) {
      clearError();
      return;
    }
    error.textContent = message;
    error.hidden = false;
    draft.setCustomValidity(message);
    draft.setAttribute('aria-invalid', 'true');
  }

  function render() {
    const fragment = document.createDocumentFragment();
    api.tags.forEach((tag, index) => {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      chip.setAttribute('role', 'listitem');

      const label = document.createElement('span');
      label.className = 'tag-label';
      label.textContent = tag;

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'tag-remove';
      remove.textContent = '×';
      remove.disabled = disabled || readOnly;
      remove.setAttribute('aria-label', `删除标签：${tag}`);
      remove.addEventListener('click', () => removeAt(index));

      chip.append(label, remove);
      fragment.append(chip);
    });
    chips.replaceChildren(fragment);
    // The draft is unnamed, so a static `required` would keep blocking the
    // form after tags exist (and the pending draft would be ignored during
    // native validation). Require it only while there is nothing to submit.
    draft.required = required && api.tags.length === 0;
    status.textContent = `已添加 ${api.tags.length}/${MAX_TAGS} 个标签`;
  }

  function sync() {
    source.value = api.tags.join(',');
    source.dispatchEvent(new Event('input', { bubbles: true }));
    source.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function removeAt(index) {
    if (disabled || readOnly) return;
    if (index < 0 || index >= api.tags.length) return;
    api.tags.splice(index, 1);
    transientError = '';
    render();
    updateError();
    sync();
    draft.focus();
  }

  function commit() {
    const raw = draft.value;
    if (!raw.trim()) {
      draft.value = '';
      transientError = '';
      updateError();
      return !limitError();
    }

    const tokens = raw.split(DELIMITERS).map((token) => token.trim()).filter(Boolean);
    if (!tokens.length) {
      draft.value = '';
      transientError = '';
      updateError();
      return !limitError();
    }

    const seen = new Set(api.tags);
    const additions = [];
    for (const token of tokens) {
      if (cpLength(token) > MAX_LEN) {
        transientError =
          `单个最多${MAX_LEN}字：“${previewOf(token)}”超过限制，未添加任何标签。`;
        updateError();
        return false;
      }
      if (!seen.has(token)) {
        seen.add(token);
        additions.push(token);
      }
    }

    if (api.tags.length + additions.length > MAX_TAGS) {
      transientError =
        `最多${MAX_TAGS}个标签，当前已有 ${api.tags.length} 个，请先删除后再添加。`;
      updateError();
      return false;
    }

    draft.value = '';
    transientError = '';
    if (additions.length) {
      api.tags.push(...additions);
      render();
      sync();
    }
    updateError();
    return !limitError();
  }

  function checkValidity() {
    if (draft.disabled) return true;
    return !limitError() && draft.checkValidity();
  }

  function reportValidity() {
    if (draft.disabled) return true;
    if (limitError()) updateError();
    return draft.reportValidity();
  }

  let composing = false;
  draft.addEventListener('compositionstart', () => { composing = true; });
  draft.addEventListener('compositionend', () => {
    composing = false;
    if (HAS_DELIMITER.test(draft.value)) commit();
  });

  draft.addEventListener('input', (event) => {
    if (composing || event.isComposing) return;
    if (HAS_DELIMITER.test(draft.value)) {
      commit();
      return;
    }
    if (transientError) {
      transientError = '';
      updateError();
    }
  });

  draft.addEventListener('keydown', (event) => {
    if (
      event.key === 'Backspace' &&
      draft.value === '' &&
      api.tags.length &&
      !disabled &&
      !readOnly
    ) {
      event.preventDefault();
      removeAt(api.tags.length - 1);
      return;
    }
    if (event.key !== 'Enter') return;
    if (composing || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    commit();
  });

  // Do not commit on blur: committing during mousedown re-renders the chips
  // and can move a submit/upload control out from under the pointer, losing
  // the click. The draft stays pending until Enter, a delimiter, or submit.
  const form = source.form;
  if (form) {
    let controllers = formControllers.get(form);
    if (!controllers) {
      controllers = new Set();
      formControllers.set(form, controllers);
      form.addEventListener('submit', handleSubmit, true);
    }
    controllers.add(api);

    form.addEventListener('formdata', (event) => {
      const name = source.name;
      if (!name) return;
      const data = event.formData;
      data.delete(name);
      data.delete(`${name}[]`);
      if (source.disabled) return;
      if (!api.tags.length) {
        // Explicitly clear rather than omitting the field entirely.
        data.set(name, '');
        return;
      }
      for (const tag of api.tags) data.append(`${name}[]`, tag);
    });
  }

  render();
  updateError();
}

// Runs in the capture phase so pending drafts are committed before any other
// submit handler sees the event; invalid drafts block submission.
function handleSubmit(event) {
  const controllers = formControllers.get(event.currentTarget);
  if (!controllers) return;

  let valid = true;
  for (const controller of controllers) {
    if (!controller.commit()) valid = false;
  }
  if (valid) return;

  event.preventDefault();
  event.stopImmediatePropagation();
  for (const controller of controllers) {
    if (!controller.checkValidity()) {
      controller.reportValidity();
      break;
    }
  }
}
