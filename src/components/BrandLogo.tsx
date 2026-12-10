import { useState } from 'react';
import { cn } from '../lib/utils';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES = {
  sm: 'h-8 w-8 rounded-md',
  md: 'h-10 w-10 rounded-lg',
  lg: 'h-12 w-12 rounded-xl',
} as const;

export function BrandLogo({ size = 'md', className }: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      className={cn(
        'shrink-0 overflow-hidden bg-white border border-border/80 shadow-2xs flex items-center justify-center',
        SIZE_CLASSES[size],
        className
      )}
    >
      {!imgFailed ? (
        <img
          src="/src/assets/images/attendledger_logo_1796928761268.jpg"
          alt="AttendLedger emblem"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-contain p-0.5"
        />
      ) : (
        <svg
          viewBox="0 0 36 36"
          fill="none"
          aria-hidden="true"
          className="h-4/5 w-4/5"
        >
          <path
            d="M18 3L5 8.5V17.5C5 25.4 10.5 31.6 18 33.5C25.5 31.6 31 25.4 31 17.5V8.5L18 3Z"
            stroke="#4F46E5"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M12.5 18.5L16.2 22.2L24 14.2"
            stroke="#0F172A"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </div>
  );
}
