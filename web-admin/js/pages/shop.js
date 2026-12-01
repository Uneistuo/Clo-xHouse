/** 店铺管理 */
/* eslint-env browser */
import { $, $$, esc, fixImg, firstImg, debounce } from '../utils.js';
import { toast, openModal, closeModal, confirm, prompt, setBtnLoading } from '../ui.js';
import { api, admin, token, saveAuth, clearAuth } from '../store.js';
import { STATUS, STATUS_CLASS } from '../config.js';
import { requestRender } from '../bus.js';

/* ================= 店铺管理 ================= */
async function renderStore(view) {
  view.innerHTML = `<div class="page-title">店铺管理</div><div class="skeleton-block" role="status" aria-label="加载中"></div>`;
  let d;
  try {
    d = await api('/api/store/info');
  } catch (e) {
    return;
  }
  const s = d.store;
  const isOwner = d.role === 'owner';
  const storeCount = (d.myStores || []).length;
  // 只有一个店铺时没有可切换目标；达到上限时不能再新建 —— 两种情况都不显示按钮
  const showSwitch = storeCount > 1;
  const showCreate = !!d.canCreateStore;

  view.innerHTML = `
    <div class="page-title">店铺管理</div>
    <div class="card">
      <div class="store-head">
        <div class="store-head-info">
          <b style="font-size:17px">${esc(s ? s.name : '未绑定店铺')}</b>
          <div class="muted" style="margin-top:4px">我的身份：${isOwner ? '店主' : '员工'}　${d.billingEnabled ? `开单授权至 ${esc(d.billingExpireAt)}` : '<span style="color:var(--warning-ink)">开单功能未授权</span>'}</div>
        </div>
        ${
          showSwitch || showCreate
            ? `<div class="store-head-actions">
          ${showSwitch ? '<button class="btn small ghost" id="btn-switch-store" type="button">切换店铺</button>' : ''}
          ${showCreate ? '<button class="btn small" id="btn-create-store" type="button">新建店铺</button>' : ''}
        </div>`
            : ''
        }
      </div>
    </div>

    <div class="card">
      <b>店铺码（员工凭此码加入）</b>
      <div style="font-size:26px;letter-spacing:6px;color:var(--primary-dark);font-weight:700;margin:10px 0">${esc(s ? s.bind_code : '-')}</div>
      ${isOwner ? '<button class="btn small light" id="btn-code">重置店铺码</button>' : ''}
    </div>

    ${
      d.myStores && d.myStores.length > 0
        ? `
      <div class="card">
        <b>我的店铺（${d.myStores.length}/${d.storeLimit}）</b>
        <table style="margin-top:8px"><tbody>
          ${d.myStores
            .map(
              (ms) => `<tr>
            <td>${esc(ms.name)}${s && ms.id === s.id ? ' <span class="badge on">当前</span>' : ''}</td>
            <td class="muted">创建于 ${esc(ms.created_at)}</td>
            <td class="t-right">${s && ms.id !== s.id ? `<button class="btn small ghost" data-switch="${ms.id}">切换到此店</button>` : ''}</td>
          </tr>`
            )
            .join('')}
        </tbody></table>
      </div>`
        : ''
    }

    <div class="card">
      <b>店铺成员</b>
      <table style="margin-top:8px">
        <thead><tr><th>账号</th><th>角色</th><th>加入时间</th>${isOwner ? '<th class="t-right">操作</th>' : ''}</tr></thead>
        <tbody>
          ${(d.members || [])
            .map(
              (m) => `<tr>
            <td>${esc(m.username)}</td>
            <td>${m.role === 'owner' ? '店主' : '员工'}</td>
            <td class="muted">${esc(m.created_at)}</td>
            ${isOwner ? `<td class="t-right">${m.role === 'owner' ? '' : `<button class="btn small danger" data-remove="${m.id}" data-name="${esc(m.username)}">移除</button>`}</td>` : ''}
          </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>

    ${!isOwner ? '<button class="btn danger" id="btn-unbind">退出当前店铺</button>' : ''}`;

  if ($('#btn-code'))
    $('#btn-code').addEventListener('click', async () => {
      if (!(await confirm('重置后旧店铺码立即失效，确定重置？'))) return;
      try {
        const r = await api('/api/store/code', { method: 'POST' });
        toast('新店铺码：' + r.bindCode);
        renderStore(view);
      } catch (e) {}
    });

  // 新建店铺（达到上限时按钮不渲染，后端仍会二次校验）
  if ($('#btn-create-store'))
    $('#btn-create-store').addEventListener('click', async () => {
      const name = (await prompt('输入新店铺名称（最多 30 字，全库不可重名）')) || '';
      const storeName = name.trim();
      if (!storeName) return;
      try {
        const r = await api('/api/store/create', { method: 'POST', data: { storeName } });
        saveAuth(r.token, r.admin);
        toast('店铺已创建并切换');
        requestRender();
      } catch (e) {
        /* 错误已由 api 统一 toast */
      }
    });

  // 切换店铺：弹窗选择，复用 /api/store/switch
  if ($('#btn-switch-store'))
    $('#btn-switch-store').addEventListener('click', () => {
      const stores = d.myStores || [];
      if (stores.length <= 1) {
        toast('当前只有一个店铺');
        return;
      }
      openModal(
        `
        <h3>切换店铺</h3>
        <div class="store-picker">
          ${stores
            .map((ms) => {
              const active = ms.id === s.id;
              return `<button class="store-picker-item${active ? ' is-active' : ''}" type="button" data-pick="${ms.id}"${
                active ? ' disabled aria-current="true"' : ''
              }>
                <span class="store-picker-name">${esc(ms.name)}</span>
                ${active ? '<span class="badge on">当前</span>' : '<span class="icon icon-chevron-right" aria-hidden="true"></span>'}
              </button>`;
            })
            .join('')}
        </div>
        <div class="modal-actions"><button class="btn ghost" id="picker-cancel" type="button">取消</button></div>`,
        { label: '切换店铺' }
      );
      $$('[data-pick]').forEach((b) =>
        b.addEventListener('click', async () => {
          const id = Number(b.dataset.pick);
          if (id === s.id) return;
          try {
            const r = await api('/api/store/switch', { method: 'POST', data: { storeId: id } });
            saveAuth(r.token, r.admin);
            closeModal();
            toast('已切换店铺');
            requestRender();
          } catch (e) {}
        })
      );
      $('#picker-cancel').addEventListener('click', closeModal);
    });
  $$('[data-switch]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await confirm('切换店铺后，商品与订单数据将切换为新店铺的数据，确定？'))) return;
      try {
        const r = await api('/api/store/switch', { method: 'POST', data: { storeId: Number(b.dataset.switch) } });
        saveAuth(r.token, r.admin);
        toast('已切换店铺');
        requestRender();
      } catch (e) {}
    })
  );
  $$('[data-remove]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await confirm(`确定将成员【${b.dataset.name}】移出店铺？`))) return;
      try {
        await api('/api/store/member/remove', { method: 'POST', data: { memberId: Number(b.dataset.remove) } });
        toast('已移除');
        renderStore(view);
      } catch (e) {}
    })
  );
  if ($('#btn-unbind'))
    $('#btn-unbind').addEventListener('click', async () => {
      if (!(await confirm('退出后将无法访问该店铺的商品与订单，确定退出？'))) return;
      try {
        const r = await api('/api/store/unbind', { method: 'POST' });
        saveAuth(r.token, r.admin);
        toast('已退出店铺');
        location.hash = '#/setup';
        requestRender();
      } catch (e) {}
    });
}

export { renderStore };
