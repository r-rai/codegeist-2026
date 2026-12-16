import { describe, expect, it } from 'vitest';
import { markdownTablesToHtml } from '../../frontend/src/lib/clipboard';

describe('setup-card clipboard HTML', () => {
  it('turns blank-line separated GFM tables into HTML tables with header cells, escaping text', () => {
    const html = markdownTablesToHtml('| A | B |\n| :--- | :--- |\n| x<y | $1 |\n\n| C |\n| --- |\n| z |');
    expect(html).toBe(
      '<table><tbody><tr><th>A</th><th>B</th></tr><tr><td>x&lt;y</td><td>$1</td></tr></tbody></table>' +
        '<p></p><table><tbody><tr><th>C</th></tr><tr><td>z</td></tr></tbody></table>',
    );
  });
});
