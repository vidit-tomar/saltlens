interface SaltLensLogoProps {
  className?: string;
}

export function SaltLensLogo({ className = 'h-8 w-8' }: SaltLensLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="sl-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#236E61" />
          <stop offset="100%" stopColor="#144940" />
        </linearGradient>
        <linearGradient id="sl-glass" x1="16" y1="16" x2="39" y2="39" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DDEAE3" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#5C9E89" stopOpacity="0.1" />
        </linearGradient>
      </defs>

      <rect width="64" height="64" rx="16" fill="url(#sl-bg)" />
      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="15"
        stroke="#FAF5EB"
        strokeOpacity="0.18"
        strokeWidth="1.5"
      />

      <circle cx="27.5" cy="27.5" r="13.5" fill="url(#sl-glass)" />

      <g transform="translate(27.5 27.5) rotate(-35)">
        <rect x="-6.5" y="-3.2" width="13" height="6.4" rx="3.2" fill="#FAF5EB" fillOpacity="0.95" />
        <path d="M0 -3.2 H3.3 A3.2 3.2 0 0 1 3.3 3.2 H0 Z" fill="#89BFA9" />
      </g>

      <path
        d="M19.5 23.2 A9.5 9.5 0 0 1 27.5 18"
        stroke="#EFE6D5"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeOpacity="0.88"
      />

      <circle cx="27.5" cy="27.5" r="14.5" stroke="#FAF5EB" strokeWidth="4" />

      <path
        d="M38.3 38.3 L49.5 49.5"
        stroke="#FAF5EB"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  );
}
