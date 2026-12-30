import { beforeAll, describe, expect, it } from 'vitest';
import { accessibleName, controlRole } from '@/dom/accessibility';

beforeAll(() => {
  // jsdom has no layout.
  Element.prototype.checkVisibility = () => true;
});

function target(html: string): Element {
  document.body.innerHTML = html;
  const element = document.querySelector('[data-t]');
  if (!element) throw new Error('No target');
  return element;
}

describe('controlRole', () => {
  it.each([
    ['<a data-t href="/x">x</a>', 'link'],
    ['<a data-t>x</a>', null],
    ['<button data-t></button>', 'button'],
    ['<input data-t>', 'textbox'],
    ['<input data-t type="search">', 'searchbox'],
    ['<input data-t type="checkbox">', 'checkbox'],
    ['<input data-t type="checkbox" role="switch">', 'switch'],
    ['<input data-t type="hidden">', null],
    ['<input data-t type="submit">', 'button'],
    ['<input data-t type="date">', 'date'],
    ['<select data-t></select>', 'combobox'],
    ['<select data-t multiple></select>', 'listbox'],
    ['<div data-t role="tab"></div>', 'tab'],
    ['<div data-t role="presentation"></div>', null],
    ['<div data-t contenteditable="true"></div>', 'textbox'],
    ['<div data-t tabindex="0"></div>', 'clickable'],
    ['<div data-t tabindex="-1"></div>', null],
    ['<p data-t>x</p>', null],
  ])('%s is %s', (html, role) => {
    expect(controlRole(target(html))).toBe(role);
  });
});

describe('accessibleName', () => {
  it.each([
    [
      '<b id="a">First</b><b id="b">name</b><input data-t aria-labelledby="a b" aria-label="no">',
      'First name',
    ],
    ['<button data-t aria-label="Close"><svg></svg></button>', 'Close'],
    ['<label for="e">Email</label><input data-t id="e" placeholder="no">', 'Email'],
    ['<input data-t placeholder="Search">', 'Search'],
    ['<input data-t type="submit" value="Send">', 'Send'],
    ['<a data-t href="/"><img alt="Home"> page</a>', 'Home page'],
    [
      '<button data-t>  Add <span style="display:none">hidden</span>\n to cart </button>',
      'Add to cart',
    ],
    [
      '<button data-t>Buy <i style="opacity:0">x</i><i style="visibility:hidden">y</i></button>',
      'Buy',
    ],
    ['<button data-t title="Bold"></button>', 'Bold'],
    ['<a data-t href="/"><div title="upvote"></div></a>', 'upvote'],
    ['<button data-t></button>', ''],
  ])('%s → %s', (html, name) => {
    expect(accessibleName(target(html))).toBe(name);
  });

  it('never includes what the user typed into a nested field', () => {
    const box = target('<label><input data-t type="checkbox"> Tip <input value="private"></label>');
    expect(accessibleName(box)).toBe('Tip');
  });
});
