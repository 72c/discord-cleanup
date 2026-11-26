// A tiny hyperscript so views read as structure rather than as DOM plumbing.

import { ICONS } from './icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * `h('div.row.is-open', { onClick }, child, child)`
 *
 * Tag supports `.class` and `#id` shorthand. Props are applied as attributes,
 * except: `class`/`className`, `text`, `style` (object), `dataset` (object),
 * `on*` handlers, and `ref` (called with the node).
 */
export function h(tag, props = null, ...children) {
  const [name, ...tokens] = String(tag).split(/(?=[.#])/);
  const el = document.createElement(name || 'div');

  for (const token of tokens) {
    if (token[0] === '#') el.id = token.slice(1);
    else el.classList.add(token.slice(1));
  }

  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class' || key === 'className') el.classList.add(...String(value).split(/\s+/).filter(Boolean));
      else if (key === 'text') el.textContent = value;
      else if (key === 'style') Object.assign(el.style, value);
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key === 'ref') value(el);
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key in el && typeof el[key] !== 'object') el[key] = value;
      else el.setAttribute(key, value === true ? '' : value);
    }
  }

  append(el, children);
  return el;
}

function append(parent, children) {
  for (const child of children) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) append(parent, child);
    else parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/**
 * Builds an inline SVG glyph.
 *
 * Inline rather than an `<svg><use>` sprite because the panel renders inside a
 * shadow root, where a reference to a symbol defined in the page document does
 * not resolve.
 */
export function icon(name, size = 16, stroke = 1.7) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', stroke);
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.flex = 'none';
  svg.innerHTML = ICONS[name] ?? ICONS.info;
  return svg;
}

/**
 * Null-safe `append`.
 *
 * `Element.append(null)` inserts the literal text "null", which is exactly the
 * wrong behaviour for the `cond ? node : null` idiom this codebase uses
 * everywhere. Use this instead of `.append()` wherever a child may be absent.
 */
export function add(parent, ...children) {
  append(parent, children);
  return parent;
}

export const $ = (selector, root = document) => root.querySelector(selector);

export function clear(node) {
  node.replaceChildren();
  return node;
}
