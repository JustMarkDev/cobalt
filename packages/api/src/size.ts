/** A size the way people say it: decimal, and as short as it can be. */
export const bytesText = (n: number): string =>
  n >= 1e9
    ? `${+(n / 1e9).toFixed(2)} GB`
    : n >= 1e6
      ? `${+(n / 1e6).toFixed(1)} MB`
      : `${Math.ceil(n / 1e3)} kB`
