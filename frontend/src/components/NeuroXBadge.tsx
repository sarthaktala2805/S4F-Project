export default function NeuroXBadge() {
  return (
    <div
      data-testid="neurox-brand-mark"
      aria-label="Team NeuroX"
      className="inline-flex items-center select-none"
    >
      <svg
        width="126"
        height="28"
        viewBox="0 0 126 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="NeuroX"
        className="h-7 w-auto"
      >
        <defs>
          <linearGradient id="neuroxAccent" x1="0" y1="0" x2="126" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#22D3EE" />
            <stop offset="100%" stopColor="#34D399" />
          </linearGradient>
        </defs>
        <rect
          x="0.75"
          y="0.75"
          width="124.5"
          height="26.5"
          rx="8"
          fill="#060B1D"
          stroke="url(#neuroxAccent)"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        <path
          d="M11 20V8L19.5 20V8"
          stroke="url(#neuroxAccent)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="11" cy="8" r="1.6" fill="#22D3EE" />
        <circle cx="19.5" cy="20" r="1.6" fill="#34D399" />
        <path
          d="M25 10L31 18M31 10L25 18"
          stroke="#94A3B8"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <text
          x="39"
          y="18.2"
          fill="#E2E8F0"
          fontSize="12"
          fontWeight="700"
          letterSpacing="0.08em"
          fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
        >
          NEURO
        </text>
        <text
          x="89"
          y="18.2"
          fill="url(#neuroxAccent)"
          fontSize="12.5"
          fontWeight="800"
          fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
        >
          X
        </text>
      </svg>
    </div>
  );
}
