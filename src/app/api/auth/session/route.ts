import { NextResponse } from 'next/server';
import { supabase, supabaseAdmin } from '../../../../lib/supabase';
import { parseCookies } from '../../../../lib/cookies';

export async function GET(request: Request) {
  try {
    const cookieHeader = request.headers.get('cookie');
    const cookies = parseCookies(cookieHeader);
    const token = cookies['sb-access-token'];

    if (!token) {
      return NextResponse.json({ user: null }, { status: 200 });
    }

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      return NextResponse.json({ user: null }, { status: 200 });
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('plan, plan_expire')
      .eq('id', data.user.id)
      .single();

    // 套餐过期就按 free 返回。
    // 以前这里原样返回 plan + plan_expire,basic/deep 的 7 天到期后前端照样显示「已开通」,
    // 而服务端当时只判 season 过期 —— 等于 19.9 买一次能一直用。
    const rawPlan = (profile?.plan as string) || 'free';
    const expireAt = profile?.plan_expire ? new Date(profile.plan_expire).getTime() : 0;
    const expired = rawPlan !== 'free' && expireAt > 0 && Date.now() > expireAt;

    return NextResponse.json({
      user: {
        id: data.user.id,
        phone: data.user.phone || '',
        plan: expired ? 'free' : rawPlan,
        planExpire: profile?.plan_expire || null,
        planExpired: expired,
      },
    });
  } catch (error: unknown) {
    console.error('[获取 session 异常]', error);
    return NextResponse.json({ user: null }, { status: 200 });
  }
}
