'use client';

import { useEffect, useState } from 'react';
import { Check, X, Sparkles, Zap, Rocket, RefreshCw, Smartphone, KeyRound } from 'lucide-react';

export type PlanId = 'free' | 'basic' | 'deep' | 'season';

interface PlanOption {
  id: PlanId;
  name: string;
  price: string;
  desc: string;
  features: string[];
  icon: typeof Sparkles;
  highlight?: boolean;
}

interface PricingModalProps {
  currentPlan: string;
  onPlanUpgraded?: (plan: Exclude<PlanId, 'free'>, expiresAt: string) => void;
  onClose: () => void;
}

const plans: PlanOption[] = [
  {
    id: 'free',
    name: '免费体验',
    price: '0',
    desc: '先试一次检测，确认效果',
    features: ['1 次全文/章节检测', '检测报告', '本地项目保存'],
    icon: Sparkles,
  },
  {
    id: 'basic',
    name: '单篇基础',
    price: '19.9',
    desc: '适合普通论文润色',
    features: ['检测 + 修改', '智能润色', '降 AI 痕迹', 'docx 导出'],
    icon: Zap,
  },
  {
    id: 'deep',
    name: '单篇深度',
    price: '39.9',
    desc: '适合需要深度审查的论文',
    features: ['基础版全部功能', '逻辑重构', '格式校验', '引用检查'],
    icon: Rocket,
    highlight: true,
  },
  {
    id: 'season',
    name: '毕业季通行证',
    price: '99',
    desc: '整个毕业季不限次数',
    features: ['无限次检测', '无限次修改', '全部材料模板', '优先体验新功能'],
    icon: Rocket,
  },
];

const PLAN_LABEL: Record<string, string> = {
  free: '免费体验',
  basic: '单篇基础 ¥19.9',
  deep: '单篇深度 ¥39.9',
  season: '毕业季通行证 ¥99',
};

export default function PricingModal({
  currentPlan,
  onPlanUpgraded,
  onClose,
}: PricingModalProps) {
  const [selectedPlan, setSelectedPlan] = useState<PlanId | null>(null);

  // 激活码
  const [code, setCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  // 在线支付
  const [payEnabled, setPayEnabled] = useState(false);
  const [mode, setMode] = useState<'pay' | 'code'>('pay');
  const [ordering, setOrdering] = useState(false);
  const [order, setOrder] = useState<{
    id: string;
    qrcodeUrl: string | null;
    jumpUrl: string | null;
    amount: number;
  } | null>(null);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // 是否已开通在线支付（未配置商户号时自动回落到激活码）
  useEffect(() => {
    fetch('/api/pay/config', { cache: 'no-store' })
      .then(res => res.json())
      .then((data: { enabled?: boolean }) => {
        setPayEnabled(Boolean(data.enabled));
        if (!data.enabled) setMode('code');
      })
      .catch(() => setMode('code'));
  }, []);

  // 支付结果轮询
  useEffect(() => {
    if (!order) return;
    let stopped = false;
    let tries = 0;

    const timer = setInterval(async () => {
      if (stopped) return;
      tries += 1;
      if (tries > 150) {
        clearInterval(timer);
        setError('二维码已过期，请重新生成');
        return;
      }
      try {
        const res = await fetch(`/api/pay/status?order=${order.id}`, {
          credentials: 'include',
          cache: 'no-store',
        });
        const data = await res.json();
        if (data.paid) {
          stopped = true;
          clearInterval(timer);
          setSuccess(`支付成功，已开通「${data.planName}」`);
          if (selectedPlan && selectedPlan !== 'free') {
            onPlanUpgraded?.(selectedPlan, data.expiresAt || '');
          }
          setTimeout(() => onClose(), 1600);
        }
      } catch {
        // 网络抖动继续轮询
      }
    }, 2500);

    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [order, selectedPlan, onPlanUpgraded, onClose]);

  const selectPlan = (plan: PlanId) => {
    if (plan === 'free') return;
    setSelectedPlan(plan);
    setOrder(null);
    setError('');
    setSuccess('');
  };

  const handlePay = async () => {
    if (!selectedPlan || selectedPlan === 'free') return;
    setError('');
    setSuccess('');
    setOrdering(true);
    try {
      const res = await fetch('/api/pay/create', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: selectedPlan }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '下单失败，请稍后重试');
        if (data.code === 'PAY_NOT_CONFIGURED') {
          setPayEnabled(false);
          setMode('code');
        }
        return;
      }
      setOrder({
        id: data.orderId,
        qrcodeUrl: data.qrcodeUrl || null,
        jumpUrl: data.jumpUrl || null,
        amount: data.amount,
      });
    } catch {
      setError('网络异常，请稍后重试');
    } finally {
      setOrdering(false);
    }
  };

  const handleRedeem = async () => {
    setError('');
    setSuccess('');
    if (!selectedPlan || selectedPlan === 'free') return;
    if (!code.trim()) {
      setError('请输入激活码');
      return;
    }

    setRedeeming(true);
    try {
      const res = await fetch('/api/redeem', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim().toUpperCase() }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || '兑换失败');
      } else {
        setSuccess(data.message || '开通成功');
        onPlanUpgraded?.(selectedPlan, data.expiresAt);
        setTimeout(() => onClose(), 1400);
      }
    } catch {
      setError('网络异常，请稍后重试');
    } finally {
      setRedeeming(false);
    }
  };

  const selectedPrice =
    selectedPlan && selectedPlan !== 'free' ? plans.find(p => p.id === selectedPlan)?.price : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-theme-backdrop backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-theme-card border border-theme-medium rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-theme-card/95 backdrop-blur border-b border-theme-subtle px-6 py-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-theme-primary">选择套餐</h2>
            <p className="text-[11px] text-theme-faint mt-0.5">
              当前套餐：{currentPlan === 'free' ? '免费体验' : currentPlan}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-theme-dim hover:text-theme-tertiary hover:bg-theme-surface-4 transition-colors"
            title="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-6 py-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {plans.map(plan => {
              const isCurrent = plan.id === currentPlan;
              const isSelected = selectedPlan === plan.id;
              const Icon = plan.icon;
              return (
                <div
                  key={plan.id}
                  onClick={() => selectPlan(plan.id)}
                  className={`rounded-xl border p-5 cursor-pointer transition-all ${
                    plan.highlight
                      ? 'border-cyan-500/20 bg-cyan-500/[0.04]'
                      : 'border-theme-subtle bg-theme-surface-2'
                  } ${isSelected ? 'ring-2 ring-cyan-500/40' : 'hover:border-cyan-500/20'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-lg bg-cyan-500/10 border border-cyan-500/10 flex items-center justify-center">
                        <Icon size={16} className="text-cyan-400" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-theme-secondary">{plan.name}</div>
                        <div className="text-[11px] text-theme-faint mt-0.5">{plan.desc}</div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-bold text-theme-primary">¥{plan.price}</div>
                      <div className="text-[10px] text-theme-faint">/ 使用范围</div>
                    </div>
                  </div>

                  <ul className="mt-4 space-y-1.5">
                    {plan.features.map(feature => (
                      <li key={feature} className="flex items-center gap-2 text-xs text-theme-muted">
                        <Check size={12} className="text-cyan-400 shrink-0" />
                        {feature}
                      </li>
                    ))}
                  </ul>

                  {isCurrent && (
                    <div className="mt-5 w-full rounded-xl py-2.5 text-xs font-semibold text-center bg-theme-surface-4 text-theme-faint">
                      当前套餐
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {selectedPlan && selectedPlan !== 'free' && (
            <div className="mt-5 rounded-xl border border-cyan-500/10 bg-cyan-500/[0.03] p-4">
              <p className="text-xs text-theme-secondary mb-3">
                已选套餐：{PLAN_LABEL[selectedPlan]}
              </p>

              {mode === 'code' || !payEnabled ? (
                <>
                  <p className="text-[11px] text-theme-dim mb-3 leading-relaxed">
                    输入激活码即可开通。激活码区分大小写。
                  </p>
                  <input
                    value={code}
                    onChange={e => setCode(e.target.value.toUpperCase())}
                    placeholder="输入激活码"
                    className="w-full bg-theme-page rounded-xl px-3 py-2.5 text-sm border border-theme-subtle focus:border-cyan-500/30 outline-none mb-3 tracking-widest uppercase"
                    onKeyDown={e => e.key === 'Enter' && handleRedeem()}
                  />
                  {error && <p className="text-xs text-red-400 mb-3">{error}</p>}
                  {success && <p className="text-xs text-emerald-500 mb-3">{success}</p>}
                  <button
                    onClick={handleRedeem}
                    disabled={redeeming || !code.trim()}
                    className="w-full bg-gradient-to-r from-cyan-600 to-blue-600 disabled:opacity-30 text-white rounded-xl py-2.5 text-xs font-semibold flex items-center justify-center gap-2 transition-all"
                  >
                    {redeeming ? <RefreshCw size={14} className="animate-spin" /> : '立即开通'}
                  </button>
                  {payEnabled && (
                    <button
                      onClick={() => {
                        setMode('pay');
                        setError('');
                        setSuccess('');
                      }}
                      className="w-full mt-2 text-[11px] text-theme-dim hover:text-cyan-400 transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Smartphone size={12} /> 改用微信/支付宝在线支付
                    </button>
                  )}
                </>
              ) : (
                <>
                  {order ? (
                    <div className="text-center">
                      {order.qrcodeUrl ? (
                        <img
                          src={`/api/pay/qr?u=${encodeURIComponent(order.qrcodeUrl)}`}
                          alt="支付二维码"
                          className="w-44 h-44 mx-auto rounded-lg bg-white p-1.5"
                        />
                      ) : order.jumpUrl ? (
                        <a
                          href={order.jumpUrl}
                          className="inline-block px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 text-white text-xs font-semibold"
                        >
                          前往支付
                        </a>
                      ) : null}
                      <p className="text-xs text-theme-secondary mt-3">
                        扫码支付 ¥{(order.amount / 100).toFixed(2)}
                      </p>
                      <p className="text-[11px] text-theme-dim mt-1 flex items-center justify-center gap-1.5">
                        <RefreshCw size={11} className="animate-spin" />
                        支付完成后自动开通，无需等待
                      </p>
                      <p className="text-[10px] text-theme-faint mt-1">二维码 5 分钟内有效，过期请重新生成</p>
                      {error && <p className="text-xs text-red-400 mt-2">{error}</p>}
                      {success && <p className="text-xs text-emerald-500 mt-2">{success}</p>}
                      <div className="flex items-center justify-center gap-4 mt-3">
                        <button
                          onClick={handlePay}
                          disabled={ordering}
                          className="text-[11px] text-theme-dim hover:text-cyan-400 transition-colors"
                        >
                          重新生成
                        </button>
                        <button
                          onClick={() => {
                            setOrder(null);
                            setMode('code');
                            setError('');
                            setSuccess('');
                          }}
                          className="text-[11px] text-theme-dim hover:text-cyan-400 transition-colors flex items-center gap-1"
                        >
                          <KeyRound size={11} /> 我有激活码
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-[11px] text-theme-dim mb-3 leading-relaxed">
                        支持微信 / 支付宝扫码，支付成功后自动开通，无需联系客服。
                      </p>
                      {error && <p className="text-xs text-red-400 mb-3">{error}</p>}
                      {success && <p className="text-xs text-emerald-500 mb-3">{success}</p>}
                      <button
                        onClick={handlePay}
                        disabled={ordering}
                        className="w-full bg-gradient-to-r from-cyan-600 to-blue-600 disabled:opacity-40 text-white rounded-xl py-2.5 text-xs font-semibold flex items-center justify-center gap-2 transition-all"
                      >
                        {ordering ? (
                          <RefreshCw size={14} className="animate-spin" />
                        ) : (
                          <>
                            <Smartphone size={14} /> 立即支付 ¥{selectedPrice}
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => {
                          setMode('code');
                          setError('');
                        }}
                        className="w-full mt-2 text-[11px] text-theme-dim hover:text-cyan-400 transition-colors flex items-center justify-center gap-1.5"
                      >
                        <KeyRound size={11} /> 我有激活码
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          <p className="text-[11px] text-theme-faint text-center mt-5 leading-relaxed">
            付款后权益绑定当前登录账号，不可转让。若支付后 1 分钟仍未开通，请联系客服。
          </p>
        </div>
      </div>
    </div>
  );
}
