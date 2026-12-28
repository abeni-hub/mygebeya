import React, { useState } from 'react';
import { Tag } from 'lucide-react';
import { Field } from './Dialog';
import { cn } from '@/lib/format';
import { PRESET_SOURCE_TAGS } from '@/lib/product';

export function ProductTagsInput({
  brand,
  onBrandChange,
  tags,
  onTagsChange,
}: {
  brand: string;
  onBrandChange: (next: string) => void;
  tags: string[];
  onTagsChange: (next: string[]) => void;
}) {
  const [customTag, setCustomTag] = useState('');

  const allSuggestions = Array.from(new Set([...PRESET_SOURCE_TAGS, ...tags]));

  const toggleTag = (tag: string) => {
    const exists = tags.some((t) => t.toLowerCase() === tag.toLowerCase());
    if (exists) {
      onTagsChange(tags.filter((t) => t.toLowerCase() !== tag.toLowerCase()));
    } else {
      onTagsChange([...tags, tag]);
    }
  };

  const addCustomTag = () => {
    const clean = customTag.trim();
    if (!clean) return;
    if (!tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      onTagsChange([...tags, clean]);
    }
    setCustomTag('');
  };

  return (
    <div className="rounded-xl border border-edge bg-surface-muted/60 p-3.5 space-y-3">
      <div className="flex items-center gap-1.5 text-sm font-medium text-ink">
        <Tag size={15} className="text-accent shrink-0" />
        Brand &amp; Source tags (optional)
      </div>

      <Field label="Brand (optional)">
        <input
          className="input h-9 text-sm"
          value={brand}
          onChange={(e) => onBrandChange(e.target.value)}
          placeholder="e.g. Lattafa, Rolex, Fossil, Ibraq..."
        />
      </Field>

      <div>
        <span className="label">Source / Collection tags</span>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {allSuggestions.map((t) => {
            const on = tags.some((x) => x.toLowerCase() === t.toLowerCase());
            return (
              <button
                key={t}
                type="button"
                onClick={() => toggleTag(t)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                  on
                    ? 'bg-primary text-primary-fg border-primary'
                    : 'bg-surface text-ink-secondary border-edge hover:border-edge-strong hover:text-ink',
                )}
              >
                {t}
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <input
            className="input h-9 text-xs flex-1"
            value={customTag}
            onChange={(e) => setCustomTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomTag();
              }
            }}
            placeholder="Add custom tag (e.g. Outsourced Watches)..."
          />
          <button type="button" className="btn-secondary btn-sm shrink-0" onClick={addCustomTag}>
            Add tag
          </button>
        </div>
      </div>
    </div>
  );
}
