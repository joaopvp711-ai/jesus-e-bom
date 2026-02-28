export interface User {
  id: string;
  username: string;
  user_code: string;
  created_at: string;
}

export interface Contact {
  id: string;
  user_id: string;
  contact_id: string;
  contact_name: string;
  contact_code: string;
  created_at: string;
}

export interface Message {
  id: string;
  room_id: string;
  sender_id: string;
  sender_name: string;
  content: string;
  type: 'text' | 'image' | 'file' | 'voice';
  created_at: string;
}

export interface Room {
  id: string;
  name: string;
  is_private: number;
  is_direct?: number;
  created_at: string;
}

export type CallType = 'voice' | 'video';
