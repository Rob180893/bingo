export function HandPenIcon({
  className = 'h-5 w-5',
  strokeWidth = 2,
}: {
  className?: string;
  strokeWidth?: number | string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* Caneta */}
      <path d="M17.5 3.5a1.8 1.8 0 0 1 2.5 2.5L9.5 16.5l-3.5 1 1-3.5L17.5 3.5z" />
      {/* Polegar segurando */}
      <path d="M11 9.5c-1.5-.7-3.1.2-3.4 1.8-.2.8.2 1.6.9 2.1" />
      {/* Mão / dedos */}
      <path d="M13 13l3.6 1.2c1.4.5 2.4 1.8 2.4 3.3V20a1 1 0 0 1-1 1h-7.2c-1.1 0-2.1-.6-2.6-1.6L7.5 18" />
      {/* Traço de escrita */}
      <path d="M3 21h3.5" />
    </svg>
  );
}
