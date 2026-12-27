import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeRaw from 'rehype-raw';
import rehypeKatex from 'rehype-katex';
import {isSafeUrl, rehypeSanitizeBlogHtml} from './sanitizeHast.mjs';

function runPlugin(children) {
  const tree = {type: 'root', children};
  rehypeSanitizeBlogHtml()(tree);
  return tree.children;
}

test('drops active and dangerous elements together with their contents', () => {
  const result = runPlugin([
    {
      type: 'element',
      tagName: 'script',
      properties: {},
      children: [{type: 'text', value: 'alert(1)'}],
    },
    {
      type: 'element',
      tagName: 'iframe',
      properties: {src: 'https://evil.example'},
      children: [{type: 'text', value: 'fallback'}],
    },
    {
      type: 'element',
      tagName: 'svg',
      properties: {onload: 'alert(1)'},
      children: [],
    },
    {
      type: 'element',
      tagName: 'style',
      properties: {},
      children: [{type: 'text', value: 'body { display: none; }'}],
    },
    {
      type: 'element',
      tagName: 'p',
      properties: {},
      children: [{type: 'text', value: 'Safe content'}],
    },
  ]);

  assert.equal(result.length, 1);
  assert.equal(result[0].tagName, 'p');
  assert.equal(result[0].children[0].value, 'Safe content');
});

test('strips event handler attributes and unsafe URL schemes', () => {
  const result = runPlugin([
    {
      type: 'element',
      tagName: 'img',
      properties: {
        src: '  JaVaScRiPt:alert(1)',
        alt: 'pic',
        onerror: 'alert(1)',
      },
      children: [],
    },
    {
      type: 'element',
      tagName: 'a',
      properties: {
        href: 'data:text/html,<script>alert(1)</script>',
        onclick: 'steal()',
        title: 'link',
      },
      children: [{type: 'text', value: 'Click'}],
    },
    {
      type: 'element',
      tagName: 'a',
      properties: {
        href: 'https://golangforall.in/blog',
        target: '_blank',
      },
      children: [{type: 'text', value: 'Safe link'}],
    },
  ]);

  assert.deepEqual(result[0].properties, {alt: 'pic'});
  assert.deepEqual(result[1].properties, {title: 'link'});
  assert.deepEqual(result[2].properties, {
    href: 'https://golangforall.in/blog',
    target: '_blank',
    rel: 'noopener noreferrer',
  });
});

test('preserves safe Markdown structure and GFM checkboxes while dropping other inputs', () => {
  const result = runPlugin([
    {
      type: 'element',
      tagName: 'h2',
      properties: {id: 'intro'},
      children: [{type: 'text', value: 'Intro'}],
    },
    {
      type: 'element',
      tagName: 'pre',
      properties: {},
      children: [
        {
          type: 'element',
          tagName: 'code',
          properties: {className: ['language-go']},
          children: [{type: 'text', value: 'fmt.Println("hi")'}],
        },
      ],
    },
    {
      type: 'element',
      tagName: 'input',
      properties: {type: 'checkbox', checked: true},
      children: [],
    },
    {
      type: 'element',
      tagName: 'input',
      properties: {type: 'password', name: 'pw'},
      children: [],
    },
  ]);

  assert.equal(result.length, 3);
  assert.equal(result[0].tagName, 'h2');
  assert.equal(result[1].children[0].properties.className[0], 'language-go');
  assert.deepEqual(result[2].properties, {
    type: 'checkbox',
    checked: true,
    disabled: true,
  });
});

test('renders article comparison classes through raw HTML sanitization', () => {
  const markdown = `
<div class="go-rust-comparison" style="display: block">
  <div class="go-rust-card"><img src="https://go.dev/blog/gopher/gopher.png" alt="Go Gopher" /></div>
  <div class="go-rust-vs">VS</div>
  <div class="go-rust-card"><img src="https://www.rust-lang.org/static/images/rust-logo-blk.svg" alt="Rust logo" /></div>
</div>`;
  const html = renderToStaticMarkup(React.createElement(ReactMarkdown, {
    rehypePlugins: [rehypeRaw, rehypeSanitizeBlogHtml],
  }, markdown));

  assert.match(html, /class="go-rust-comparison"/);
  assert.equal((html.match(/class="go-rust-card"/g) || []).length, 2);
  assert.match(html, /class="go-rust-vs">VS<\/div>/);
  assert.equal((html.match(/<img /g) || []).length, 2);
  assert.doesNotMatch(html, /style=/);
});

test('isSafeUrl allows expected schemes and rejects dangerous or protocol-relative URLs', () => {
  assert.equal(isSafeUrl('https://example.com'), true);
  assert.equal(isSafeUrl('http://example.com/a'), true);
  assert.equal(isSafeUrl('mailto:hi@example.com'), true);
  assert.equal(isSafeUrl('/blog?slug=test'), true);
  assert.equal(isSafeUrl('#heading'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('vbscript:msgbox(1)'), false);
  assert.equal(isSafeUrl('data:text/html,hi'), false);
  assert.equal(isSafeUrl('//evil.example/x.js'), false);
});

test('renders inline and display LaTeX math after sanitization while blocking raw math HTML', () => {
  const markdown = `
Inline: $E = mc^2$

$$
\\text{Speed} = \\frac{\\text{Distance}}{\\text{Time}}
$$

<math><mtext>raw-html-math</mtext></math>
`;
  const html = renderToStaticMarkup(React.createElement(ReactMarkdown, {
    remarkPlugins: [remarkMath],
    rehypePlugins: [rehypeRaw, rehypeSanitizeBlogHtml, rehypeKatex],
  }, markdown));

  assert.match(html, /class="katex-display"/);
  assert.match(html, /class="katex"/);
  assert.match(html, /Speed/);
  assert.match(html, /Distance/);
  assert.match(html, /Time/);
  assert.doesNotMatch(html, /raw-html-math/);
});

test('renders malformed LaTeX safely without throwing', () => {
  const html = renderToStaticMarkup(React.createElement(ReactMarkdown, {
    remarkPlugins: [remarkMath],
    rehypePlugins: [rehypeRaw, rehypeSanitizeBlogHtml, rehypeKatex],
  }, '$$\n\\frac{1}{\n$$'));

  assert.match(html, /katex-error/);
});
