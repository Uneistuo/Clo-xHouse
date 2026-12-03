// 进货交易列表：供货方 / 采购方切换 + 状态筛选 + 分页
const { request } = require('../../utils/api');
const {
  fmtMoney,
  PURCHASE_STATUS_TEXT,
  PURCHASE_STATUS_CLASS,
  PURCHASE_PAYMENT_TEXT,
  PURCHASE_PAYMENT_CLASS
} = require('../../utils/util');

const PAGE_SIZE = 20;
const segDragMixin = require('../../behaviors/seg-drag');
const STATUS_TABS = [
  { key: '', text: '全部' },
  { key: 'awaiting_buyer', text: '待确认' },
  { key: 'confirmed', text: '待发货' },
  { key: 'shipped', text: '已发货' },
  { key: 'received', text: '待结款' },
  { key: 'completed', text: '已完成' }
];

Page({
  ...segDragMixin,
  data: {
    ...segDragMixin.data,
    role: 'supplier',
    roleTabs: [
      { key: 'supplier', text: '我供货的' },
      { key: 'buyer', text: '我采购的' }
    ],
    statusTabs: STATUS_TABS,
    roleIndex: 0,
    statusIndex: 0,
    statusKey: '',
    list: [],
    page: 1,
    hasMore: false,
    loading: false,
    loaded: false
  },

  onLoad(options) {
    const role = options && options.role === 'buyer' ? 'buyer' : 'supplier';
    this.setData({
      role,
      roleIndex: this.data.roleTabs.findIndex((t) => t.key === role)
    });
    wx.setNavigationBarTitle({ title: role === 'buyer' ? '我的采购' : '我的供货' });
  },

  onShow() {
    if (!getApp().checkLogin()) return;
    this.load(true);
  },

  switchRole(e) {
    const role = e.currentTarget.dataset.role;
    if (role === this.data.role) return;
    this.setData({
      role,
      roleIndex: this.data.roleTabs.findIndex((t) => t.key === role),
      list: [],
      loaded: false,
      statusKey: '',
      statusIndex: 0
    });
    wx.setNavigationBarTitle({ title: role === 'buyer' ? '我的采购' : '我的供货' });
    this.load(true);
  },

  switchStatus(e) {
    const key = e.currentTarget.dataset.key;
    if (key === this.data.statusKey) return;
    this.setData({
      statusKey: key,
      statusIndex: this.data.statusTabs.findIndex((t) => t.key === key)
    });
    this.load(true);
  },

  async load(reset = false) {
    if (this.data.loading && !reset) return;
    const page = reset ? 1 : this.data.page + 1;
    const seq = (this._seq = (this._seq || 0) + 1);
    if (reset) this.setData({ loading: true });
    try {
      const data = await request({
        url: '/api/purchase-trades',
        data: { role: this.data.role, status: this.data.statusKey, page, pageSize: PAGE_SIZE }
      });
      if (seq !== this._seq) return;
      const role = this.data.role;
      const list = (data.list || []).map((t) => ({
        ...t,
        amountText: fmtMoney(t.amountDue),
        statusText: PURCHASE_STATUS_TEXT[t.tradeStatus] || t.tradeStatus,
        statusClass: PURCHASE_STATUS_CLASS[t.tradeStatus] || 'tag-gray',
        paymentText: PURCHASE_PAYMENT_TEXT[t.paymentStatus] || t.paymentStatus,
        paymentClass: PURCHASE_PAYMENT_CLASS[t.paymentStatus] || 'tag-gray',
        counterpart: role === 'supplier' ? t.buyerPhone || '' : t.supplierName || ''
      }));
      const merged = reset ? list : this.data.list.concat(list);
      this.setData({
        list: merged,
        page,
        hasMore: list.length >= PAGE_SIZE,
        loading: false,
        loaded: true
      });
    } catch (e) {
      if (seq === this._seq) this.setData({ loading: false, loaded: true });
    }
  },

  onReachBottom() {
    if (this.data.hasMore) this.load(false);
  },

  onPullDownRefresh() {
    this.load(true).finally(() => wx.stopPullDownRefresh());
  },

  goDetail(e) {
    wx.navigateTo({ url: `/pages/purchase-detail/purchase-detail?id=${e.currentTarget.dataset.id}` });
  },

  goBilling() {
    try {
      wx.setStorageSync('billing_purchase_mode', 1);
    } catch (e) {}
    wx.switchTab({ url: '/pages/billing/billing' });
  }
});
