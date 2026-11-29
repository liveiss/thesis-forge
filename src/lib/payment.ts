// ==============================================
// 在线支付：虎皮椒（个人可用，微信 + 支付宝）
// 文档：https://www.xunhupay.com/doc/api/pay.html
// 签名：非空参数按 key ASCII 升序拼成 key=value&...，末尾直接接 APPSECRET，MD5 小写
// ==============================================
import crypto from 'crypto';

const DEFAULT_API_BASE = 'https://api.xunhupay.com';

export function isPayConfigured(): boolean {
  return Boolean(process.env.XUNHUPAY_APPID && process.env.XUNHUPAY_APPSECRET);
}

function md5Sign(params: Record<string, unknown>, secret: string): string {
  const pairs = Object.entries(params)
    .filter(([key, value]) => key !== 'hash' && value !== undefined && value !== null && value !== '')
    .map(([key, value]) => [key, String(value)] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const plain = pairs.map(([key, value]) => `${key}=${value}`).join('&') + secret;
  return crypto.createHash('md5').update(plain, 'utf8').digest('hex');
}

export interface CreateOrderInput {
  /** 商户订单号，站内唯一，只能是数字/字母/-_* */
  tradeOrderId: string;
  /** 金额，单位分 */
  amountCent: number;
  title: string;
  notifyUrl: string;
  /** 回调原样带回，这里放 userId 便于对账 */
  attach?: string;
}

export interface CreateOrderResult {
  ok: boolean;
  /** PC 端二维码图片地址，可直接用于 <img src> */
  qrcodeUrl?: string;
  /** 手机端跳转地址 */
  jumpUrl?: string;
  /** 渠道内部订单号 */
  openOrderId?: string;
  error?: string;
}

export async function createXunhuOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const appid = process.env.XUNHUPAY_APPID;
  const secret = process.env.XUNHUPAY_APPSECRET;
  if (!appid || !secret) return { ok: false, error: 'PAY_NOT_CONFIGURED' };

  const params: Record<string, unknown> = {
    version: '1.1',
    appid,
    trade_order_id: input.tradeOrderId,
    total_fee: (input.amountCent / 100).toFixed(2),
    title: input.title,
    time: Math.floor(Date.now() / 1000),
    notify_url: input.notifyUrl,
    nonce_str: crypto.randomBytes(16).toString('hex'),
    plugins: 'thesis-forge',
  };
  if (input.attach) params.attach = input.attach;
  params.hash = md5Sign(params, secret);

  const apiBase = process.env.XUNHUPAY_API_BASE || DEFAULT_API_BASE;

  try {
    const res = await fetch(`${apiBase}/payment/do.html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(15000),
    });

    const text = await res.text();
    let data: {
      errcode?: number;
      errmsg?: string;
      url?: string;
      url_qrcode?: string;
      hash?: string;
    } = {};
    try {
      data = JSON.parse(text);
    } catch {
      console.error('[支付下单] 渠道返回非 JSON:', text.slice(0, 200));
      return { ok: false, error: 'CHANNEL_BAD_RESPONSE' };
    }

    if (data.errcode !== 0) {
      console.error('[支付下单] 渠道报错:', data.errcode, data.errmsg);
      return { ok: false, error: data.errmsg || 'CHANNEL_ERROR' };
    }

    return {
      ok: true,
      qrcodeUrl: data.url_qrcode,
      jumpUrl: data.url,
      openOrderId: (data as Record<string, unknown>).openid ? String((data as Record<string, unknown>).openid) : undefined,
    };
  } catch (error) {
    console.error('[支付下单] 请求异常:', error);
    return { ok: false, error: 'CHANNEL_TIMEOUT' };
  }
}

/** 校验回调/返回签名 */
export function verifySignature(payload: Record<string, unknown>): boolean {
  const secret = process.env.XUNHUPAY_APPSECRET;
  if (!secret) return false;
  const provided = String(payload.hash || '').trim().toLowerCase();
  if (!provided) return false;
  const expected = md5Sign(payload, secret).toLowerCase();
  // 长度一致的常量时间比较
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}
