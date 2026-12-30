/** Something RULEX did while answering. Never holds what was typed or read. */
export interface Step {
  id: string;
  /** For the user, such as: Clicked button "Next". */
  label: string;
  /** Whether it only looked at the page or acted on it. */
  kind: 'look' | 'act';
  ok: boolean;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  steps?: readonly Step[];
  /** RULEX had started on the task but didn't finish. */
  interrupted?: true;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
}
