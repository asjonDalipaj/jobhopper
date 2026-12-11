const FACES = ['face-peach', 'face-sky', 'face-aqua', 'face-lime', 'face-sky', 'face-peach'];

/** Placeholder cards with the real cards' coloured tops, so the board shows its shape while the roles load. */
export function LoadingBoard() {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
      {FACES.map((face, i) => (
        <div key={i} className="skeleton-card flex min-h-[320px] flex-col overflow-hidden rounded-[26px] border-2 border-line bg-surface" style={{ animationDelay: `${i * 120}ms` }}>
          <div className={`${face} grid h-28 place-items-center bg-[var(--face)]`}>
            <div className="skeleton-bar h-[60px] w-[60px] rounded-[18px]" />
          </div>
          <div className="flex flex-1 flex-col gap-3 p-5">
            <div className="skeleton-bar h-3 w-1/3 rounded-md" />
            <div className="skeleton-bar h-5 w-4/5 rounded-md" />
            <div className="skeleton-bar h-5 w-3/5 rounded-md" />
            <div className="flex gap-2"><div className="skeleton-bar h-6 w-16 rounded-full" /><div className="skeleton-bar h-6 w-20 rounded-full" /></div>
            <div className="mt-auto flex gap-3"><div className="skeleton-bar h-11 flex-1 rounded-full" /><div className="skeleton-bar h-11 flex-1 rounded-full" /></div>
          </div>
        </div>
      ))}
    </div>
  );
}
