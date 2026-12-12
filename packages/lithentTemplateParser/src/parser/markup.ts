// A less-than sign in template text is literal until it introduces markup.
export function startsMarkup(source: string, offset: number): boolean {
  if (source[offset] !== '<') return false;
  if (source.startsWith('<!--', offset)) return true;
  const name = source[offset + 1] === '/' ? offset + 2 : offset + 1;
  return /[A-Za-z_$:>]/.test(source[name] ?? '');
}
