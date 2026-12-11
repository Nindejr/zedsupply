const { readFileSync } = require('node:fs');

const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const tags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function accessibilityViolations(page, selector) {
  await page.evaluate(axeSource);
  return page.evaluate(async ({ selector, tags }) => {
    // Start each scan at the same scroll position so the sticky header does not obscure a previously used control.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const { violations } = await axe.run(selector ?? document, {
      runOnly: { type: 'tag', values: tags }
    });
    return violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary }))
    }));
  }, { selector, tags });
}

module.exports = { accessibilityViolations };
