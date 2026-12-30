import { containsCardNumber, isSensitiveField } from './sensitive';
import { clean, isEditable, textOf } from './text';

/** What the user entered or chose. Undefined for elements that hold no value. */
export function fieldValue(element: Element): string | undefined {
  if (element instanceof HTMLSelectElement) {
    return [...element.selectedOptions].map((option) => clean(option.text)).join(', ');
  }
  if (element instanceof HTMLTextAreaElement) return element.value;
  if (element instanceof HTMLInputElement) {
    if (['button', 'submit', 'reset', 'image'].includes(element.type)) return undefined;
    // Only the file name; Chrome hides the real folder.
    return element.type === 'file' ? element.value.replace(/^.*\\/, '') : element.value;
  }
  return isEditable(element) ? textOf(element) : undefined;
}

/** True when the value must not be shown to the AI, in text or in a screenshot. */
export function isPrivate(element: Element, value: string): boolean {
  return isSensitiveField(element) || containsCardNumber(value);
}
