// 分段切换拖拽跟手（iOS 液态玻璃形态）：
// 按住切换条左右拖动 → 玻璃滑块连续跟手（边界橡皮筋钳制）→
// 松手吸附到最近选项（吸附动画由 .tabs-thumb 自身的弹簧过渡完成）。
//
// 用法（对象展开混入，方法直接挂在页面上，不依赖 Behavior 合并）：
//   const segDragMixin = require('../../behaviors/seg-drag');
//   Page({
//     ...segDragMixin,
//     data: { ...segDragMixin.data, ...原有数据 }
//   })
// 容器绑定：
//   bindtouchstart="_segTouchStart" catchtouchmove="_segTouchMove"
//   bindtouchend="_segTouchEnd" bindtouchcancel="_segTouchCancel"
//   data-seg="控件名|列表字段|索引字段|切换处理器|dataset字段"
//   例：data-seg="main|tabs|activeIndex|switchTab|key"
// 滑块 style：拖拽中用 segDrag[name]（连续小数索引）覆盖 index。
//
// catchtouchmove：按在切换条上的手势归控件自身（横向拖动不触发页面滚动），
// 切换条只有一屏内窄窄一条，不影响列表区滚动与下拉刷新。
// 排查：把 SEG_DEBUG 改为 true 重新编译，控制台会打印完整事件链路。

const SEG_DEBUG = false;

function segLog() {
  if (SEG_DEBUG) {
    console.log.apply(console, ['[seg-drag]'].concat([].slice.call(arguments)));
  }
}

let winScale = null;

/** rpx → px 换算系数（滑块内边距 16rpx 参与分段宽度计算） */
function rpxToPxScale() {
  if (winScale === null) {
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      winScale = info.windowWidth / 750;
    } catch (e) {
      winScale = 1;
    }
  }
  return winScale;
}

module.exports = {
  data: {
    // 拖拽中的连续位置（小数索引），按控件 name 键控；未拖拽的控件无键
    segDrag: {}
  },

  // 页面渲染完成后预测量各切换条宽度
  onReady() {
    this._segMeasure();
  },

  /** 解析 data-seg="name|list|index|tap|field" 配置 */
  _segParseCfg(dataset) {
    const raw = dataset && dataset.seg;
    if (!raw) return null;
    const parts = String(raw).split('|');
    if (parts.length < 5) return null;
    return { name: parts[0], list: parts[1], index: parts[2], tap: parts[3], field: parts[4] };
  },

  _segTouchStart(e) {
    const cfg = this._segParseCfg(e.currentTarget.dataset);
    const list = cfg && this.data[cfg.list];
    segLog('touchstart', cfg && cfg.name, 'cfg:', !!cfg, 'list:', list && list.length);
    if (!cfg || !list || !list.length) return;
    const totalW = this._segWidths && this._segWidths[cfg.name];
    const idx = this.data[cfg.index] || 0;
    this._seg = {
      cfg,
      n: list.length,
      x: e.touches[0].clientX,
      idx,
      pos: idx,
      segW: totalW ? (totalW - 16 * rpxToPxScale()) / list.length : 0
    };
    segLog('touchstart', cfg.name, 'segW:', this._seg.segW);
    // 没量到宽度：立即补量，并用「窗口宽 - 页面与轨道内边距」先给出估算值兜底，
    // 保证测量失效时拖拽仍然可用（吸附按估算位置取整，误差极小）
    if (!this._seg.segW) {
      this._segMeasure();
      const scale = rpxToPxScale();
      this._seg.segW = Math.max(40, (wx.getSystemInfoSync().windowWidth - 64 * scale) / list.length);
      segLog('touchstart', cfg.name, 'segW fallback:', this._seg.segW);
    }
  },

  _segTouchMove(e) {
    const s = this._seg;
    if (!s) return;
    if (!s.segW) {
      segLog('move skipped: segW=0', s.cfg.name);
      return;
    }
    const dx = e.touches[0].clientX - s.x;
    const pos = Math.max(0, Math.min(s.n - 1, s.idx + dx / s.segW));
    if (Math.abs(pos - s.pos) < 0.005) return;
    s.pos = pos;
    segLog('move', s.cfg.name, pos.toFixed(2));
    this.setData({ ['segDrag.' + s.cfg.name]: pos });
  },

  _segTouchEnd() {
    const s = this._seg;
    this._seg = null;
    if (!s) return;
    const target = Math.max(0, Math.min(s.n - 1, Math.round(s.pos)));
    segLog('touchend', s.cfg.name, 'idx:', s.idx, '->', target);
    if (target !== s.idx) {
      const key = this.data[s.cfg.list][target].key;
      this.setData({ ['segDrag.' + s.cfg.name]: null });
      const handler = this[s.cfg.tap];
      if (typeof handler === 'function') {
        // 复用页面现有 switch 处理器：同步 key 与索引，并触发其数据加载
        handler.call(this, { currentTarget: { dataset: { [s.cfg.field]: key } } });
      } else {
        segLog('missing tap handler', s.cfg.tap);
        this.setData({ [s.cfg.index]: target });
      }
    } else if (this.data.segDrag[s.cfg.name] != null) {
      this.setData({ ['segDrag.' + s.cfg.name]: null });
    }
  },

  _segTouchCancel() {
    this._seg = null;
    const drag = this.data.segDrag || {};
    const dirty = Object.keys(drag).some((k) => drag[k] != null);
    if (dirty) this.setData({ segDrag: {} });
  },

  /** 测量各 .tabs 宽度并按控件名缓存；若拖拽正在进行则回填 segW */
  _segMeasure() {
    // 注：不用 fields({dataset,size}) —— 部分版本工具/基础库下该组合返回空数据；
    // boundingClientRect 的结果自带 dataset 与 width，稳定可靠
    wx.createSelectorQuery()
      .selectAll('.tabs')
      .boundingClientRect((rects) => {
        segLog('measure raw', rects);
        const widths = {};
        (rects || []).forEach((r) => {
          if (r && r.dataset && r.dataset.seg && r.width) {
            widths[r.dataset.seg] = r.width;
          }
        });
        segLog('measure', widths);
        if (!Object.keys(widths).length) return;
        this._segWidths = Object.assign({}, this._segWidths, widths);
        // 回填进行中的拖拽：估算值换成实测值
        const s = this._seg;
        if (s && widths[s.cfg.name]) {
          s.segW = (widths[s.cfg.name] - 16 * rpxToPxScale()) / s.n;
        }
      })
      .exec();
  }
};
