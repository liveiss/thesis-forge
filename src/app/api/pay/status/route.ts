import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../lib/supabase';
import { getUserIdFromRequest } from '../../../../lib/request-auth';
import { PLAN_NAMES, isPaidPlan } from '../../../../lib/plan';

/** 前端轮询支付结果：pending / paid / failed / refunded */
export async function GET(request: Request) {
  try {
    const userId = await getUserIdFromRequest(request);
    if (!userId) {
      return NextResponse.json({ error: '请先登录', code: 'UNAUTHORIZED' }, { status: 401 });
    }

    const orderId = new URL(request.url).searchParams.get('order') || '';
    if (!orderId) {
      return NextResponse.json({ error: '缺少订单号' }, { status: 400 });
    }

    const { data: order } = await supabaseAdmin
      .from('orders')
      .select('id, plan, amount, status, provider_order_id')
      .eq('provider_order_id', orderId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!order) {
      return NextResponse.json({ error: '订单不存在', code: 'ORDER_NOT_FOUND' }, { status: 404 });
    }

    if (order.status !== 'paid') {
      return NextResponse.json({ ok: true, status: order.status, paid: false });
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('plan, plan_expire')
      .eq('id', userId)
      .maybeSingle();

    return NextResponse.json({
      ok: true,
      status: 'paid',
      paid: true,
      plan: isPaidPlan(order.plan) ? order.plan : 'free',
      planName: isPaidPlan(order.plan) ? PLAN_NAMES[order.plan] : '',
      expiresAt: profile?.plan_expire || null,
    });
  } catch (error) {
    console.error('[支付查询异常]', error);
    return NextResponse.json({ error: '服务器内部错误' }, { status: 500 });
  }
}
