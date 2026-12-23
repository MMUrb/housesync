/** Where they are in set-up: name, rent, housemates. */
export function SetupDots({ step }: { step: 1 | 2 | 3 }) {
  return (
    <div className="flex justify-end gap-1.5" role="img" aria-label={`Step ${step} of 3`}>
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className={`h-1.5 rounded-full transition-all ${
            step === n ? "w-5 bg-brand-600" : "w-1.5 bg-slate-200 dark:bg-white/15"
          }`}
        />
      ))}
    </div>
  );
}
