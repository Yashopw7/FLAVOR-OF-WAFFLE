import { useState } from 'react';
import { isSafeMediaUrl } from '../utils/pricing';

interface WaffleImageProps {
  src: string;
  alt: string;
  className?: string;
  loading?: 'eager' | 'lazy';
  style?: React.CSSProperties;
}

export function WaffleImage({
  src,
  alt,
  className = '',
  loading = 'lazy',
  style,
}: WaffleImageProps) {
  const [failed, setFailed] = useState(false);
  const safeSrc = isSafeMediaUrl(src) ? src : '';

  if (!safeSrc || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#2C1911] via-[#1D100B] to-[#120906] text-[#E9DCCB] p-6 text-center ${className}`}
        style={style}
      >
        <svg
          width="48"
          height="48"
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
          className="mb-3 opacity-70 text-[#D49B54]"
        >
          <rect x="6" y="6" width="36" height="36" rx="8" stroke="currentColor" strokeWidth="2" />
          <path d="M18 6V42M30 6V42M6 18H42M6 30H42" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        <span className="font-display text-sm tracking-tight opacity-90">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
      style={style}
    />
  );
}
