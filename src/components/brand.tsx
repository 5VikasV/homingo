export default function Brand({
  className = "",
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  return (
    <span className={`ns-brand ${className}`}>
      <svg
        className="ns-brand-mark"
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M5 28V8h7l12 20h7V8h-7v20L12 8H5"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="m25 5 3-3 3 3"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {!compact && (
        <span>
          nightshift<span className="ns-brand-dot">.</span>
        </span>
      )}
    </span>
  );
}
