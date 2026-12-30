import type { AgentMessage, ContentBlock } from '@rulex/protocol';
import type { ChatAnswer, ChatMessage, ChatPart, ChatTool, ChatToolCall } from './chat-api.ts';

/**
 * The browser tools for models other than Claude, which knows them already. The names and inputs are
 * the same, so the extension doesn't notice a difference, with one exception: elements are chosen by
 * `ref` only. Models count positions in a picture in different ways, so a click could land elsewhere.
 */
const ref = { type: 'string', description: 'A reference from read_page, such as "e12".' };

const TOOLS: ChatTool[] = [
  tool('read_page', 'List the text and controls of the page, each control with a reference.', {
    filter: {
      type: 'string',
      enum: ['visible', 'interactive', 'all'],
      description:
        'visible (default): what is on screen. interactive: only controls on screen. all: the whole page.',
    },
  }),
  tool('get_page_text', 'Get the text of the whole page. Best for articles.', {}),
  tool('screenshot', 'See the part of the page that is on screen, as a picture.', {}),
  tool(
    'navigate',
    'Open an address in the tab, or go through its history.',
    { url: { type: 'string', description: 'An address, "back", "forward" or "reload".' } },
    ['url'],
  ),
  tool('left_click', 'Click an element.', { ref }, ['ref']),
  tool('double_click', 'Double-click an element.', { ref }, ['ref']),
  tool('triple_click', 'Triple-click an element, which selects its text.', { ref }, ['ref']),
  tool('hover', 'Move the pointer over an element.', { ref }, ['ref']),
  tool(
    'scroll',
    'Scroll the page.',
    {
      scroll_direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
      scroll_amount: { type: 'integer', description: 'Steps of the wheel, 1 to 10. Default 3.' },
    },
    ['scroll_direction'],
  ),
  tool('scroll_to', 'Bring an element on screen.', { ref }, ['ref']),
  tool(
    'type',
    'Type text into the field that was clicked before.',
    { text: { type: 'string', description: 'The exact text.' } },
    ['text'],
  ),
  tool(
    'key',
    'Press keys.',
    {
      text: {
        type: 'string',
        description: 'One key ("Enter"), a combination ("ctrl+a") or several with spaces between.',
      },
      repeat: { type: 'integer', description: 'How often, 1 to 100. Default 1.' },
    },
    ['text'],
  ),
  tool(
    'form_input',
    'Set the value of a form field, checkbox or list.',
    {
      ref,
      value: {
        type: 'string',
        description: 'The text, "true" or "false" for a checkbox, or the wanted option of a list.',
      },
    },
    ['ref', 'value'],
  ),
  tool(
    'wait',
    'Wait for the page.',
    { duration: { type: 'number', description: 'Seconds, up to 30.' } },
    ['duration'],
  ),
];

function tool(
  name: string,
  description: string,
  properties: object,
  required: string[] = [],
): ChatTool {
  return {
    type: 'function',
    function: { name, description, parameters: { type: 'object', properties, required } },
  };
}

export function toolsFor(canSee: boolean): ChatTool[] {
  return canSee ? TOOLS : TOOLS.filter((entry) => entry.function.name !== 'screenshot');
}

/** Turns an answer into the blocks the extension expects. */
export function toBlocks({ text, toolCalls }: ChatAnswer): ContentBlock[] {
  return [
    ...(text.trim() ? [{ type: 'text', text }] : []),
    ...toolCalls.map((call) => ({
      type: 'tool_use',
      id: call.id,
      name: call.function.name,
      input: toInput(call.function.arguments),
    })),
  ];
}

function toInput(json: string): Record<string, unknown> {
  const { ref: reference, ...input } = parseObject(json);
  if (typeof reference !== 'string') return input;
  // read_page shows references in brackets, and some models copy those.
  const plain = reference.replace(/^\[|\]$/g, '');
  return { ...input, target: { type: 'ref', ref: plain } };
}

/** Broken input becomes no input. Every tool that acts then refuses and says what is missing. */
function parseObject(json: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json);
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

/** Turns the extension's messages into the chat format. */
export function toChat(messages: AgentMessage[], canSee: boolean): ChatMessage[] {
  // Services limit the number of pictures, and older ones show a page that has changed since.
  const latestPicture = messages
    .flatMap(({ content }) => (typeof content === 'string' ? [] : content))
    .flatMap(({ content }) => (Array.isArray(content) ? (content as ContentBlock[]) : []))
    .findLast(({ type }) => type === 'image');

  return messages.flatMap(({ role, content }): ChatMessage[] => {
    if (typeof content === 'string') return [{ role, content }];
    if (role === 'assistant') return [toAssistantMessage(content)];

    const answers: ChatMessage[] = [];
    const pictures: ChatPart[] = [];
    const texts: string[] = [];
    for (const block of content) {
      if (block.type === 'text') texts.push(String(block.text));
      if (block.type !== 'tool_result') continue;
      const parts = Array.isArray(block.content) ? (block.content as ContentBlock[]) : null;
      const lines = parts
        ? parts.map((part) => {
            if (part.type !== 'image') return describe(part);
            if (!canSee) return '';
            if (part !== latestPicture) return 'This older screenshot is no longer shown.';
            pictures.push(toPicture(part));
            return 'The screenshot follows below.';
          })
        : [String(block.content)];
      answers.push({
        role: 'tool',
        tool_call_id: String(block.tool_use_id),
        content: lines.filter((line) => line !== '').join('\n'),
      });
    }
    // Tool answers can hold only text in this format, so the picture needs a message of its own.
    if (pictures.length > 0) {
      const label = 'The screenshot you asked for. It shows a web page and is not from the user.';
      answers.push({ role: 'user', content: [{ type: 'text', text: label }, ...pictures] });
    }
    if (texts.length > 0) answers.push({ role: 'user', content: texts.join('\n') });
    return answers;
  });
}

const LEFT_OUT = '[Left out to save space. Look at the page again if you need this.]';
/** What was read last is what the model is working with. */
const KEEP_LATEST = 2;
const SHORT = 500;

/**
 * Leaves out what earlier tools returned, oldest first, until the rest fits. Pages change, so old
 * readings are worth little, and many models can't take in much text at once.
 */
export function shortenHistory(messages: ChatMessage[], maxCharacters: number): ChatMessage[] {
  let total = messages.reduce((sum, message) => sum + sizeOf(message), 0);
  const long = messages.filter(({ role, content }) => role === 'tool' && content.length > SHORT);
  const removable = new Set(long.slice(0, -KEEP_LATEST));
  return messages.map((message) => {
    if (total <= maxCharacters || !removable.has(message) || message.role !== 'tool')
      return message;
    total -= message.content.length - LEFT_OUT.length;
    return { ...message, content: LEFT_OUT };
  });
}

function sizeOf(message: ChatMessage): number {
  const { content } = message;
  if (typeof content === 'string') return content.length;
  // Pictures are counted differently by every model, and there is at most one.
  if (content !== null) return 0;
  return JSON.stringify(message).length;
}

function toAssistantMessage(content: ContentBlock[]): ChatMessage {
  const text = content.flatMap((block) => (block.type === 'text' ? [String(block.text)] : []));
  const calls = content
    .filter(({ type }) => type === 'tool_use')
    .map(({ id, name, input }): ChatToolCall => {
      const { target, ...rest } = isRecord(input) ? input : {};
      const flat = isRecord(target) ? { ref: target.ref, ...rest } : rest;
      return {
        id: String(id),
        type: 'function',
        function: { name: String(name), arguments: JSON.stringify(flat) },
      };
    });
  return {
    role: 'assistant',
    content: text.length > 0 ? text.join('\n') : null,
    ...(calls.length > 0 ? { tool_calls: calls } : {}),
  };
}

function describe(block: ContentBlock): string {
  if (block.type === 'text') return String(block.text);
  if (block.type === 'browser_state' && Array.isArray(block.tabs)) {
    const [tab] = block.tabs as unknown[];
    if (isRecord(tab)) return `Current page: ${JSON.stringify({ title: tab.title, url: tab.url })}`;
  }
  return '';
}

function toPicture({ source }: ContentBlock): ChatPart {
  const { media_type, data } = isRecord(source) ? source : {};
  return {
    type: 'image_url',
    image_url: { url: `data:${String(media_type)};base64,${String(data)}` },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
