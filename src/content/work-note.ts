import { bindWorkNote, workNoteFrame, type WorkNoteAction, type WorkNoteState } from '../model/work-note';

// Each source page owns its draft. Only the extension frame renders the text.
export function createWorkNote() {
  let state: WorkNoteState = { text: '', draft: '', editing: true };
  let shown = false;
  let token: string | undefined;
  let aboveTitle: (() => boolean) | undefined;

  function mount(toggle: HTMLButtonElement, section: HTMLElement, scroll: HTMLElement) {
    const title = section.nextElementSibling!;
    const status = document.createElement('p');
    status.className = 'status';
    status.setAttribute('role', 'status');
    section.append(status);
    let frame: HTMLIFrameElement | undefined;
    let port: MessagePort | undefined;
    let ready = false;
    let sized = false;
    let focusOnReady = false;
    let timer: number | undefined;
    let previousScroll = 0;
    aboveTitle = () => title.getBoundingClientRect().top > scroll.getBoundingClientRect().top;

    function updateToggle() {
      section.hidden = !shown;
      toggle.setAttribute('aria-expanded', String(shown));
      if (shown) toggle.textContent = '收起工作内容';
      else if (state.text) toggle.textContent = '显示工作内容';
      else toggle.textContent = state.draft ? '继续编辑工作内容' : '插入工作内容';
    }

    function render(focus = false) {
      if (!ready) return;
      const focusFrame = focus && shown && sized;
      if (focusFrame) frame?.focus({ preventScroll: true });
      port?.postMessage({ state, focus: focusFrame });
    }

    function hide() {
      const readingNote = aboveTitle?.();
      const titlePosition = title.getBoundingClientRect().top;
      shown = false;
      focusOnReady = false;
      updateToggle();
      if (readingNote) scroll.scrollTop = previousScroll;
      else scroll.scrollTop += title.getBoundingClientRect().top - titlePosition;
      toggle.focus({ preventScroll: true });
    }

    function receive(action: WorkNoteAction) {
      switch (action.type) {
        case 'ready':
          ready = true;
          render();
          break;
        case 'height':
          if (frame && Number.isFinite(action.value) && action.value > 0) {
            frame.style.height = Math.min(10000, Math.ceil(action.value)) + 'px';
            if (!sized) {
              sized = true;
              window.clearTimeout(timer);
              status.hidden = true;
              frame.style.visibility = 'visible';
              if (focusOnReady) render(true);
            }
          }
          break;
        case 'draft':
          if (state.editing && typeof action.value === 'string') {
            state.draft = action.value;
            if (!shown) updateToggle();
          }
          break;
        case 'apply':
          if (!state.editing || typeof action.value !== 'string' || !action.value.trim()) return;
          state = { text: action.value, draft: action.value, editing: false };
          render(true);
          break;
        case 'edit':
          state.draft = state.text;
          state.editing = true;
          render(true);
          break;
        case 'cancel':
          state.draft = state.text;
          state.editing = !state.text;
          if (!state.text) hide();
          render(shown);
          break;
        case 'remove':
          state = { text: '', draft: '', editing: true };
          hide();
          render();
          break;
        case 'hide':
          hide();
          break;
      }
    }

    function disconnect() {
      window.clearTimeout(timer);
      token = undefined;
      ready = false;
      sized = false;
      port?.close();
      port = undefined;
      frame?.remove();
      frame = undefined;
    }

    function openFrame() {
      const embedded = document.createElement('iframe');
      frame = embedded;
      embedded.title = '工作内容';
      embedded.className = 'work-note-frame';
      embedded.referrerPolicy = 'no-referrer';
      // Size the editor before it can receive a click or focus below its initial viewport.
      embedded.style.visibility = 'hidden';
      embedded.src = chrome.runtime.getURL(workNoteFrame);
      status.textContent = '正在打开工作内容…';
      status.hidden = false;
      timer = window.setTimeout(() => {
        disconnect();
        status.textContent = '工作内容未能打开。收起后可重新尝试。';
      }, 6000);
      embedded.addEventListener('load', () => {
        if (frame !== embedded || !embedded.contentWindow) return;
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        token = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
        const channel = new MessageChannel();
        port?.close();
        port = channel.port1;
        ready = false;
        port.onmessage = ({ data }) => { if (port === channel.port1) receive(data); };
        // Deliver the port to the extension origin. The website never receives a note message.
        embedded.contentWindow.postMessage({ type: bindWorkNote, token },
          chrome.runtime.getURL('').slice(0, -1), [channel.port2]);
      });
      section.append(embedded);
    }

    toggle.addEventListener('click', event => {
      if (!event.isTrusted) return;
      if (shown) { hide(); return; }
      previousScroll = scroll.scrollTop;
      shown = true;
      focusOnReady = true;
      updateToggle();
      scroll.scrollTop = 0;
      if (frame) render(true);
      else openFrame();
    });
    updateToggle();
    if (shown) openFrame();
    return () => {
      aboveTitle = undefined;
      disconnect();
    };
  }

  return {
    mount,
    get atFront() { return shown && (aboveTitle?.() ?? true); },
    authorizes: (candidate: unknown) => token !== undefined && candidate === token,
  };
}
