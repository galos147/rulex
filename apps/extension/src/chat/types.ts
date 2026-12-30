export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
}
