// Runs inside a recipe website, from the iPhone Shortcut. It must stand alone: its source text is
// what gets copied into the Shortcut.

export const MARK = 'RECIPE-BOOK:1:';

function grab(document, address) {
  const clean = node => (node.getAttribute('content') || node.innerText || node.textContent || '').trim();
  const data = {
    url: (document.querySelector('link[rel=canonical]') || {}).href || address,
    title: document.title,
    ld: Array.from(document.querySelectorAll('script[type*="ld+json"]'))
      .map(s => s.textContent).filter(t => /"Recipe"/.test(t)),
  };
  if (!data.ld.length) {
    const root = document.querySelector('[itemtype*="schema.org/Recipe"]');
    if (root) {
      const all = name => Array.from(root.querySelectorAll('[itemprop~="' + name + '"]'));
      data.micro = {
        name: all('name').map(clean)[0],
        recipeYield: all('recipeYield').map(clean)[0],
        recipeCategory: all('recipeCategory').map(clean)[0],
        recipeIngredient: all('recipeIngredient').concat(all('ingredients')).map(clean),
        recipeInstructions: all('recipeInstructions').map(clean),
      };
    }
    data.text = ((document.querySelector('main, article') || document.body).innerText || '').slice(0, 60000);
  }
  return data;
}

export const GRABBER = `${grab}
completion(${JSON.stringify(MARK)} + JSON.stringify(grab(document, location.href)));`;
