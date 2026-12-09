(function (root, factory) {
  const commonJS = typeof module === 'object' && module.exports;
  const api = factory(commonJS ? require('./context.js') : root.AutoTexContext);
  if (commonJS) module.exports = api;
  root.AutoTeXMathify = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Context) {
  'use strict';

  const sizing = /^\\(?:left|right|middle|[bB]igg?[lrm]?)$/;
  const operator = /^(?:[+\-*/=<>:,;]|\\(?:pm|mp|times|div|cdot|leq?|geq?|neq?|approx|sim|in|notin|mid|land|lor|to|mapsto|implies|iff))$/;
  const spacing = /^\\(?:[ ,!:;>]|quad|qquad|enspace|thinspace|medspace|thickspace)$/;
  const closers = new Map([['(', ')'], ['[', ']'], ['{', '}'], ['\\{', '\\}'],
    ['\\langle', '\\rangle'], ['\\lbrace', '\\rbrace'], ['\\lvert', '\\rvert'], ['\\lVert', '\\rVert']]);
  const ends = new Set(closers.values());

  function changes(text) {
    const { clean, regions, textRanges } = Context.analyzeDocument(text);
    // Treat an opaque text argument as one operand, so its surrounding bars
    // can still pair even though its contents are masked by the context parser.
    const pieces = [];
    let previous = 0;
    for (const range of textRanges) {
      pieces.push(clean.slice(previous, range.commandStart), 'x');
      previous = range.commandStart + 1;
    }
    pieces.push(clean.slice(previous));
    const source = pieces.join('');
    const edits = [];
    for (const region of regions) {
      // An unfinished math opener can make the rest of the document look like math.
      if (region.closed) scan(source.slice(region.start, region.end), region.start, edits);
    }
    return edits.sort((a, b) => a.from - b.from);
  }

  function scan(source, offset, edits) {
    // Consume a control symbol as one token: \| is a norm delimiter, and \\
    // ends a row even when the next character is an absolute-value bar.
    const tokens = /\\(?:begin|end)\s*\{([^{}]+)\}|\\[A-Za-z]+|\\.|[^\s]/g;
    const nextAtom = /\s*[A-Za-z0-9]/y, script = /\s*[_^]/y;
    const ahead = new RegExp(tokens.source, 'g');
    const stack = [];
    let match, size = '', expectOperand = true;

    function insert(at, command) {
      edits.push({ from: offset + at, to: offset + at, insert: command });
    }

    // In |2|x|| the bar after 2 starts an inner absolute value. Look for
    // its closing bar followed by the outer closer. Reuse the tokenizer so
    // escaped norms, operators and alignment boundaries keep their meanings.
    function barAfterOperand(outer) {
      ahead.lastIndex = tokens.lastIndex;
      let first = true, innerClosed = false, right = false, next;
      while ((next = ahead.exec(source))) {
        const token = next[0];
        if (spacing.test(token)) continue;
        if (next[1] || token === '&' || token === '\\\\' || token === '\\cr') break;
        if (first && (operator.test(token) || ends.has(token) || token === '|' || sizing.test(token) ||
            token === '_' || token === '^')) break;
        first = false;
        if (token === '\\right') { right = true; continue; }
        if (token === '|') {
          if (innerClosed) return 'open';
          // A single intervening bar in \left|A | B\right| is a separator.
          if (right) return outer.size === '\\left' ? 'separator' : 'close';
          innerClosed = true;
        } else if (right || (innerClosed && outer.size !== '\\left')) break;
      }
      return 'close';
    }

    function pair(open, close) {
      if (open.token !== '(' && open.token !== '|') return;
      if (open.size && open.size !== '\\left' || close.size && close.size !== '\\right') return;
      // In a|b|c, both bars may mean "divides". Avoid treating them as a pair.
      nextAtom.lastIndex = close.at + 1;
      if (open.token === '|' && !open.size && !close.size && open.afterAtom && nextAtom.test(source)) return;
      if (!open.size) insert(open.at, '\\left');
      if (!close.size) insert(close.at, '\\right');
    }

    while ((match = tokens.exec(source))) {
      const token = match[0];
      if (sizing.test(token)) { size = token; continue; }
      if (spacing.test(token)) continue;
      const current = { token, at: match.index, size, afterAtom: !expectOperand };
      size = '';

      if (match[1]) {
        if (token.startsWith('\\begin')) {
          stack.push({ environment: match[1] });
          // Vertical lines in an array column specification are table rules.
          if (match[1] === 'array') {
            const spec = /\s*(?:\[[^\]]*\]\s*)?\{(?:[^{}]|\{[^{}]*\})*\}/y;
            spec.lastIndex = tokens.lastIndex;
            if (spec.exec(source)) tokens.lastIndex = spec.lastIndex;
          }
          expectOperand = true;
        } else {
          while (stack.length && stack.pop().environment !== match[1]) { /* discard unfinished pairs */ }
          expectOperand = false;
        }
        continue;
      }
      if (token === '&' || token === '\\\\' || token === '\\cr') {
        // TeX requires the two sides of a sized pair in the same alignment cell.
        while (stack.length && !stack.at(-1).environment) stack.pop();
        expectOperand = true;
        continue;
      }
      if (current.size === '\\middle' || /m$/.test(current.size)) { expectOperand = true; continue; }
      if (token === '}') {
        // An unfinished delimiter in one argument cannot close outside it.
        while (stack.length && !stack.at(-1).environment && stack.pop().token !== '{') { /* discard */ }
        expectOperand = false;
        continue;
      }
      const top = stack.at(-1);
      if (token === '|' && current.size !== '\\right') {
        // A lone bar with limits is evaluation or restriction, e.g. f|_{x=0}.
        script.lastIndex = tokens.lastIndex;
        if (!current.size && top?.token !== '|' && script.test(source)) continue;
        const role = !current.size && top?.token === '|' && !expectOperand ? barAfterOperand(top) : null;
        if (role === 'separator') { expectOperand = true; continue; }
        const opening = current.size === '\\left' || /l$/.test(current.size) || role === 'open';
        if (!opening && top?.token === '|' && (!expectOperand || /r$/.test(current.size))) {
          pair(stack.pop(), current);
          expectOperand = false;
        } else {
          stack.push(current);
          expectOperand = true;
        }
        continue;
      }
      if (current.size === '\\left' || closers.has(token)) {
        stack.push(current);
        expectOperand = true;
      } else if (current.size === '\\right' || ends.has(token)) {
        // Discard lone conditional/set-builder bars inside an enclosing group.
        // An explicit right delimiter can also close an invisible or mixed left.
        while (stack.at(-1)?.token === '|' && token !== '|' && !stack.at(-1).size) stack.pop();
        const open = stack.at(-1);
        if (open && !open.environment && (closers.get(open.token) === token ||
            (open.token === '|' && token === '|') || (open.size === '\\left' && current.size === '\\right'))) {
          stack.pop();
          pair(open, current);
        }
        expectOperand = false;
      } else {
        expectOperand = operator.test(token);
      }
    }
  }

  return { changes };
});
