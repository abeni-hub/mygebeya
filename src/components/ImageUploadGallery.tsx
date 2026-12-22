import { ChevronLeft, ChevronRight, Star, Upload, X } from 'lucide-react';
import { PHOTO_ANGLES, type PhotoAngle, type ProductPhoto } from '@/types';
import { cn, uid } from '@/lib/format';

export function ImageUploadGallery({
  photos,
  onChange,
  samplePhotos,
  showAnglePicker = false,
  uploadLabel = 'Upload photos',
  uploadVariant = 'secondary',
}: {
  photos: ProductPhoto[];
  onChange: (next: ProductPhoto[]) => void;
  samplePhotos?: { url: string; alt: string }[];
  showAnglePicker?: boolean;
  uploadLabel?: string;
  uploadVariant?: 'primary' | 'secondary';
}) {
  const primaryId = photos.find((p) => p.isMain)?.id ?? photos[0]?.id;

  const normalize = (list: ProductPhoto[], preferredPrimaryId = primaryId): ProductPhoto[] => {
    if (list.length === 0) return [];
    const targetId = list.some((p) => p.id === preferredPrimaryId) ? preferredPrimaryId : list[0].id;
    return list.map((p) => ({ ...p, isMain: p.id === targetId }));
  };

  const addFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: ProductPhoto[] = Array.from(files).map((file, idx) => ({
      id: uid('PH'),
      url: URL.createObjectURL(file),
      alt: file.name,
      angle: photos.length === 0 && idx === 0 ? 'Front' : 'Other',
      isMain: photos.length === 0 && idx === 0,
      file,
    }));
    onChange(normalize([...photos, ...added]));
  };

  const addSample = (url: string, alt: string) => {
    if (photos.some((p) => p.url === url)) return;
    const next: ProductPhoto = {
      id: uid('PH'),
      url,
      alt,
      angle: photos.length === 0 ? 'Front' : 'Other',
      isMain: photos.length === 0,
    };
    onChange(normalize([...photos, next]));
  };

  const remove = (id: string) => {
    const remaining = photos.filter((p) => p.id !== id);
    onChange(normalize(remaining, id === primaryId ? remaining[0]?.id : primaryId));
  };

  const setMain = (id: string) => {
    onChange(normalize(photos, id));
  };

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= photos.length) return;
    const copy = photos.slice();
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onChange(normalize(copy));
  };

  const setAngle = (id: string, angle: PhotoAngle) => {
    onChange(photos.map((p) => (p.id === id ? { ...p, angle } : p)));
  };

  return (
    <div className="space-y-3 min-w-0">
      {photos.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {photos.map((p, index) => {
            const isMain = p.id === primaryId;
            return (
              <div
                key={p.id}
                className={cn(
                  'rounded-xl border overflow-hidden bg-white flex flex-col min-w-0',
                  isMain ? 'border-brand-500 ring-1 ring-brand-500/40' : 'border-neutral-200',
                )}
              >
                <div className="relative aspect-square bg-neutral-100">
                  <img src={p.thumbnailUrl || p.url} alt={p.alt} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                  <button
                    type="button"
                    className="absolute top-1.5 right-1.5 bg-white/95 rounded-full p-1 text-neutral-700 hover:text-red-600 shadow"
                    onClick={() => remove(p.id)}
                    aria-label={`Remove photo ${p.alt}`}
                  >
                    <X size={13} />
                  </button>
                  {isMain ? (
                    <span className="absolute bottom-1.5 left-1.5 rounded-md bg-brand-600 text-white text-[10px] font-semibold px-1.5 py-0.5 flex items-center gap-1">
                      <Star size={10} fill="currentColor" /> Cover
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="absolute bottom-1.5 left-1.5 rounded-md bg-white/95 border border-neutral-200 text-neutral-700 hover:text-brand-700 text-[10px] font-medium px-1.5 py-0.5 shadow-sm"
                      onClick={() => setMain(p.id)}
                    >
                      Set cover
                    </button>
                  )}
                </div>

                {showAnglePicker && (
                  <select
                    className="w-full text-xs border-0 border-t border-neutral-100 py-1.5 px-2 bg-white focus:ring-0"
                    value={p.angle || 'Front'}
                    onChange={(e) => setAngle(p.id, e.target.value as PhotoAngle)}
                    aria-label={`Angle for ${p.alt}`}
                  >
                    {PHOTO_ANGLES.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                )}

                <div className="flex items-center justify-between border-t border-neutral-100 px-1.5 py-1 bg-neutral-50/70">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                    className="p-1 rounded hover:bg-neutral-200/70 disabled:opacity-30 text-neutral-600"
                    aria-label={`Move photo ${index + 1} left`}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span className="text-[11px] text-neutral-400 tabular-nums">#{index + 1}</span>
                  <button
                    type="button"
                    disabled={index === photos.length - 1}
                    onClick={() => move(index, 1)}
                    className="p-1 rounded hover:bg-neutral-200/70 disabled:opacity-30 text-neutral-600"
                    aria-label={`Move photo ${index + 1} right`}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-lg border border-dashed border-neutral-300 p-3 space-y-3 bg-neutral-50/50">
        <label className={cn(uploadVariant === 'primary' ? 'btn-primary' : 'btn-secondary', 'btn-sm w-fit cursor-pointer')}>
          <Upload size={14} /> {uploadLabel}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        {samplePhotos && samplePhotos.length > 0 && (
          <details>
            <summary className="text-xs text-neutral-500 cursor-pointer select-none">
              Or pick a sample catalog photo
            </summary>
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 mt-2">
              {samplePhotos.map((s) => (
                <button
                  key={s.url}
                  type="button"
                  className={cn(
                    'aspect-square rounded-md overflow-hidden border transition',
                    photos.some((p) => p.url === s.url)
                      ? 'border-brand-600 ring-2 ring-brand-500 opacity-60'
                      : 'border-neutral-200 hover:ring-2 hover:ring-brand-500',
                  )}
                  onClick={() => addSample(s.url, s.alt)}
                  aria-label={`Add photo ${s.alt}`}
                >
                  <img src={s.url} alt={s.alt} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
