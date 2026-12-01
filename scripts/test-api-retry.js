/**
 * M1 / R2 自动化回归：utils/api.ts 的请求重试策略
 *
 * 流程：用项目 tsconfig 把 utils/*.ts 编译到临时目录 → mock wx.request
 * 断言：写请求不重试、GET 重试一次、上传（retryOnWrite）仅 502/503 重试一次。
 *
 * 注：v1.20 起后端改为自建服务器直连（CloudConfig.useContainer=false），
 * 请求统一走 wx.request，故此处 mock 通道由 wx.cloud.callContainer 改为 wx.request。
 *
 * 用法：npm run test:api
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-api-retry-'));
const tsc = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

try {
  execFileSync(
    process.execPath,
    [tsc, '-p', path.join(ROOT, 'tsconfig.json'), '--outDir', outDir, '--noEmit', 'false'],
    { cwd: ROOT, stdio: 'pipe' }
  );
} catch (e) {
  console.error('[test:api] TypeScript 编译失败：', (e.stderr && e.stderr.toString()) || e.message);
  fs.rmSync(outDir, { recursive: true, force: true });
  process.exit(1);
}

const { request } = require(path.join(outDir, 'api.js'));

const nativeSetTimeout = global.setTimeout;
const nativeWx = global.wx;
const results = [];

/** mock 一次 wx 环境；handler(opts, callCount) 决定每次调用成功或失败 */
function makeWx(handler) {
  let calls = 0;
  const wx = {
    getStorageSync: () => 'test-token',
    removeStorageSync() {},
    reLaunch() {},
    showToast() {},
    getDeviceInfo: () => ({ platform: 'ios' }),
    request(opts) {
      calls += 1;
      handler(opts, calls);
    }
  };
  return { wx, count: () => calls };
}

function check(name, actual, expected) {
  const ok = actual === expected;
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  actual=${actual} expected=${expected}`);
}

/** 定时队列：mock setTimeout 不立即执行，避免同步递归放大调用次数 */
const pendingTimers = [];

/** 排空重试定时器，直到请求 promise  settled 或没有待执行项 */
async function flush() {
  for (let i = 0; i < 100 && pendingTimers.length; i++) {
    pendingTimers.shift()();
    await Promise.resolve();
  }
}

/** 发起请求并排空其重试定时器 */
async function call(options) {
  const promise = request(options);
  await flush();
  return promise;
}

async function run() {
  // R2-1：POST 遇 502 不重试（M1 核心）
  {
    const { wx, count } = makeWx((opts) =>
      opts.success({ statusCode: 502, data: { code: 1, message: 'bad gateway' } })
    );
    global.wx = wx;
    await call({ url: '/api/orders', method: 'POST', data: {} }).catch(() => {});
    check('POST + 502 -> wx.request 调用次数', count(), 1);
  }

  // R2-2：POST 遇网络失败不重试（M1 网络路径）
  {
    const { wx, count } = makeWx((opts) => opts.fail({ errMsg: 'request:fail' }));
    global.wx = wx;
    await call({ url: '/api/orders', method: 'POST', data: {} }).catch(() => {});
    check('POST + 网络失败 -> wx.request 调用次数', count(), 1);
  }

  // R2-3：GET 遇 502（首次）重试 1 次后成功
  {
    const { wx, count } = makeWx((opts, n) =>
      n === 1
        ? opts.success({ statusCode: 502, data: { code: 1, message: 'bad gateway' } })
        : opts.success({ statusCode: 200, data: { code: 0, data: { ok: true } } })
    );
    global.wx = wx;
    await call({ url: '/api/goods', method: 'GET', data: {} }).catch(() => {});
    check('GET + 502 -> wx.request 调用次数（含 1 次重试）', count(), 2);
  }

  // R4：上传 POST 遇 503（首次）retryOnWrite -> 重试 1 次成功
  {
    const { wx, count } = makeWx((opts, n) =>
      n === 1
        ? opts.success({ statusCode: 503, data: { code: 1, message: 'unavailable' } })
        : opts.success({ statusCode: 200, data: { code: 0, data: { url: '/uploads/x.png' } } })
    );
    global.wx = wx;
    const data = await call({
      url: '/api/upload/base64',
      method: 'POST',
      data: { data: 'x', mime: 'image/png' },
      retryOnWrite: true
    }).catch(() => null);
    check('上传 POST + 503 retryOnWrite -> 调用次数', count(), 2);
    check('上传重试后拿到 url', !!(data && data.url), true);
  }

  // R4 反向：普通开单 POST（无 retryOnWrite）遇 503 仍只能 1 次
  {
    const { wx, count } = makeWx((opts) =>
      opts.success({ statusCode: 503, data: { code: 1, message: 'unavailable' } })
    );
    global.wx = wx;
    await call({ url: '/api/orders', method: 'POST', data: {} }).catch(() => {});
    check('开单 POST + 503（无 retryOnWrite）-> 调用次数', count(), 1);
  }
}

(async () => {
  // 重试定时器入队而非立即执行：测试不等待 1.5s，也避免同步递归放大调用次数
  global.setTimeout = (fn) => {
    pendingTimers.push(fn);
    return pendingTimers.length;
  };
  try {
    await run();
  } finally {
    global.setTimeout = nativeSetTimeout;
    global.wx = nativeWx;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  const passed = results.filter(Boolean).length;
  console.log(`[test:api] ${passed}/${results.length} passed`);
  if (passed !== results.length) process.exitCode = 1;
})().catch((err) => {
  console.error('[test:api] 未捕获错误：', err);
  process.exitCode = 1;
});
