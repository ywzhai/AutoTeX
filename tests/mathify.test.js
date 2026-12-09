'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { changes } = require('../extension/mathify.js');

function check(input, expected = input) {
  const edits = changes(input);
  let out = '', last = 0;
  for (const { from, to, insert } of edits) {
    assert.equal(from, to);
    assert.ok(from >= last);
    out += input.slice(last, from) + insert;
    last = from;
  }
  out += input.slice(last);
  assert.equal(out, expected);
  assert.deepEqual(changes(out), [], 'Running Mathify again must leave the result unchanged');
}

test('Mathify restricts insertions to complete inline and display math regions', () => {
  for (const [open, close] of [['$', '$'], ['$$', '$$'], ['\\(', '\\)'], ['\\[', '\\]'],
    ['\\begin{equation*}', '\\end{equation*}'], ['\\begin{align}', '\\end{align}']]) {
    check('🙂 (text) |x| ' + open + 'a(x+y)+|z|' + close + ' (more)',
      '🙂 (text) |x| ' + open + 'a\\left(x+y\\right)+\\left|z\\right|' + close + ' (more)');
  }
  check('Unfinished $a(x+y) then (more) |text|');
  check('Cost \\$5.00 (sale) and \\$15.00 |text|');
});

test('Mathify preserves masked arguments, comments and verbatim examples', () => {
  check('\\verb+$a(x)$+ % $(y)$\n\\begin{verbatim}$|x|$\\end{verbatim}');
  check('$\\text{(prose) |words|}+\\operatorname{(f)}(x)% (comment) |z|\n+|y|\\label{(id)}$',
    '$\\text{(prose) |words|}+\\operatorname{(f)}\\left(x\\right)% (comment) |z|\n+\\left|y\\right|\\label{(id)}$');
});

test('Mathify pairs nested, adjacent and repeated absolute values and parentheses', () => {
  check('$|f(x+|y|)|+2|z||w|$ and $((a))$',
    '$\\left|f\\left(x+\\left|y\\right|\\right)\\right|+2\\left|z\\right|\\left|w\\right|$ and $\\left(\\left(a\\right)\\right)$');
  check('$|x+|y||+|x-y|$', '$\\left|x+\\left|y\\right|\\right|+\\left|x-y\\right|$');
  check('$\\left|2|x|\\right|+|x+2|y||$',
    '$\\left|2\\left|x\\right|\\right|+\\left|x+2\\left|y\\right|\\right|$');
  check('$\\left|2|x|+3\\right|$', '$\\left|2\\left|x\\right|+3\\right|$');
  check('$|x|\\cdot|y||z|$', '$\\left|x\\right|\\cdot\\left|y\\right|\\left|z\\right|$');
  check('$\\frac{(a)}{|b|}+\\sqrt{(c)}$', '$\\frac{\\left(a\\right)}{\\left|b\\right|}+\\sqrt{\\left(c\\right)}$');
});

test('Mathify preserves norms, manual sizes, mixed delimiters and existing sizing commands', () => {
  check('$\\|x\\|+\\left\\|y\\right\\|+\\bigl(a\\bigr)+\\Big|b\\Big|+\\left. f \\right|_0^1$');
  check('$\\left (x\\right )+\\left|y\\right|+\\left[0,1\\right)+\\left\\{a\\middle|b\\right\\}$');
  check('$\\left|A | B\\right|$');
  check('$\\left((x)\\right)+\\|y\\|+|z|$', '$\\left(\\left(x\\right)\\right)+\\|y\\|+\\left|z\\right|$');
  check('$\\left(x)+(y\\right)+\\left|z|+|w\\right|$',
    '$\\left(x\\right)+\\left(y\\right)+\\left|z\\right|+\\left|w\\right|$');
});

test('Mathify does not pair across math regions, braces, alignment rows, or columns', () => {
  check('$(x$ and $y)$ and $|x$ and $y|$ and $\\frac{(x}{y)}$ and $\\frac{(x}{y})$');
  check('\\begin{align} (a & b) \\\\ |x & y| \\\\|z| &= f(w) \\end{align}',
    String.raw`\begin{align} (a & b) \\ |x & y| \\\left|z\right| &= f\left(w\right) \end{align}`);
  check('$\\begin{array}{|c|c|} (x)&|y|\\end{array}$',
    '$\\begin{array}{|c|c|} \\left(x\\right)&\\left|y\\right|\\end{array}$');
});

test('Mathify leaves unmatched bars, conditional probabilities and simple divides chains alone', () => {
  check('$x|_{t=0}+y|_{t=1}$ and $a | b | c$');
  check('$a \\mid b + |x|$', '$a \\mid b + \\left|x\\right|$');
  check('$\\{x| |x|<1\\}$', '$\\{x| \\left|x\\right|<1\\}$');
  check('$|\\text{hello (world) |}|$', '$\\left|\\text{hello (world) |}\\right|$');
  check('$x|y+a$ and $a|b|c$ and $\\{x|x>0\\}$ and $f|_{x=0}$');
  check('$P(A|B)+P(C|D)+|x|$', '$P\\left(A|B\\right)+P\\left(C|D\\right)+\\left|x\\right|$');
  check('$\\{x : |x|<1\\}$', '$\\{x : \\left|x\\right|<1\\}$');
});
