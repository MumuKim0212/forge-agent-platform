/** The product's name with its mark, an anvil in ember. Drawn on the dark brand surfaces of the shell
 * and the sign-in pages; `favicon.svg` is the same shape. */
export function BrandMark() {
  return (
    <span className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-white">
      <svg aria-hidden="true" viewBox="3 8 26 17" className="h-[1.05rem] w-auto shrink-0 fill-ember">
        <path d="M4 11.2h7V9.4h17v4.2c-4.2.3-6.6 2.2-7 5.6h2.4v4.4H10.6v-4.4H13c-.4-2.6-2.1-3.9-5.1-4.4-2.4-.4-3.7-1.4-3.9-3.6z" />
      </svg>
      Forge
    </span>
  );
}
