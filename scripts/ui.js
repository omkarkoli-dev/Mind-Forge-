/**
 * MINDFORGE - UI helpers (toast, confirm, modal manager)
 * Loaded first. Replaces alert()/confirm() and gives every dialog the same keyboard behaviour:
 * focus moves in, Tab stays inside, Esc and a click on the backdrop close it, focus returns to the opener.
 */
(function (window, document) {
  'use strict';

  const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const openStack = []; // overlays, last = top-most

  function el(idOrEl) {
    return typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
  }

  /* ------------------------------- toast ------------------------------- */

  function region() {
    let r = document.getElementById('toastRegion');
    if (!r) {
      r = document.createElement('div');
      r.id = 'toastRegion';
      r.className = 'toast-region';
      r.setAttribute('role', 'status');
      r.setAttribute('aria-live', 'polite');
      document.body.appendChild(r);
    }
    return r;
  }

  function toast(message, options) {
    const opts = options || {};
    const type = ['info', 'success', 'warn', 'error'].includes(opts.type) ? opts.type : 'info';
    const duration = opts.duration != null ? opts.duration : type === 'error' || type === 'warn' ? 8000 : 4500;
    const node = document.createElement('div');
    node.className = 'toast toast-' + type;
    if (type === 'error') node.setAttribute('role', 'alert');

    const text = document.createElement('p');
    text.className = 'toast-text';
    text.textContent = String(message || '');
    node.appendChild(text);

    if (opts.actionLabel && typeof opts.onAction === 'function') {
      const act = document.createElement('button');
      act.type = 'button';
      act.className = 'toast-action';
      act.textContent = opts.actionLabel;
      act.addEventListener('click', () => { opts.onAction(); dismiss(); });
      node.appendChild(act);
    }

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', 'Dismiss message');
    close.textContent = '×';
    close.addEventListener('click', () => dismiss());
    node.appendChild(close);

    let timer = null;
    function dismiss() {
      clearTimeout(timer);
      node.classList.add('leaving');
      setTimeout(() => node.remove(), 180);
    }

    const r = region();
    r.appendChild(node);
    while (r.children.length > 4) r.firstElementChild.remove();
    if (duration > 0) timer = setTimeout(dismiss, duration);
    return { dismiss };
  }

  /* ------------------------------- modals ------------------------------- */

  function focusables(root) {
    return Array.prototype.filter.call(root.querySelectorAll(FOCUSABLE), (n) => n.offsetParent !== null || n === document.activeElement);
  }

  function openModal(idOrEl, options) {
    const overlay = el(idOrEl);
    if (!overlay) return;
    if (overlay.classList.contains('active')) return;
    const opts = options || {};
    overlay._uiOpener = document.activeElement;
    if (opts.onClose) overlay._uiOnClose = opts.onClose;
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    if (!overlay.hasAttribute('role')) overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    document.body.classList.add('modal-open');
    openStack.push(overlay);
    const dialog = overlay.querySelector('.modal-dialog, .modal-card') || overlay;
    const first = dialog.querySelector('[data-autofocus]') || focusables(dialog)[0] || dialog;
    if (first === dialog && !dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
    setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 30);
  }

  function closeModal(idOrEl) {
    const overlay = el(idOrEl);
    if (!overlay || !overlay.classList.contains('active')) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    const i = openStack.indexOf(overlay);
    if (i !== -1) openStack.splice(i, 1);
    if (!openStack.length) document.body.classList.remove('modal-open');
    const onClose = overlay._uiOnClose;
    overlay._uiOnClose = null;
    const opener = overlay._uiOpener;
    overlay._uiOpener = null;
    if (typeof onClose === 'function') {
      try { onClose(); } catch (e) { console.warn('[UI] modal onClose failed', e); }
    }
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
      try { opener.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  document.addEventListener('keydown', (e) => {
    const top = openStack[openStack.length - 1];
    if (!top) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (top.dataset.persistent === 'true') return;
      closeModal(top);
      return;
    }
    if (e.key === 'Tab') {
      const dialog = top.querySelector('.modal-dialog, .modal-card') || top;
      const list = focusables(dialog);
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        e.preventDefault(); first.focus();
      }
    }
  });

  document.addEventListener('mousedown', (e) => {
    const top = openStack[openStack.length - 1];
    if (top && e.target === top && top.dataset.persistent !== 'true') closeModal(top);
  });

  /* ------------------------------- confirm ------------------------------- */

  function confirmDialog(message, options) {
    const opts = options || {};
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.setAttribute('role', 'alertdialog');
      overlay.setAttribute('aria-labelledby', 'confirmTitle');
      overlay.setAttribute('aria-describedby', 'confirmText');
      const box = document.createElement('div');
      box.className = 'modal-dialog modal-small';
      const h = document.createElement('h2');
      h.id = 'confirmTitle';
      h.className = 'modal-title';
      h.textContent = opts.title || 'Are you sure?';
      const p = document.createElement('p');
      p.id = 'confirmText';
      p.className = 'modal-lead';
      p.textContent = String(message || '');
      const row = document.createElement('div');
      row.className = 'modal-actions';
      const no = document.createElement('button');
      no.type = 'button';
      no.className = 'btn btn-quiet';
      no.textContent = opts.cancelLabel || 'Cancel';
      const yes = document.createElement('button');
      yes.type = 'button';
      yes.className = 'btn ' + (opts.danger === false ? 'btn-primary' : 'btn-danger');
      yes.textContent = opts.confirmLabel || 'Confirm';
      yes.setAttribute('data-autofocus', '');
      row.appendChild(no);
      row.appendChild(yes);
      box.appendChild(h);
      box.appendChild(p);
      box.appendChild(row);
      overlay.appendChild(box);
      document.body.appendChild(overlay);

      let settled = false;
      function done(value) {
        if (settled) return;
        settled = true;
        closeModal(overlay);
        setTimeout(() => overlay.remove(), 50);
        resolve(value);
      }
      no.addEventListener('click', () => done(false));
      yes.addEventListener('click', () => done(true));
      openModal(overlay, { onClose: () => done(false) });
    });
  }

  /* ------------------------------- icons ------------------------------- */
  // Icons live in a sprite at the top of index.html: <symbol id="i-play"> ... </symbol>
  function setIcon(target, name) {
    const node = el(target);
    if (!node) return;
    node.textContent = '';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    node.appendChild(svg);
  }

  window.UI = { toast, confirm: confirmDialog, openModal, closeModal, setIcon };
})(window, document);
