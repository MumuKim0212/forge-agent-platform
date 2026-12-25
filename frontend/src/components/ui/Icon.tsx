/** One drawing per meaning, 24×24, one stroke weight. The shape is never the only carrier of the
 * meaning: every icon sits beside the words that say it. */
const PATHS = {
  projects: "M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z",
  request: "M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5zM13.5 7l3.5 3.5",
  notice: "M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5a2.2 2.2 0 0 0 4 0",
  build: "M13.5 10.5l-9 9M10.5 7.5L14 4l6 6-3.5 3.5z",
  preview: "M3 12s3.2-6 9-6 9 6 9 6-3.2 6-9 6-9-6-9-6zM9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
  policy: "M12 3.5l7 2.5v5.5c0 4.2-2.8 7.4-7 9-4.2-1.6-7-4.8-7-9V6zM9 12l2.2 2.2 4-4.4",
  approval: "M6.8 8a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0M4 19.5c.6-3.4 3-5.2 6-5.2 1 0 1.9.2 2.7.6M14.5 17.5l2 2 4-4.5",
  deployment: "M12 15.5V4.5M7.5 9L12 4.5 16.5 9M4.5 14.5v5h15v-5",
  admin: "M4.5 8H13M17 8h2.5M4.5 16H7M11 16h8.5M13 8a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 16a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  error: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 8v4.5M12 16v.01",
  warning: "M12 4.5l8.5 15h-17zM12 10.5v4M12 17v.01",
  success: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M8.5 12.2l2.4 2.4 4.6-4.8",
  info: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 11.5V16M12 8v.01",
  external: "M8 16l9-9M10 7h7v7",
} as const;

export type IconName = keyof typeof PATHS;

/** `className` replaces the default size, so a caller that sizes it names both sides. */
export function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
