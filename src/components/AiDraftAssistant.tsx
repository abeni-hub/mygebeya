import React, { useEffect, useState } from 'react';
import { ExternalLink, RotateCcw, Sparkles } from 'lucide-react';
import { fetchAiStatus, generateAiProductDraft } from '@/lib/api';
import { cn } from '@/lib/format';
import type {
  AiProductDraftLanguage,
  AiProductDraftResult,
  AiStatusData,
  ProductPhoto,
} from '@/types';

const LANG_OPTIONS: { value: AiProductDraftLanguage; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'bilingual', label: 'EN + አማርኛ' },
  { value: 'am', label: 'አማርኛ' },
];

export function AiDraftAssistant({
  photos,
  hintName,
  sellingPrice,
  onBeforeApply,
  onApply,
  onUndo,
  canUndo,
}: {
  photos: ProductPhoto[];
  hintName: string;
  sellingPrice?: number;
  onBeforeApply?: () => void;
  onApply: (draft: AiProductDraftResult) => void;
  onUndo?: () => void;
  canUndo?: boolean;
}) {
  const [status, setStatus] = useState<AiStatusData | null>(null);
  const [language, setLanguage] = useState<AiProductDraftLanguage>('en');
  const [loading, setLoading] = useState(false);
  const [lastMeta, setLastMeta] = useState<AiProductDraftResult['meta'] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetchAiStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const coverPhoto = photos.find((p) => p.isMain) ?? photos[0] ?? null;

  const runAiDraft = async () => {
    if (loading || !coverPhoto) return;
    setLoading(true);
    setError('');
    try {
      const draft = await generateAiProductDraft({
        photo: coverPhoto,
        hintName,
        sellingPrice,
        language,
      });
      onBeforeApply?.();
      onApply(draft);
      setLastMeta(draft.meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate AI listing right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-accent-border bg-accent-soft/60 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Sparkles size={14} className="text-accent shrink-0" />
            <span className="text-xs sm:text-sm font-semibold text-ink">
              AI Photo Assistant
            </span>
            <span className="rounded-full border border-accent-border bg-surface px-2 py-0.5 text-[10px] font-medium text-accent">
              Gemini Free Tier
            </span>
          </div>
          <p className="text-[11px] sm:text-xs text-ink-secondary mt-0.5 leading-snug">
            Inspects your cover photo to auto-fill product name, category, brand, tags, description &amp; Telegram caption.
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="grid grid-cols-3 sm:inline-flex rounded-lg border border-edge bg-surface p-0.5 gap-0.5 shrink-0">
          {LANG_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setLanguage(opt.value)}
              className={cn(
                'px-2.5 h-8 rounded-md text-xs font-medium transition-colors whitespace-nowrap',
                language === opt.value
                  ? 'bg-primary text-primary-fg'
                  : 'text-ink-secondary hover:text-ink',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {canUndo && onUndo && (
            <button
              type="button"
              className="btn-secondary btn-sm h-9 px-3"
              onClick={() => {
                onUndo();
                setLastMeta(null);
              }}
            >
              <RotateCcw size={13} /> Undo
            </button>
          )}
          <button
            type="button"
            className="btn-primary btn-sm h-9 px-3.5 w-full sm:w-auto"
            disabled={!coverPhoto || loading}
            onClick={() => void runAiDraft()}
          >
            <Sparkles size={14} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Analyzing photo...' : 'Auto-fill with Gemini AI'}
          </button>
        </div>
      </div>

      {!coverPhoto && (
        <p className="text-[11px] text-ink-muted">
          Upload or select at least one product photo above to run AI photo recognition.
        </p>
      )}

      {lastMeta && (
        <p className="text-[11px] text-success font-medium">
          Filled via {lastMeta.model} · {(lastMeta.latencyMs / 1000).toFixed(2)}s · {lastMeta.totalTokens} tokens
        </p>
      )}

      {status && !status.configured && !error && (
        <div className="rounded-lg border border-edge bg-surface px-3 py-2 text-[11px] text-ink-secondary flex flex-wrap items-center justify-between gap-2">
          <span>
            Setup needed: add a free <code className="font-mono">GEMINI_API_KEY</code> in <code className="font-mono">backend/.env</code>.
          </span>
          <a
            href={status.setupUrl || 'https://aistudio.google.com/apikey'}
            target="_blank"
            rel="noreferrer"
            className="text-accent font-medium inline-flex items-center gap-1 hover:underline shrink-0"
          >
            Get free key <ExternalLink size={11} />
          </a>
        </div>
      )}

      {error && (
        <p className="text-xs text-danger rounded-lg border border-edge bg-danger-soft px-3 py-2" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
