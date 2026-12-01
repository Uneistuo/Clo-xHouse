/**
 * 应用外壳：登录 / 店铺初始化 / 侧边栏与内容区
 */
/* eslint-env browser */

import { $, $$, esc } from './utils.js';
import { NAV_ITEMS } from './config.js';
import { token, admin, ensurePlatformFlag, clearAuth, saveAuth, api } from './store.js';
import { toast, setBtnLoading, confirm, openModal, closeModal } from './ui.js';
import { applySidebarCollapsed, readSidebarCollapsed, applyTheme, toggleSidebar } from './theme.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderGoods } from './pages/goods.js';
import { renderBilling } from './pages/billing.js';
import { renderOrders } from './pages/orders.js';
import { renderCustomers } from './pages/customers.js';
import { renderStore } from './pages/shop.js';
import { renderPlatform } from './pages/platform.js';

function render() {
  const root = $('#app');
  root.classList.add('page-fade');
  const authMode = !token || !admin || !admin.storeId;
  document.body.classList.toggle('auth-mode', authMode);
  if (!token || !admin) {
    renderAuth(root);
    root.classList.remove('page-fade');
    return;
  }
  if (!admin.storeId) {
    renderSetup(root);
    root.classList.remove('page-fade');
    return;
  }
  // 先探测平台管理员身份（缓存），再渲染主导航
  ensurePlatformFlag().then(() => {
    renderMain(root);
    root.classList.remove('page-fade');
  });
}

window.addEventListener('hashchange', () => {
  if (token && admin && admin.storeId) render();
});

const PAGE_LABELS = {
  '#/dashboard': '首页',
  '#/goods': '商品管理',
  '#/billing': '开单',
  '#/orders': '订单管理',
  '#/customers': '会员管理',
  '#/store': '店铺管理',
  '#/platform': '平台管理'
};

function breadcrumbHtml(cur) {
  const label = PAGE_LABELS[cur] || '首页';
  if (cur === '#/dashboard') return `<span aria-current="page">${esc(label)}</span>`;
  return `<a href="#/dashboard">首页</a><span class="crumb-sep" aria-hidden="true">/</span><span aria-current="page">${esc(label)}</span>`;
}

/* ================= 登录 / 注册 ================= */
function renderAuth(root) {
  let mode = 'login';
  const draw = () => {
    const isLogin = mode === 'login';
    root.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-card">
          <h1>裁间</h1>
          <div class="sub">${isLogin ? '工作台 · 网页版' : '注册账号'}</div>
          <form id="auth-form">
            ${
              isLogin
                ? '<label class="field"><span class="lbl">账号</span><input name="username" placeholder="请输入账号或手机号" autocomplete="username" required></label>'
                : `<label class="field"><span class="lbl">手机号</span><input name="phone" type="tel" maxlength="11" placeholder="11 位手机号" pattern="1[3-9][0-9]{9}" required></label>
            <label class="field"><span class="lbl">账号昵称</span><input name="nickname" maxlength="20" placeholder="汉字或英文开头，2-20 位" pattern="[\\u4e00-\\u9fa5A-Za-z][\\u4e00-\\u9fa5A-Za-z0-9]{1,19}" required></label>`
            }
            <label class="field"><span class="lbl">密码</span>
              <div class="field-pw">
                <input name="password" id="auth-password" type="password" placeholder="6-32 位" autocomplete="current-password" required>
                <button class="pw-toggle" type="button" id="pw-toggle" aria-label="显示密码" aria-pressed="false">
                  <span class="icon icon-eye" aria-hidden="true"></span>
                </button>
              </div>
              <div class="caps-hint" id="caps-hint" hidden>大写锁定已开启</div>
            </label>
            <button class="btn" type="submit">${isLogin ? '登录' : '注册'}</button>
          </form>
          <div class="auth-switch">
            ${isLogin ? '还没有账号？<a id="mode-link">立即注册</a>' : '已有账号？<a id="mode-link">返回登录</a>'}
          </div>
          <div class="auth-foot">
            <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">湘ICP备2026059251号-1</a>
          </div>
        </div>
      </div>`;
    $('#mode-link').addEventListener('click', () => {
      mode = isLogin ? 'register' : 'login';
      draw();
    });
    // 密码显隐 + Caps Lock 提示
    const pwInput = $('#auth-password');
    const pwToggle = $('#pw-toggle');
    const capsHint = $('#caps-hint');
    if (pwToggle && pwInput) {
      pwToggle.addEventListener('click', () => {
        const show = pwInput.type === 'password';
        pwInput.type = show ? 'text' : 'password';
        pwToggle.setAttribute('aria-pressed', String(show));
        pwToggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
        pwToggle.querySelector('.icon').className = 'icon ' + (show ? 'icon-eye-off' : 'icon-eye');
        pwInput.focus({ preventScroll: true });
      });
      const checkCaps = (e) => {
        if (capsHint && typeof e.getModifierState === 'function') {
          capsHint.hidden = !e.getModifierState('CapsLock');
        }
      };
      pwInput.addEventListener('keydown', checkCaps);
      pwInput.addEventListener('keyup', checkCaps);
      pwInput.addEventListener('blur', () => {
        if (capsHint) capsHint.hidden = true;
      });
    }
    $('#auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const btn = $('button[type=submit]', e.target);
      setBtnLoading(btn, true);
      try {
        const data = await api('/api/auth/' + (isLogin ? 'login' : 'register'), {
          method: 'POST',
          data: isLogin
            ? { username: fd.get('username').trim(), password: fd.get('password') }
            : { phone: fd.get('phone').trim(), nickname: fd.get('nickname').trim(), password: fd.get('password') }
        });
        saveAuth(data.token, data.admin);
        toast(isLogin ? '登录成功' : `注册成功，登录账号 ${data.admin.username}`);
        location.hash = data.admin.storeId ? '#/dashboard' : '#/setup';
        render();
      } catch (e) {
        /* toast 已在 api 中统一弹出 */
      }
      setBtnLoading(btn, false);
    });
  };
  draw();
}

/* ================= 店铺初始化（创建 / 绑定） ================= */
function renderSetup(root) {
  const draw = () => {
    root.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-card">
          <h1>加入店铺</h1>
          <div class="sub">注册成功，创建店铺或使用店铺码加入</div>
          <form id="create-form">
            <label class="field"><span class="lbl">创建新店铺</span><input name="storeName" placeholder="店铺名称（最多 30 字）" maxlength="30" required></label>
            <button class="btn" type="submit">创建店铺</button>
          </form>
          <hr style="border:none;border-top:1px dashed var(--divider);margin:22px 0">
          <form id="bind-form">
            <label class="field"><span class="lbl">使用店铺码加入</span><input name="code" placeholder="8 位店铺码" maxlength="8" required></label>
            <button class="btn ghost" type="submit">加入店铺</button>
          </form>
          <div class="auth-switch"><a id="logout-link">退出登录</a></div>
          <div class="auth-foot">
            <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">湘ICP备2026059251号-1</a>
          </div>
        </div>
      </div>`;
    $('#logout-link').addEventListener('click', () => {
      clearAuth();
      render();
    });
    $('#create-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = new FormData(e.target).get('storeName').trim();
      try {
        const data = await api('/api/store/create', { method: 'POST', data: { storeName: name } });
        saveAuth(data.token, data.admin);
        toast('店铺创建成功');
        location.hash = '#/dashboard';
        render();
      } catch (e2) {}
    });
    $('#bind-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = new FormData(e.target).get('code').trim();
      try {
        const data = await api('/api/store/bind', { method: 'POST', data: { code } });
        saveAuth(data.token, data.admin);
        toast('已加入店铺');
        location.hash = '#/dashboard';
        render();
      } catch (e2) {}
    });
  };
  draw();
}

/* ================= 侧边栏店铺便签（切换店铺 + 退出登录） ================= */
let storesCache = null;
let noteDocBound = false;

async function loadStores(force) {
  if (storesCache && !force) return storesCache;
  try {
    storesCache = await api('/api/store/info');
  } catch (e) {
    storesCache = null;
  }
  return storesCache;
}

function closeStorePanel() {
  const body = $('#store-panel-body');
  const btn = $('#btn-store-note');
  const panel = $('#store-panel');
  if (!body || body.hidden) return;
  body.hidden = true;
  if (panel) panel.classList.remove('is-open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function renderStoreList(data) {
  const list = $('#store-list');
  if (!list) return;
  const stores = (data && data.myStores) || [];
  if (!data) {
    list.innerHTML = '<div class="store-note-empty">店铺信息加载失败</div>';
    return;
  }
  if (!stores.length) {
    list.innerHTML = '<div class="store-note-empty">没有可切换的店铺</div>';
    return;
  }
  const curId = data.store && data.store.id;
  list.innerHTML = stores
    .map((s) => {
      const active = s.id === curId;
      return `<button class="store-option${active ? ' is-active' : ''}" type="button" data-store="${s.id}"
        ${active ? 'aria-current="true"' : ''}>
        <span class="store-option-dot" aria-hidden="true"></span>
        <span class="store-option-name">${esc(s.name)}</span>
        ${active ? '<span class="store-option-tag">当前</span>' : ''}
      </button>`;
    })
    .join('');

  list.querySelectorAll('[data-store]').forEach((el) => {
    el.addEventListener('click', async () => {
      const id = Number(el.dataset.store);
      if (id === curId) {
        closeStorePanel();
        return;
      }
      try {
        const r = await api('/api/store/switch', { method: 'POST', data: { storeId: id } });
        saveAuth(r.token, r.admin);
        storesCache = null;
        closeStorePanel();
        toast('已切换到「' + (r.admin && r.admin.storeName ? r.admin.storeName : '新店铺') + '」');
        render();
      } catch (e) {
        /* 错误提示由 api 统一 toast */
      }
    });
  });
}

async function openStorePanel() {
  const body = $('#store-panel-body');
  const btn = $('#btn-store-note');
  const panel = $('#store-panel');
  if (!body || !btn) return;
  body.hidden = false;
  if (panel) panel.classList.add('is-open');
  btn.setAttribute('aria-expanded', 'true');
  renderStoreList(await loadStores());
}

function initSidebarNote() {
  const btn = $('#btn-store-note');
  const body = $('#store-panel-body');
  if (!btn || !body) return;

  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    // 折叠态：先展开侧栏，再就地打开店铺列表（窄栏放不下列表）
    const layout = $('.layout');
    if (layout && layout.classList.contains('sidebar-collapsed')) {
      toggleSidebar();
      await openStorePanel();
      return;
    }
    if (body.hidden) await openStorePanel();
    else closeStorePanel();
  });

  body.addEventListener('click', (e) => e.stopPropagation());

  // 收起侧栏时先关掉便签，否则窄栏里会剩一个 48px 宽的浮层
  const collapseBtn = $('#btn-sidebar-toggle');
  if (collapseBtn) collapseBtn.addEventListener('click', () => closeStorePanel());

  const logoutBtn = $('#btn-logout');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      closeStorePanel();
      if (!(await confirm('退出后需要重新输入账号密码，确定退出登录？'))) return;
      clearAuth();
      storesCache = null;
      location.hash = '';
      render();
    });
  }

  // 修改密码：成功后后端会作废旧 Token，这里直接换用返回的新 Token
  const pwdBtn = $('#btn-change-pwd');
  if (pwdBtn) {
    pwdBtn.addEventListener('click', () => {
      closeStorePanel();
      openModal(
        `
        <h3>修改密码</h3>
        <label class="field"><span class="lbl">原密码</span><input type="password" id="pwd-old" autocomplete="current-password"></label>
        <label class="field"><span class="lbl">新密码</span><input type="password" id="pwd-new" placeholder="6-32 位" autocomplete="new-password"></label>
        <label class="field"><span class="lbl">确认新密码</span><input type="password" id="pwd-confirm" autocomplete="new-password"></label>
        <div class="modal-actions">
          <button class="btn ghost" id="pwd-cancel" type="button">取消</button>
          <button class="btn" id="pwd-save" type="button">保存</button>
        </div>`,
        { label: '修改密码' }
      );
      $('#pwd-cancel').addEventListener('click', closeModal);
      $('#pwd-save').addEventListener('click', async () => {
        const oldP = $('#pwd-old').value;
        const newP = $('#pwd-new').value;
        const conf = $('#pwd-confirm').value;
        if (!oldP || !newP) return toast('请填写原密码和新密码', true);
        if (newP !== conf) return toast('两次输入的新密码不一致', true);
        const saveBtn = $('#pwd-save');
        setBtnLoading(saveBtn, true);
        try {
          const r = await api('/api/auth/password', {
            method: 'POST',
            data: { oldPassword: oldP, newPassword: newP }
          });
          saveAuth(r.token, r.admin);
          closeModal();
          toast('密码已修改，其他设备需重新登录');
        } catch (e) {
          /* 错误由 api 统一 toast */
        }
        setBtnLoading(saveBtn, false);
      });
    });
  }

  // 文档级监听只绑定一次（render 会重建 DOM，重复绑定会泄漏）
  if (noteDocBound) return;
  noteDocBound = true;
  document.addEventListener('click', (e) => {
    const foot = document.querySelector('.side-foot');
    // 点侧栏底部区域（主题 / 折叠 / 店铺卡片）不算「点外部」
    if (!foot || (e.target instanceof Element && foot.contains(e.target))) return;
    closeStorePanel();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const b = $('#store-panel-body');
    if (b && !b.hidden) {
      closeStorePanel();
      const card = $('#btn-store-note');
      if (card) card.focus();
    }
  });
}

/* ================= 主框架（侧边栏 + 内容区） ================= */
function renderMain(root) {
  const items = NAV_ITEMS.filter((n) => !n.platformOnly || admin.isPlatform);
  const cur = items.some((n) => n.hash === location.hash) ? location.hash : '#/dashboard';
  if (location.hash !== cur) location.hash = cur;
  const groups = [];
  items.forEach((n) => {
    let g = groups.find((x) => x.name === n.group);
    if (!g) {
      g = { name: n.group, items: [] };
      groups.push(g);
    }
    g.items.push(n);
  });
  root.innerHTML = `
    <div class="layout">
      <aside class="sidebar">
        <div class="side-head">
          <a class="brand" href="#/dashboard" aria-label="裁间工作台">
            <span class="brand-logo" aria-hidden="true">裁</span>
            <span class="brand-text">裁间工作台</span>
          </a>
        </div>
        <nav aria-label="主导航">
          ${groups
            .map(
              (g) => `
            <div class="nav-group">
              <div class="nav-group-title">${esc(g.name)}</div>
              ${g.items
                .map(
                  (n) =>
                    `<a href="${n.hash}" class="${n.hash === cur ? 'active' : ''}" title="${esc(n.label)}"${
                      n.hash === cur ? ' aria-current="page"' : ''
                    }><span class="icon ${n.icon}" aria-hidden="true"></span><span class="nav-label">${esc(n.label)}</span></a>`
                )
                .join('')}
            </div>`
            )
            .join('')}
        </nav>
        <div class="side-foot">
          <div class="store-panel" id="store-panel">
            <button class="user-card" id="btn-store-note" type="button" aria-expanded="false" aria-controls="store-panel-body">
              <span class="user-avatar" aria-hidden="true">${esc((admin.storeName || '裁').slice(0, 1))}</span>
              <span class="user-meta">
                <strong>${esc(admin.storeName || '我的店铺')}</strong>
                <small>${esc(admin.username)} · ${admin.role === 'owner' ? '店主' : '员工'}</small>
              </span>
              <span class="icon icon-chevron-down user-caret" aria-hidden="true"></span>
            </button>
            <div class="store-panel-body" id="store-panel-body" hidden>
              <div class="store-list" id="store-list">
                <div class="store-note-loading">加载中…</div>
              </div>
              <div class="store-note-sep" role="presentation"></div>
              <button class="store-note-item" id="btn-change-pwd" type="button">
                <span class="icon icon-lock" aria-hidden="true"></span><span>修改密码</span>
              </button>
              <button class="store-note-item is-danger" id="btn-logout" type="button">
                <span class="icon icon-log-out" aria-hidden="true"></span><span>退出登录</span>
              </button>
            </div>
          </div>
          <div class="foot-bar">
            <div class="theme-switch" role="group" aria-label="外观模式">
              <button class="theme-opt" type="button" data-theme-set="light" aria-pressed="false">
                <span class="icon icon-sun" aria-hidden="true"></span><span class="theme-opt-label">浅色</span>
              </button>
              <button class="theme-opt" type="button" data-theme-set="dark" aria-pressed="false">
                <span class="icon icon-moon" aria-hidden="true"></span><span class="theme-opt-label">深色</span>
              </button>
            </div>
            <button class="theme-single" data-theme-toggle type="button" aria-label="切换深浅色" title="切换深浅色">
              <span class="icon icon-moon" aria-hidden="true"></span>
            </button>
            <button class="side-collapse" id="btn-sidebar-toggle" type="button" aria-expanded="true" aria-label="收起侧边栏" title="收起侧边栏">
              <span class="icon icon-panel-left" aria-hidden="true"></span>
            </button>
          </div>
        </div>
      </aside>
      <main class="main" id="main" tabindex="-1">
        <nav class="breadcrumb" aria-label="面包屑导航">${breadcrumbHtml(cur)}</nav>
        <div id="view"></div>
      </main>
    </div>`;
  applySidebarCollapsed(readSidebarCollapsed());
  applyTheme(document.documentElement.getAttribute('data-theme'), false);
  initSidebarNote();
  const view = $('#view');
  if (cur === '#/dashboard') renderDashboard(view);
  else if (cur === '#/goods') renderGoods(view);
  else if (cur === '#/billing') renderBilling(view);
  else if (cur === '#/orders') renderOrders(view);
  else if (cur === '#/customers') renderCustomers(view);
  else if (cur === '#/store') renderStore(view);
  else if (cur === '#/platform') renderPlatform(view);

  // 路由切换后：焦点移入主内容、滚动回顶，键盘与读屏用户不会丢失上下文
  const mainEl = document.getElementById('main');
  if (mainEl) {
    window.scrollTo({ top: 0 });
    mainEl.focus({ preventScroll: true });
  }
}

export { render, renderAuth, renderSetup, renderMain };
