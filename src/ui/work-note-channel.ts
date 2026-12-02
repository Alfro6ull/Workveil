import { authorizeWorkNote, bindWorkNote, type WorkNoteAction, type WorkNoteState } from '../model/work-note';

export function connectWorkNoteFrame(render: (state: WorkNoteState, focus: boolean) => void) {
  let active: MessagePort | undefined;
  async function bind(event: MessageEvent) {
    const port = event.ports[0];
    if (event.source !== parent || event.data?.type !== bindWorkNote || !port) return;
    const token = event.data.token;
    if (active || typeof token !== 'string' || token.length !== 32) {
      port.close();
      return;
    }
    try {
      const verified = await chrome.runtime.sendMessage({ type: authorizeWorkNote, token });
      if (!verified?.ok || active) {
        port.close();
        return;
      }
    } catch {
      port.close();
      return;
    }
    active = port;
    window.removeEventListener('message', bind);
    port.onmessage = ({ data }) => render(data.state, data.focus === true);
    port.postMessage({ type: 'ready' });
  }
  window.addEventListener('message', bind);
  return (action: WorkNoteAction) => active?.postMessage(action);
}
