import { useEffect, useState } from 'react';
import { Bot, Save, X } from 'lucide-react';
import { useStore } from '../store';
import { btn, cx, Pill } from './ui';

export function SettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { config, setConfig } = useStore();
  const [enabled, setEnabled] = useState(false);
  const [threshold, setThreshold] = useState(7);
  const [pacing, setPacing] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && config) {
      setEnabled(config.auto_send_enabled);
      setThreshold(config.min_score_threshold);
      setPacing(config.pacing_delay_seconds);
    }
  }, [open, config]);

  if (!open) return null;

  const save = async () => {
    setSaving(true);
    await setConfig({ auto_send_enabled: enabled, min_score_threshold: threshold, pacing_delay_seconds: pacing });
    setSaving(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/30 p-4 backdrop-blur-sm" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="fade-up w-full max-w-md rounded-2xl border border-line/70 bg-white/90 p-5 shadow-2xl backdrop-blur-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-sky p-1.5 text-brand-dark"><Bot className="h-4 w-4" /></div>
            <div>
              <h3 className="text-sm font-bold text-ink">Auto-Outreach Rules</h3>
              <p className="text-[11px] text-ink-muted">Automatically email verified, high-intent prospects the moment they qualify</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-muted hover:bg-white"><X className="h-4 w-4" /></button>
        </div>

        <div className="space-y-4">
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line/70 bg-sky/60 p-3">
            <div>
              <div className="text-xs font-bold text-ink">Auto-Send Mode</div>
              <div className="text-[11px] text-ink-muted">Dispatch the moment a lead verifies</div>
            </div>
            <button
              type="button"
              onClick={() => setEnabled(!enabled)}
              className={cx('relative inline-flex h-6 w-11 items-center rounded-full transition', enabled ? 'bg-brand' : 'bg-line')}
            >
              <span className={cx('inline-block h-5 w-5 rounded-full bg-white shadow transition', enabled ? 'translate-x-5.5' : 'translate-x-0.5')} />
            </button>
          </label>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="font-semibold text-ink">Minimum intent score</span>
              <span className="font-bold text-brand-dark">≥ {threshold}</span>
            </div>
            <input type="range" min={2} max={10} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="w-full accent-brand" />
            <div className="flex justify-between text-[10px] text-ink-muted"><span>2 (permissive)</span><span>10 (elite only)</span></div>
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="font-semibold text-ink">Pacing delay between dispatches</span>
              <span className="font-bold text-brand-dark">{pacing}s</span>
            </div>
            <input type="range" min={0} max={30} value={pacing} onChange={(e) => setPacing(Number(e.target.value))} className="w-full accent-brand" />
            <div className="text-[10px] text-ink-muted">Throttles consecutive sends for inbox deliverability.</div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Pill tone={config?.dry_run ? 'brand' : 'red'}>{config?.dry_run ? 'Sandbox dry-run' : 'LIVE SMTP'}</Pill>
            <Pill tone="slate">{config?.active_senders ?? 0} senders</Pill>
            {config?.force_dry_run && <Pill tone="amber">OUTREACH_DRY_RUN=true</Pill>}
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button className={btn.ghost} onClick={onClose}>Cancel</button>
          <button className={btn.primary} onClick={save} disabled={saving}><Save className="h-3.5 w-3.5" /> Save</button>
        </div>
      </div>
    </div>
  );
}
