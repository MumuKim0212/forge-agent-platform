/** An id that an operator may need and nobody reads. Eight characters show; the whole id stays in the
 * text, so it can still be selected, searched for and read out. */
export function ShortId({ children }: { children: string }) {
  return (
    <span
      title={children}
      className="inline-block max-w-[9ch] truncate align-bottom font-mono text-[11px] leading-5 text-slate-500 dark:text-slate-400"
    >
      {children}
    </span>
  );
}
