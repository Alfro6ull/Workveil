export const workNoteFrame = 'work-note.html';
export const bindWorkNote = 'workveil:bind-work-note';
export const authorizeWorkNote = 'workveil:authorize-work-note';

export interface WorkNoteState {
  text: string;
  draft: string;
  editing: boolean;
}

export type WorkNoteAction =
  | { type: 'ready' | 'edit' | 'cancel' | 'remove' | 'hide' }
  | { type: 'draft' | 'apply'; value: string }
  | { type: 'height'; value: number };
