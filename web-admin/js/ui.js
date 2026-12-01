/**
 * 轻量 UI 原语：Toast、弹窗、确认框、输入框、按钮 loading
 */
/* eslint-env browser */

import { $, esc } from './utils.js';

/* ================= Toast / Modal ================= */
let toastTimer = null;
function toast(msg, isErr = false) {
  const el = $('#toast');
  // 错误用 assertive 立即播报，普通提示用 polite 排队
  el.setAttribute('role', isErr ? 'alert' : 'status');
  el.setAttribute('aria-live', isErr ? 'assertive' : 'polite');
  el.textContent = msg;
  el.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.className = 'toast';
  }, 2400);
}
/* ================= 弹窗：语义 + 焦点管理 ================= */
let modalEscHandler = null;
let restoreFocusEl = null;

/** 取弹窗内可聚焦元素（排除禁用与不可见元素） */
function focusablesIn(scope) {
  return Array.from(
    scope.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

function openModal(html, options = {}) {
  restoreFocusEl = document.activeElement;
  const label = options.label || '对话框';
  const rootEl = $('#modal-root');
  rootEl.innerHTML = `<div class="modal-mask"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(label)}">${html}</div></div>`;
  const mask = $('.modal-mask', rootEl);
  const modal = $('.modal', rootEl);
  mask.addEventListener('click', (e) => {
    if (e.target === mask) closeModal();
  });

  // 焦点移入弹窗：优先第一个可聚焦元素，否则聚焦弹窗本身
  const first = focusablesIn(modal)[0];
  if (first) {
    first.focus({ preventScroll: true });
  } else {
    modal.setAttribute('tabindex', '-1');
    modal.focus({ preventScroll: true });
  }

  // Tab 在弹窗内循环，不逃逸到背后的页面
  modal.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const list = focusablesIn(modal);
    if (!list.length) return;
    const firstEl = list[0];
    const lastEl = list[list.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault();
      firstEl.focus();
    }
  });

  // 同一时间只保留一个 Esc 监听，关闭弹窗时移除，避免重复绑定
  if (modalEscHandler) document.removeEventListener('keydown', modalEscHandler);
  modalEscHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', modalEscHandler);
}
let activeDialogResolver = null; // 未决对话框的 resolve（ESC 取消时使用）

function closeModal() {
  if (modalEscHandler) {
    document.removeEventListener('keydown', modalEscHandler);
    modalEscHandler = null;
  }
  if (activeDialogResolver) {
    const resolver = activeDialogResolver;
    activeDialogResolver = null;
    resolver(false);
  }
  $('#modal-root').innerHTML = '';
  // 焦点还给触发弹窗的元素，键盘用户不会「迷路」
  if (restoreFocusEl && document.contains(restoreFocusEl) && typeof restoreFocusEl.focus === 'function') {
    restoreFocusEl.focus({ preventScroll: true });
  }
  restoreFocusEl = null;
}

/* ================= 交互增强工具 ================= */
// 按钮加载状态
function setBtnLoading(btn, isLoading) {
  if (!btn) return;
  if (isLoading) {
    btn.classList.add('loading');
    btn.disabled = true;
  } else {
    btn.classList.remove('loading');
    btn.disabled = false;
  }
}

// 字段错误提示
function showFieldError(input, msg) {
  input.classList.add('error');
  let err = input.parentElement.querySelector('.form-error');
  if (!err) {
    err = document.createElement('div');
    err.className = 'form-error';
    input.parentElement.appendChild(err);
  }
  err.textContent = msg;
}
function clearFieldError(input) {
  input.classList.remove('error');
  const err = input.parentElement.querySelector('.form-error');
  if (err) err.remove();
}

// 自定义确认对话框（替代原生 confirm，返回 Promise<boolean>）
function confirm(msg) {
  return new Promise((resolve) => {
    activeDialogResolver = resolve;
    openModal(`
      <div class="confirm-dialog">
        <div style="color:var(--text-2);font-size:14px;line-height:1.5;margin-bottom:22px">${esc(msg)}</div>
        <div class="dialog-actions">
          <button class="btn btn-cancel" data-act="cancel">取消</button>
          <button class="btn btn-confirm" data-act="ok">确定</button>
        </div>
      </div>`);
    const dlg = $('#modal-root .confirm-dialog');
    const finish = (ok) => {
      activeDialogResolver = null;
      resolve(ok);
      closeModal();
    };
    dlg.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(false));
    dlg.querySelector('[data-act="ok"]').addEventListener('click', () => finish(true));
  });
}

// 自定义提示输入对话框（替代原生 prompt，返回 Promise<string|null>）
function prompt(msg, defaultValue = '') {
  return new Promise((resolve) => {
    activeDialogResolver = resolve;
    openModal(`
      <div class="prompt-dialog">
        <div style="color:var(--text-2);font-size:14px;margin-bottom:14px">${esc(msg)}</div>
        <input type="text" id="prompt-input" value="${esc(defaultValue || '')}" style="width:100%;padding:10px 14px;border:1px solid var(--border-strong);border-radius:8px;font-size:14px;box-sizing:border-box">
        <div class="dialog-actions" style="margin-top:16px">
          <button class="btn btn-cancel" data-act="cancel">取消</button>
          <button class="btn btn-confirm" data-act="ok">确定</button>
        </div>
      </div>`);
    const dlg = $('#modal-root .prompt-dialog');
    const input = $('#prompt-input');
    input.focus();
    const finish = (ok, val) => {
      activeDialogResolver = null;
      resolve(ok ? val : null);
      closeModal();
    };
    dlg.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(false));
    dlg.querySelector('[data-act="ok"]').addEventListener('click', () => finish(true, input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true, input.value);
      if (e.key === 'Escape') finish(false);
    });
  });
}

/* ================= 光雾成功反馈（参考 LeiBox transfer-glow） ================= */
let glowTimer = null;
let glowHideTimer = null;
function hideGlow() {
  const card = $('#glow-root .glow-toast');
  if (!card) return;
  card.classList.add('out');
  glowHideTimer = setTimeout(() => {
    const root = $('#glow-root');
    if (root) root.innerHTML = '';
  }, 300);
}
function successGlow(title, detail = '') {
  let root = $('#glow-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'glow-root';
    document.body.appendChild(root);
  }
  root.innerHTML = `
    <div class="glow-toast" role="status" aria-live="polite">
      <div class="glow-icon-wrap" aria-hidden="true">
        <span class="glow-halo"></span>
        <span class="glow-spark s1"></span>
        <span class="glow-spark s2"></span>
        <span class="glow-spark s3"></span>
        <span class="icon icon-check-circle glow-icon"></span>
      </div>
      <div class="glow-title">${esc(title)}</div>
      ${detail ? `<div class="glow-detail">${esc(detail)}</div>` : ''}
    </div>`;
  clearTimeout(glowTimer);
  clearTimeout(glowHideTimer);
  glowTimer = setTimeout(hideGlow, 2800);
  $('.glow-toast', root).addEventListener('click', hideGlow);
}

export { toast, openModal, closeModal, confirm, prompt, setBtnLoading, showFieldError, clearFieldError, successGlow };
