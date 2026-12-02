import { connectWorkNoteFrame } from './work-note-channel';
import type { WorkNoteState } from '../model/work-note';

const shell = document.querySelector<HTMLElement>('#work-note')!;
const editor = document.querySelector<HTMLElement>('#work-note-editor')!;
const reading = document.querySelector<HTMLElement>('#work-note-reading')!;
const textarea = document.querySelector<HTMLTextAreaElement>('#work-note-text')!;
const content = document.querySelector<HTMLElement>('#work-note-content')!;
const applyButton = document.querySelector<HTMLButtonElement>('#work-note-apply')!;
const cancelButton = document.querySelector<HTMLButtonElement>('#work-note-cancel')!;
const editButton = document.querySelector<HTMLButtonElement>('#work-note-edit')!;
const removeButton = document.querySelector<HTMLButtonElement>('#work-note-remove')!;
const hideButton = document.querySelector<HTMLButtonElement>('#work-note-hide')!;

let currentState: WorkNoteState | undefined;
let lastReportedHeight = 0;

function render(state: WorkNoteState, focus: boolean): void {
  currentState = state;
  shell.hidden = false;
  editor.hidden = !state.editing;
  reading.hidden = state.editing;

  if (state.editing) {
    content.textContent = '';
    textarea.value = state.draft;
    applyButton.disabled = !state.draft.trim();
    applyButton.textContent = state.text ? '保存修改' : '插入正文';
    if (focus) textarea.focus({ preventScroll: true });
  } else {
    textarea.value = '';
    content.textContent = state.text;
    if (focus) editButton.focus({ preventScroll: true });
  }
  reportHeight();
}

const send = connectWorkNoteFrame(render);
textarea.addEventListener('input', () => {
  applyButton.disabled = !textarea.value.trim();
  send({ type: 'draft', value: textarea.value });
});
applyButton.addEventListener('click', () => send({ type: 'apply', value: textarea.value }));
cancelButton.addEventListener('click', () => send({ type: 'cancel' }));
editButton.addEventListener('click', () => send({ type: 'edit' }));
removeButton.addEventListener('click', () => send({ type: 'remove' }));
hideButton.addEventListener('click', () => send({ type: 'hide' }));

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  if (!currentState) return;
  event.preventDefault();
  event.stopPropagation();
  send({ type: currentState.editing ? 'cancel' : 'hide' });
});

function reportHeight() {
  const height = Math.ceil(shell.getBoundingClientRect().height);
  if (height <= 0 || height === lastReportedHeight) return;
  lastReportedHeight = height;
  send({ type: 'height', value: height });
}
const resizeObserver = new ResizeObserver(reportHeight);
resizeObserver.observe(shell);
