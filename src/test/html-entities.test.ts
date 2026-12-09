import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripHtml, htmlToPlainText, decodeEntities } from '../sources/html.js';

test('decodeEntities handles numeric (decimal and hex) and named entities', () => {
  assert.equal(decodeEntities('a&#xa0;b&#160;c&nbsp;d'), 'a b c d');
  assert.equal(decodeEntities('caf&#233; &#x2013; &euro;5 &pound;3 &dollar;2'), 'café – €5 £3 $2');
  assert.equal(decodeEntities('R&amp;D &lt;b&gt; &quot;x&quot; &#39;y&#39; &apos;z&apos;'), 'R&D <b> "x" \'y\' \'z\'');
});

test('decodeEntities decodes once: &amp;lt; stays a literal &lt;', () => {
  assert.equal(decodeEntities('&amp;lt;'), '&lt;');
});

test('decodeEntities leaves invalid or unknown references alone', () => {
  assert.equal(decodeEntities('&#xZZ; &unknown; &#99999999;'), '&#xZZ; &unknown; &#99999999;');
});

test('stripHtml and htmlToPlainText both decode numeric entities and collapse the spaces', () => {
  assert.equal(stripHtml('<p>Hybrid&#xa0;&#xa0;role</p>'), 'Hybrid role');
  assert.match(htmlToPlainText('<p>Hybrid&#xa0;role &#x2013; Madrid</p>'), /Hybrid role – Madrid|Hybrid role – Madrid/);
});
