import { useState } from 'react';
import { Film } from 'lucide-react';

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}

export function SafeImage({ src, alt, className = '', fallbackTitle }: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#13161B] border border-white/[0.08] text-[#A1A8B6] p-6 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Film className="w-6 h-6 text-[#7B8494] mb-2" />
        <span className="text-xs font-medium text-[#F4F5F7] text-center">
          {fallbackTitle || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
