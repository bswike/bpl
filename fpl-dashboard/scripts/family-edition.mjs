// Preserve the private family additions when rebuilding from the original
// research archive. Treat the encrypted edition as data, never execute it here.
export function applyEdition(catalog, edition) {
  if (!edition) return catalog;
  if (edition.version !== 1) throw new Error('Unsupported family edition');
  let app = catalog.app;
  for (const [index, [match, replacement]] of edition.edits.entries()) {
    const at = app.indexOf(match);
    if (at < 0 || app.lastIndexOf(match) !== at) {
      throw new Error('Review private customization before repacking, change ' + index);
    }
    app = app.slice(0,at) + replacement + app.slice(at + match.length);
  }
  return {...catalog, app, css:catalog.css + '\n' + edition.css, edition};
}
