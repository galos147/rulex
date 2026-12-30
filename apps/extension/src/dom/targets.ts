import type { Point, SetValueRequest, TargetQuestion, TargetReport } from '@/actions/types';
import { accessibleName, controlRole } from './accessibility';
import { soundsConsequential } from './consequences';
import type { ElementRefs } from './element-refs';
import { fieldValue, isPrivate } from './fields';
import { clean, isEditable, isToggle, shadowRootOf, textOf } from './text';

const MAX_NAME = 80;
const SETTLE_MS = 50;

const PRIVATE_FIELD =
  'This is a private field. RULEX never fills in passwords, codes or card details; ask the user to do it.';
const IN_FRAME = 'RULEX can’t type into content embedded from another page. Ask the user to do it.';

/** Keys that only move around, wherever the focus is. */
const MOVING_KEYS =
  /^(Tab|Escape|Home|End|PageUp|PageDown|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/;

type Finding = Omit<TargetReport, 'document'>;

/** Checks an element right before RULEX uses it, and scrolls it into view. */
export async function inspectTarget(
  question: TargetQuestion,
  refs: ElementRefs,
): Promise<TargetReport> {
  return { ...(await inspect(question, refs)), document: refs.document };
}

async function inspect(question: TargetQuestion, refs: ElementRefs): Promise<Finding> {
  switch (question.use) {
    case 'type':
      return report(focusedElement(), null, typingRefusal(focusedElement()), false);
    case 'key':
      return inspectKey(question.key);
    default:
      break;
  }

  const { use, target } = question;
  if (!('ref' in target)) {
    if (target.x < 0 || target.y < 0 || target.x >= innerWidth || target.y >= innerHeight) {
      return report(null, null, 'That position is outside the visible page.', false);
    }
    const hit = elementAt(target);
    return report(
      hit,
      target,
      use === 'click' && hit ? clickRefusal(controlOf(hit)) : null,
      use === 'click' && isConsequential(hit),
    );
  }

  const element = refs.resolve(target.ref);
  if (!element) {
    const stale = `${target.ref} is stale or not found on the current page. Re-read the page to get fresh references.`;
    return report(null, null, stale, false);
  }
  element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

  if (element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true') {
    return report(element, null, 'It is disabled.', false);
  }
  if (use === 'set_value') {
    return report(element, null, valueRefusal(element), isConsequential(element));
  }
  const point = visibleCentre(element);
  if (!point) return report(element, null, 'It isn’t visible on the page.', false);
  const hit = elementAt(point);
  if (!hit || !belongsTo(hit, element)) {
    const cover = hit ? describe(hit) : 'something else';
    return report(element, null, `It is covered by ${cover}.`, false);
  }
  return report(
    // What the click really lands on, which can be a control inside the element.
    use === 'click' ? hit : element,
    point,
    use === 'click' ? clickRefusal(controlOf(hit)) : null,
    use === 'click' && (isConsequential(element) || isConsequential(hit)),
  );
}

/** Sets a field the way the page would see it from a user. Call only after `inspectTarget`. */
export function setValue({ ref, value }: SetValueRequest, refs: ElementRefs): string {
  const element = refs.resolve(ref);
  if (!element) throw new Error('The element is gone.');
  const refusal = valueRefusal(element);
  if (refusal) throw new Error(refusal);

  if (isToggle(element)) {
    // Some models write these as words.
    const checked = value === 'true' || (value === 'false' ? false : value);
    if (typeof checked !== 'boolean') throw new Error('Use true or false for this field.');
    if (element.type === 'radio' && !checked) throw new Error('Choose another option instead.');
    if (element.checked !== checked) element.click();
    if (element.checked !== checked) throw new Error('The page didn’t accept the change.');
    return `Now ${checked ? 'checked' : 'not checked'}.`;
  }

  const text = String(value);
  if (element instanceof HTMLSelectElement) {
    const options = [...element.options].filter(({ disabled }) => !disabled);
    const option =
      options.find((candidate) => clean(candidate.text) === clean(text)) ??
      options.find((candidate) => candidate.value === text);
    if (!option) throw new Error(`There is no option "${text}".`);
    element.value = option.value;
    option.selected = true;
  } else {
    const field = element as HTMLInputElement | HTMLTextAreaElement;
    const kind = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    field.focus();
    // Frameworks such as React notice a change only through the browser's own setter.
    Object.getOwnPropertyDescriptor(kind.prototype, 'value')?.set?.call(field, text);
  }
  element.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  const now = fieldValue(element) ?? '';
  return `The field now contains ${JSON.stringify(now.slice(0, 200))}.`;
}

function inspectKey(key: string): Finding {
  const element = focusedElement();
  if (MOVING_KEYS.test(key)) return report(element, null, null, false);
  if (element && isEmbedded(element)) return report(element, null, IN_FRAME, false);
  const typing = element !== null && isTextField(element);

  if (key === 'Enter') {
    return report(element, null, null, element === null || isEnterConsequential(element));
  }
  // Space presses buttons and changes checkboxes. Without a focus, the page decides what it does.
  if (key === ' ' && !typing) {
    return report(element, null, null, element === null || isConsequential(element));
  }
  if (typing) return report(element, null, typingRefusal(element), false);
  // Outside a field, single keys are shortcuts of the page, which can do anything.
  return report(element, null, null, true);
}

function isEnterConsequential(element: Element): boolean {
  const isButton = ['button', 'link'].includes(controlRole(element) ?? '');
  if (isButton || !(isTextField(element) || element instanceof HTMLInputElement)) {
    return isConsequential(element);
  }
  if (isConsequential(element)) return true;
  const isInput = element instanceof HTMLInputElement;
  const button =
    isInput || element instanceof HTMLTextAreaElement ? submitButton(element.form) : null;
  if (isSearchField(element)) {
    // Search buttons are often just an icon.
    return button !== null && accessibleName(button) !== '' && isConsequential(button);
  }
  // In a message box, Enter often sends. In a form, it presses the main button.
  return isInput && button ? isConsequential(button) : true;
}

function submitButton(form: HTMLFormElement | null): Element | null {
  const buttons =
    'button:not([type]), button[type="submit"], input[type="submit"], input[type="image"]';
  return form?.querySelector(buttons) ?? null;
}

function isSearchField(element: Element): boolean {
  const role = controlRole(element);
  // Boxes with several lines are for messages, unless they say otherwise.
  if (role === 'searchbox') return true;
  if (!(element instanceof HTMLInputElement) && role !== 'combobox') return false;
  return (
    element.closest('[role="search"], search') !== null ||
    /(?<![a-z])search(?![a-z])|חיפוש|suche|recherche|buscar|поиск|بحث|搜索|検索|검색/i.test(
      `${accessibleName(element)} ${element.getAttribute('name') ?? ''}`,
    )
  );
}

/** True when pressing this can have effects the user should agree to first. */
function isConsequential(hit: Element | null): boolean {
  if (!hit) return false;
  // What is inside a frame can't be checked from here.
  if (isEmbedded(hit)) return true;
  const element = controlOf(hit);
  const role = controlRole(element) ?? 'area';
  if (['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider'].includes(role)) return false;

  const name = accessibleName(element);
  const submits =
    (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) &&
    ['submit', 'image'].includes(element.type) &&
    element.form !== null;
  if (submits) {
    const fields = [...element.form.elements];
    if (fields.some((field) => isPrivate(field, fieldValue(field) ?? ''))) return true;
  }
  const operable = role !== 'area' || getComputedStyle(element).cursor === 'pointer';
  if (name === '') return operable;
  // Without a role, this is some part of the page. Long texts are content rather than a button.
  if (!operable && name.length > MAX_NAME / 2) return false;
  return soundsConsequential(role, name);
}

function clickRefusal(element: Element): string | null {
  if (element instanceof HTMLInputElement && element.type === 'file') {
    return 'RULEX can’t choose files. Ask the user to do it.';
  }
  if (element instanceof HTMLSelectElement) return 'Use form_input to choose an option here.';
  return null;
}

function typingRefusal(element: Element | null): string | null {
  if (element && isEmbedded(element)) return IN_FRAME;
  if (!element || !isTextField(element)) {
    return 'No text field is focused. Click the field first.';
  }
  if (isPrivate(element, fieldValue(element) ?? '')) return PRIVATE_FIELD;
  if (element.matches(':disabled, :read-only') && !isEditable(element)) {
    return 'The field can’t be edited.';
  }
  return null;
}

function valueRefusal(element: Element): string | null {
  if (element instanceof HTMLInputElement && element.type === 'file') return clickRefusal(element);
  if (isPrivate(element, fieldValue(element) ?? '')) return PRIVATE_FIELD;
  if (isToggle(element) || element instanceof HTMLSelectElement) return null;
  if (!isTextField(element) && !isPlainInput(element)) {
    return 'It isn’t a form field. Click it instead.';
  }
  if (isEditable(element)) return 'Click it and use type instead.';
  return element.matches(':read-only') && isTextField(element)
    ? 'The field can’t be edited.'
    : null;
}

function isPlainInput(element: Element): boolean {
  return (
    element instanceof HTMLInputElement &&
    !['button', 'submit', 'reset', 'image', 'hidden'].includes(element.type)
  );
}

function isTextField(element: Element): boolean {
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLInputElement) {
    return isPlainInput(element) && !['checkbox', 'radio', 'range', 'color'].includes(element.type);
  }
  return element instanceof HTMLElement && (element.isContentEditable || isEditable(element));
}

/** The control a click on this element operates: an ancestor, or the field of a label. */
function controlOf(hit: Element): Element {
  // The click goes to the embedded page, whatever is around it.
  if (isEmbedded(hit)) return hit;
  for (let element: Element | null = hit; element; element = parentOf(element)) {
    if (element instanceof HTMLLabelElement && element.control) return element.control;
    if (controlRole(element)) return element;
  }
  return hit;
}

function isEmbedded(element: Element): boolean {
  return ['IFRAME', 'FRAME', 'OBJECT', 'EMBED'].includes(element.tagName);
}

function belongsTo(hit: Element, element: Element): boolean {
  for (let current: Element | null = hit; current; current = parentOf(current)) {
    if (current === element) return true;
    if (current instanceof HTMLLabelElement && current.control === element) return true;
  }
  return false;
}

/** The parent as the user sees it, also across the edge of a shadow root. */
function parentOf(element: Element): Element | null {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

function elementAt({ x, y }: Point): Element | null {
  let hit = document.elementFromPoint(x, y);
  for (;;) {
    const inner = hit ? (shadowRootOf(hit)?.elementFromPoint(x, y) ?? null) : null;
    if (!inner || inner === hit) return hit;
    hit = inner;
  }
}

function focusedElement(): Element | null {
  let element = document.activeElement;
  for (;;) {
    const inner = element ? (shadowRootOf(element)?.activeElement ?? null) : null;
    if (!inner) return element === document.body ? null : element;
    element = inner;
  }
}

/** The middle of the first part that is on screen; a link can be spread over several lines. */
function visibleCentre(element: Element): Point | null {
  for (const box of element.getClientRects()) {
    const left = Math.max(box.left, 0);
    const right = Math.min(box.right, innerWidth);
    const top = Math.max(box.top, 0);
    const bottom = Math.min(box.bottom, innerHeight);
    if (right - left >= 1 && bottom - top >= 1) {
      return { x: (left + right) / 2, y: (top + bottom) / 2 };
    }
  }
  return null;
}

function report(
  element: Element | null,
  point: Point | null,
  refusal: string | null,
  consequential: boolean,
): Finding {
  const description = element ? describe(element) : 'the page';
  return { host: location.host, point, description, refusal, consequential };
}

function describe(hit: Element): string {
  const element = controlOf(hit);
  const role = isEmbedded(element) ? 'embedded page' : (controlRole(element) ?? 'area');
  const name = accessibleName(element) || textOf(element);
  return name ? `${role} ${JSON.stringify(name.slice(0, MAX_NAME))}` : `unnamed ${role}`;
}
