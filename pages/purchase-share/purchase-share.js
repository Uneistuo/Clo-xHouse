// 进货分享落地页：匿名预览 -> 手机号匹配 -> 登录/注册 -> 选择店铺 -> 去确认导入
const { request, getToken } = require('../../utils/api');
const { fmtMoney } = require('../../utils/util');
const { toast } = require('../../utils/dialog');

Page({
  data: {
    token: '',
    loading: true,
    error: '',
    step: 'preview', // preview / phone / login / register / store
    submitting: false,

    preview: null,
    amountDueText: '0.00',

    phone: '',
    phoneHint: '',
    hasAccount: false,

    loginUsername: '',
    loginPassword: '',
    showLoginPassword: false,

    regNickname: '',
    regPassword: '',
    regConfirm: '',
    showRegPassword: false,

    tradeId: 0,
    trade: null,
    myStores: [],
    currentStoreId: 0,
    selectedStoreIndex: 0,
    hasStore: false,
    storeName: ''
  },

  onLoad(options) {
    const token = String((options && options.token) || '').trim();
    if (!token) {
      this.setData({ loading: false, error: '分享链接无效' });
      return;
    }
    this.setData({ token });
    this.loadPreview();
  },

  async loadPreview() {
    this.setData({ loading: true, error: '' });
    try {
      const data = await request({ url: `/api/purchase-share/${this.data.token}` });
      this.setData({
        preview: data,
        amountDueText: fmtMoney(data.amountDue),
        loading: false,
        step: 'phone'
      });
      // 已登录用户：尝试直接核对账号手机号，成功则跳过输入手机号
      if (getToken()) this.autoClaim();
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '分享链接无效或已过期' });
    }
  },

  async autoClaim() {
    try {
      const data = await request({
        url: `/api/purchase-share/${this.data.token}/claim`,
        method: 'POST',
        silent: true
      });
      this.applyClaim(data);
    } catch (e) {
      // 未登录/手机号不匹配：保持手机号输入步骤
    }
  },

  onPhoneInput(e) {
    this.setData({
      phone: String(e.detail.value || '')
        .replace(/\D/g, '')
        .slice(0, 11),
      phoneHint: ''
    });
  },

  async submitPhone() {
    if (this.data.submitting) return;
    const phone = this.data.phone.trim();
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      toast('请输入正确的 11 位手机号', 'none');
      return;
    }
    this.setData({ submitting: true });
    try {
      const data = await request({
        url: `/api/purchase-share/${this.data.token}/match-phone`,
        method: 'POST',
        data: { phone }
      });
      if (!data.matched) {
        this.setData({ phoneHint: data.hint || '手机号与订单不一致' });
        return;
      }
      this.setData({
        hasAccount: !!data.hasAccount,
        loginUsername: phone,
        step: data.hasAccount ? 'login' : 'register'
      });
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ submitting: false });
    }
  },

  // ===== 已有账号：登录 =====
  onLoginUsernameInput(e) {
    this.setData({ loginUsername: e.detail.value });
  },
  onLoginPasswordInput(e) {
    this.setData({ loginPassword: e.detail.value });
  },
  toggleLoginPassword() {
    this.setData({ showLoginPassword: !this.data.showLoginPassword });
  },
  async handleLogin() {
    if (this.data.submitting) return;
    const username = this.data.loginUsername.trim();
    const password = this.data.loginPassword;
    if (!username || !password) {
      toast('请输入账号和密码', 'none');
      return;
    }
    this.setData({ submitting: true });
    try {
      const data = await request({
        url: '/api/auth/login',
        method: 'POST',
        data: { username, password }
      });
      wx.setStorageSync('token', data.token);
      wx.setStorageSync('adminInfo', data.admin);
      await this.claim();
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ submitting: false });
    }
  },

  // ===== 新账号：注册（手机号由服务端从分享记录锁定） =====
  onRegNicknameInput(e) {
    this.setData({ regNickname: e.detail.value });
  },
  onRegPasswordInput(e) {
    this.setData({ regPassword: e.detail.value });
  },
  onRegConfirmInput(e) {
    this.setData({ regConfirm: e.detail.value });
  },
  toggleRegPassword() {
    this.setData({ showRegPassword: !this.data.showRegPassword });
  },
  async handleRegister() {
    if (this.data.submitting) return;
    const nickname = this.data.regNickname.trim();
    const password = this.data.regPassword;
    if (!nickname) {
      toast('请填写昵称', 'none');
      return;
    }
    if (!/^[\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9]{1,19}$/.test(nickname)) {
      toast('昵称需为 2-20 位，以汉字或英文开头', 'none');
      return;
    }
    if (password.length < 6 || password.length > 32) {
      toast('密码长度需为 6-32 位', 'none');
      return;
    }
    if (password !== this.data.regConfirm) {
      toast('两次输入的密码不一致', 'none');
      return;
    }
    this.setData({ submitting: true });
    try {
      const data = await request({
        url: `/api/purchase-share/${this.data.token}/register`,
        method: 'POST',
        data: { nickname, password }
      });
      wx.setStorageSync('token', data.token);
      wx.setStorageSync('adminInfo', data.admin);
      await this.claim();
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ submitting: false });
    }
  },

  /** 登录后核对账号手机号并读取交易与店铺信息 */
  async claim() {
    const data = await request({
      url: `/api/purchase-share/${this.data.token}/claim`,
      method: 'POST'
    });
    this.applyClaim(data);
  },

  applyClaim(data) {
    const trade = data.trade || null;
    const myStores = data.myStores || [];
    const currentStoreId = data.currentStoreId || 0;
    let selectedStoreIndex = 0;
    const idx = myStores.findIndex((s) => s.id === currentStoreId);
    if (idx >= 0) selectedStoreIndex = idx;
    this.setData({
      step: 'store',
      tradeId: trade ? trade.id : 0,
      trade,
      myStores,
      currentStoreId,
      selectedStoreIndex,
      hasStore: !!data.hasStore,
      storeName: ''
    });
  },

  onStoreChange(e) {
    this.setData({ selectedStoreIndex: Number(e.detail.value) });
  },
  onStoreNameInput(e) {
    this.setData({ storeName: e.detail.value });
  },

  /** 确认使用/创建采购店铺，然后进入商品确认导入页 */
  async confirmStore() {
    if (this.data.submitting) return;
    const { hasStore, myStores, selectedStoreIndex, currentStoreId, storeName } = this.data;
    this.setData({ submitting: true });
    try {
      if (!hasStore) {
        if (!storeName.trim()) {
          toast('请填写店铺名称', 'none');
          return;
        }
        const data = await request({
          url: '/api/store/create',
          method: 'POST',
          data: { storeName: storeName.trim() }
        });
        wx.setStorageSync('token', data.token);
        wx.setStorageSync('adminInfo', data.admin);
      } else {
        const target = myStores[selectedStoreIndex];
        if (target && target.id !== currentStoreId) {
          const data = await request({
            url: '/api/store/switch',
            method: 'POST',
            data: { storeId: target.id }
          });
          wx.setStorageSync('token', data.token);
          wx.setStorageSync('adminInfo', data.admin);
        }
      }
      wx.navigateTo({ url: `/pages/purchase-confirm/purchase-confirm?id=${this.data.tradeId}` });
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ submitting: false });
    }
  },

  backToPhone() {
    this.setData({ step: 'phone', phoneHint: '', loginPassword: '', regPassword: '', regConfirm: '' });
  }
});
