// ==============================================
// 套餐定义与开通逻辑（兑换码 / 在线支付共用）
// ==============================================
import { supabaseAdmin } from './supabase';

export type PaidPlan = 'basic' | 'deep' | 'season';

/** 单位：分 */
export const PLAN_PRICES: Record<PaidPlan, number> = {
  basic: 1990,
  deep: 3990,
  season: 9900,
};

export const PLAN_DURATIONS: Record<PaidPlan, number> = {
  basic: 7,
  deep: 7,
  season: 90,
};

export const PLAN_NAMES: Record<PaidPlan, string> = {
  basic: '单篇基础',
  deep: '单篇深度',
  season: '毕业季通行证',
};

export function isPaidPlan(value: unknown): value is PaidPlan {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PLAN_PRICES, value);
}

/**
 * 开通/续期套餐。
 * 若当前套餐尚未过期，从原到期日往后顺延，避免用户续费反而缩短权益。
 */
export async function activatePlan(
  userId: string,
  plan: PaidPlan,
  durationDays?: number
): Promise<{ expiresAt: string }> {
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('plan, plan_expire')
    .eq('id', userId)
    .maybeSingle();

  const now = Date.now();
  const currentExpire = profile?.plan_expire ? new Date(profile.plan_expire).getTime() : 0;
  const base = currentExpire > now ? currentExpire : now;
  const days = durationDays ?? PLAN_DURATIONS[plan];
  const expiresAt = new Date(base + days * 24 * 60 * 60 * 1000).toISOString();

  const { error: profileError } = await supabaseAdmin
    .from('profiles')
    .update({ plan, plan_expire: expiresAt, updated_at: new Date(now).toISOString() })
    .eq('id', userId);

  if (profileError) throw new Error(`PROFILE_UPDATE_FAILED: ${profileError.message}`);

  const { error: subError } = await supabaseAdmin.from('subscriptions').insert({
    user_id: userId,
    plan,
    status: 'active',
    started_at: new Date(now).toISOString(),
    expires_at: expiresAt,
  });

  // 订阅记录失败不影响权益发放，只记日志
  if (subError) console.error('[Subscription 写入失败]', subError);

  return { expiresAt };
}
