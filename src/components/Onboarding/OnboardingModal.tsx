/**
 * OnboardingModal —— 首次引导浮层（纯展示层，不阻塞主面板生命周期）。
 *
 * 复用 ImportPreviewModal 的 `fixed inset-0 z-50` + `bg-black/60` 遮罩结构。
 * 4 步轮播：导入 / 放桌宠 / 编辑状态 / 导出；进度点 + 上一步/下一步/开始使用 + 全程「跳过」。
 * 关闭时写入引导 key（markOnboarded）后回调 onClose 通知 App 关闭。
 */
import { useState } from 'react';
import { markOnboarded } from '../../utils/onboarding';

interface OnboardingModalProps {
  /** 关闭回调（标记已引导后由本组件调用）。 */
  onClose: () => void;
}

interface Step {
  /** 步骤标题。 */
  title: string;
  /** 步骤说明（纯中文，对齐现有界面术语）。 */
  desc: string;
}

const STEPS: Step[] = [
  {
    title: '① 导入宠物',
    desc: '把宠物包（.zip）拖到面板，或点「导入」上传；也支持拖拽文件直接导入。',
  },
  {
    title: '② 放桌宠',
    desc: '点「▶ 全局预览」让宠物上屏；桌面上已有一只后，用「＋ 再放一只」再加。',
  },
  {
    title: '③ 编辑状态',
    desc: '在 9 态 Tab 中选择状态，上传 PNG 序列 / 横条 / GIF / MP4；可删帧或替换单帧。',
  },
  {
    title: '④ 导出',
    desc: '导出 JSON / 精灵图 / zip，用于分享、备份或接入 Codex 等平台。',
  },
];

export function OnboardingModal({ onClose }: OnboardingModalProps) {
  const [step, setStep] = useState<number>(0);
  const isLast = step === STEPS.length - 1;
  const current = STEPS[step];

  /** 标记已引导并关闭浮层（跳过 / 开始使用共用）。 */
  const finish = (): void => {
    markOnboarded();
    onClose();
  };

  const next = (): void => setStep((s) => Math.min(s + 1, STEPS.length - 1));
  const prev = (): void => setStep((s) => Math.max(s - 1, 0));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="w-[440px] max-h-[80vh] overflow-y-auto bg-panel border border-gray-700 rounded-xl p-5 shadow-xl">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-semibold">Codex Pet Studio · 新手引导</h3>
          <div className="flex gap-1">
            {STEPS.map((_, i) => (
              <span
                key={i}
                className={`w-2 h-2 rounded-full ${
                  i === step ? 'bg-accent' : 'bg-gray-600'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="text-xs text-gray-400 mb-2">
          第 {step + 1} 步 / 共 {STEPS.length} 步
        </div>
        <h4 className="text-lg font-semibold text-accent mb-2">{current.title}</h4>
        <p className="text-sm text-gray-300 leading-relaxed mb-5">{current.desc}</p>

        <div className="flex items-center justify-between">
          <button
            className="px-3 py-1.5 rounded text-sm bg-panelLight hover:bg-gray-700"
            onClick={finish}
          >
            跳过
          </button>
          <div className="flex gap-2">
            <button
              className="px-3 py-1.5 rounded text-sm bg-panelLight hover:bg-gray-700 disabled:opacity-40"
              onClick={prev}
              disabled={step === 0}
            >
              上一步
            </button>
            {isLast ? (
              <button
                className="px-3 py-1.5 rounded text-sm bg-green-600 hover:bg-green-500 text-white"
                onClick={finish}
              >
                开始使用
              </button>
            ) : (
              <button
                className="px-3 py-1.5 rounded text-sm bg-accent text-white"
                onClick={next}
              >
                下一步 ▶
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
