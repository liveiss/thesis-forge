import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../lib/supabase';
import { getUserIdFromRequest, resolveSiteUrl } from '../../../../lib/request-auth';
import { createXunhuOrder, isPayConfigured } from '../../../../lib/payment';
import { PLAN_PRICES, PLAN_NAMES, isPaidPlan } from '../../../../lib/plan';

/** 生成站内唯一商户订单号：TF + 时间戳 + 3 位随机 */
function makeTradeOrderId(): string {
  return `TF${Date.now()}${Math.floor(Math.random() * 900 + 100)}`;
}

export async function POST(request: Request) {
  try {
    const userId = await getUserIdFromRequest(request);
    if (!userId) {
      return NextResponse.json({ error: '请先登录', code: 'UNAUTHORIZED' }, { status: 401 });
    }

    let body: { plan?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: '请求格式错误' }, { status: 400 });
    }

    const plan = body.plan;
    if (!isPaidPlan(plan)) {
      return NextResponse.json({ error: '套餐不存在', code: 'INVALID_PLAN' }, { status: 400 });
    }

    if (!isPayConfigured()) {
      return NextResponse.json(
        { error: '在线支付暂未开通，请使用激活码', code: 'PAY_NOT_CONFIGURED' },
        { status: 503 }
      );
    }

    const tradeOrderId = makeTradeOrderId();
    const amount = PLAN_PRICES[plan];

    const { error: orderError } = await supabaseAdmin.from('orders').insert({
      user_id: userId,
      plan,
      amount,
      currency: 'CNY',
      status: 'pending',
      provider: 'xunhupay',
      provider_order_id: tradeOrderId,
    });

    if (orderError) {
      console.error('[下单] 订单入库失败:', orderError);
      return NextResponse.json({ error: '创建订单失败，请稍后重试', code: 'ORDER_CREATE_FAILED' }, { status: 500 });
    }

    const result = await createXunhuOrder({
      tradeOrderId,
      amountCent: amount,
      title: `论文工坊-${PLAN_NAMES[plan]}`,
      notifyUrl: `${resolveSiteUrl(request)}/api/pay/notify`,
      attach: userId,
    });

    if (!result.ok) {
      await supabaseAdmin.from('orders').update({ status: 'failed' }).eq('provider_order_id', tradeOrderId);
      return NextResponse.json(
        { error: '支付通道暂时不可用，请稍后重试或使用激活码', code: result.error || 'CHANNEL_ERROR' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      orderId: tradeOrderId,
      plan,
      planName: PLAN_NAMES[plan],
      amount,
      qrcodeUrl: result.qrcodeUrl || null,
      jumpUrl: result.jumpUrl || null,
    });
  } catch (error) {
    console.error('[下单异常]', error);
    return NextResponse.json({ error: '服务器内部错误' }, { status: 500 });
  }
}
