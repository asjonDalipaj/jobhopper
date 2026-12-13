import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainText } from './plainText.ts';

test('plain text passes through unchanged', () => {
  assert.equal(plainText('Build things.\n\nShip them.'), 'Build things.\n\nShip them.');
});

test('tags go, block ends become line breaks, list items get a bullet', () => {
  const html = '<div class="x"><p><strong>About Nebius:</strong></p><p>We build &amp; run clouds.</p><ul><li>Go</li><li>Rust</li></ul></div>';
  assert.equal(plainText(html), 'About Nebius:\n\nWe build & run clouds.\n\n• Go\n• Rust');
});

test('a double-encoded posting (escaped tags inside escaped text) is read as text, not markup', () => {
  assert.equal(plainText('&lt;p&gt;Hello&nbsp;there&lt;/p&gt;'), 'Hello there');
});

test('script and style bodies are dropped, numeric entities decoded, a bare < stays', () => {
  assert.equal(plainText('<style>p{}</style><script>alert(1)</script>5 &lt; 6 &#8211; ok &#x2019;'), "5 < 6 – ok ’");
});

test('empty and missing input give an empty string', () => {
  assert.equal(plainText(''), '');
  assert.equal(plainText(undefined), '');
});
