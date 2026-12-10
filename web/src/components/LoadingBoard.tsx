const TINTS = ['card-tint-blue', 'card-tint-mint', 'card-tint-pink', 'card-tint-lilac', 'card-tint-slate', 'card-tint-peach'];

/** Placeholder cards in the real cards' colours, so the board shows its shape while the roles load. */
export function LoadingBoard() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
        {TINTS.map((tint, i) => (
          <div key={tint} className={`${tint} skeleton-card flex min-h-[320px] flex-col rounded-2xl border border-black/5 p-5 sm:p-6`} style={{ animationDelay: `${i * 120}ms` }}>
            <div className="mb-5 flex items-start justify-between">
              <div className="skeleton-bar h-12 w-12 rounded-full" />
              <div className="skeleton-bar h-6 w-16 rounded-full" />
            </div>
            <div className="skeleton-bar mb-2 h-5 w-4/5 rounded-md" />
            <div className="skeleton-bar mb-6 h-5 w-3/5 rounded-md" />
            <div className="mb-2 flex gap-2"><div className="skeleton-bar h-6 w-16 rounded-lg" /><div className="skeleton-bar h-6 w-20 rounded-lg" /><div className="skeleton-bar h-6 w-24 rounded-lg" /></div>
            <div className="flex gap-2"><div className="skeleton-bar h-6 w-20 rounded-lg" /><div className="skeleton-bar h-6 w-14 rounded-lg" /></div>
            <div className="mt-auto flex gap-3"><div className="skeleton-bar h-11 flex-1 rounded-xl" /><div className="skeleton-bar h-11 flex-1 rounded-xl" /></div>
          </div>
        ))}
    </div>
  );
}
