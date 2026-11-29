import { NextResponse } from 'next/server';
import { supabase, supabaseAdmin } from '../../../../lib/supabase';
import { setCookie } from '../../../../lib/cookies';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const phone = String(body.phone || '').trim();
    const token = String(body.code || '').trim();

    if (!/^1\d{10}$/.test(phone)) {
      return NextResponse.json({ error: '手机号格式不正确' }, { status: 400 });
    }
    if (!/^\d{6}$/.test(token)) {
      return NextResponse.json({ error: '验证码格式不正确' }, { status: 400 });
    }

    const { data, error } = await supabase.auth.verifyOtp({
      phone,
      token,
      type: 'sms',
    });

    if (error || !data.session || !data.user) {
      return NextResponse.json(
        { error: error?.message || '验证失败' },
        { status: 401 }
      );
    }

    // 确保 profile 存在
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', data.user.id)
      .single();

    if (!profile) {
      await supabaseAdmin.from('profiles').upsert({
        id: data.user.id,
        phone,
        plan: 'free',
      });
    }

    // 套餐过期统一在这里降级成 free,和 /api/auth/session 保持同一口径;
    // 否则登录后界面显示「已开通」,刷新一次又变 free,用户会以为系统在乱扣。
    const rawPlan = (profile?.plan as string) || 'free';
    const expireAt = profile?.plan_expire ? new Date(profile.plan_expire).getTime() : 0;
    const expired = rawPlan !== 'free' && expireAt > 0 && Date.now() > expireAt;

    const response = NextResponse.json({
      ok: true,
      user: {
        id: data.user.id,
        phone,
        // 必须把真实套餐带回去:前端以前拿不到 plan,登录成功后一律当成 'free',
        // 付过钱的用户重新登录会看到「未开通」,以为钱白花了。
        plan: expired ? 'free' : rawPlan,
        planExpire: profile?.plan_expire || null,
        planExpired: expired,
      },
    });

    // 设置 cookie，有效期 7 天
    response.headers.set('Set-Cookie', setCookie('sb-access-token', data.session.access_token, 7 * 24 * 60 * 60));

    return response;
  } catch (error: unknown) {
    console.error('[验证验证码异常]', error);
    return NextResponse.json({ error: '服务器内部错误' }, { status: 500 });
  }
}
