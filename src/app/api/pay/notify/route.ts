import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../lib/supabase';
import { verifySignature } from '../../../../lib/payment';
import { isPaidPlan, activatePlan } from '../../../../lib/plan';

/**
 * 支付成功回调。渠道要求返回纯文本 success，否则会重试 6 次。
 * 必须验签 + 校验金额 + 幂等。
 */
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const payload: Record<string, string> = {};
    form.forEach((value, key) => {
      payload[key] = String(value);
    });

    if (!verifySignature(payload)) {
      console.warn('[支付回调] 验签失败:', payload.trade_order_id);
      return new NextResponse('fail', { status: 400 });
    }

    const tradeOrderId = payload.trade_order_id;
    if (!tradeOrderId) return new NextResponse('fail', { status: 400 });

    const { data: order } = await supabaseAdmin
      .from('orders')
      .select('*')
      .eq('provider_order_id', tradeOrderId)
      .maybeSingle();

    if (!order) {
      console.warn('[支付回调] 订单不存在:', tradeOrderId);
      return new NextResponse('success');
    }

    // 退款类状态只更新订单，不回收权益
    if (payload.status === 'CD' || payload.status === 'RD') {
      await supabaseAdmin.from('orders').update({ status: 'refunded' }).eq('id', order.id);
      return new NextResponse('success');
    }

    if (payload.status !== 'OD') {
      return new NextResponse('success');
    }

    // 金额必须与订单一致，防篡改
    const paidYuan = Number(payload.total_fee);
    if (!Number.isFinite(paidYuan) || Math.round(paidYuan * 100) !== order.amount) {
      console.warn('[支付回调] 金额不一致:', tradeOrderId, payload.total_fee, order.amount);
      await supabaseAdmin.from('orders').update({ status: 'failed' }).eq('id', order.id);
      return new NextResponse('success');
    }

    // 幂等：只有 pending 状态才真正履约
    const { data: updated } = await supabaseAdmin
      .from('orders')
      .update({
        status: 'paid',
        paid_at: new Date().toISOString(),
      })
      .eq('id', order.id)
      .eq('status', 'pending')
      .select('id');

    if (updated && updated.length > 0 && isPaidPlan(order.plan)) {
      try {
        await activatePlan(order.user_id, order.plan);
        console.log('[支付回调] 已开通:', tradeOrderId, order.plan);
      } catch (error) {
        // 履约失败要抛给渠道重试，否则用户付了钱没权益
        console.error('[支付回调] 开通失败:', tradeOrderId, error);
        await supabaseAdmin.from('orders').update({ status: 'pending' }).eq('id', order.id);
        return new NextResponse('fail', { status: 500 });
      }
    }

    return new NextResponse('success');
  } catch (error) {
    console.error('[支付回调异常]', error);
    return new NextResponse('fail', { status: 500 });
  }
}
