import { supabase } from './supabase';
import { parseCookies } from './cookies';

/** 从请求 Cookie 中解析已登录用户 id，未登录返回 null */
export async function getUserIdFromRequest(request: Request): Promise<string | null> {
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = cookies['sb-access-token'];
  if (!token) return null;

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}

/** 根据请求头推断站点公网地址，用于拼接支付回调 URL */
export function resolveSiteUrl(request: Request): string {
  const envUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (envUrl) return envUrl.replace(/\/$/, '');

  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const proto = request.headers.get('x-forwarded-proto') || 'https';
  if (host) return `${proto}://${host}`;
  return 'https://starlit-profiterole-b37340.netlify.app';
}
