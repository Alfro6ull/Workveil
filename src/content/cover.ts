export function createCover(onOpen: () => void) {
  let dialog: HTMLDialogElement | undefined;
  let previousFocus: HTMLElement | undefined;

  function pauseMedia(event: Event) {
    if (event.target instanceof HTMLMediaElement) event.target.pause();
  }

  function close() {
    if (!dialog) return;
    document.removeEventListener('play', pauseMedia, true);
    dialog.close();
    dialog.remove();
    dialog = undefined;
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    previousFocus = undefined;
  }

  function open() {
    if (dialog?.open) return;
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    dialog = document.createElement('dialog');
    dialog.setAttribute('data-workveil-cover', '');
    dialog.setAttribute('aria-label', '阅读已暂停');
    const panel = document.createElement('div');
    dialog.append(panel);
    const shadow = panel.attachShadow({ mode: 'open' });
    const style = new CSSStyleSheet();
    style.replaceSync(`
      :host { display: grid; min-height: 100vh; place-content: center; color: #273e35; background: #f6f5ef; text-align: center; font: 16px/1.6 system-ui, sans-serif; }
      h1 { margin: 0 0 1.3rem; font: 500 2rem/1.3 Georgia, "Songti SC", serif; }
      button { padding: .55rem 1.1rem; border: 1px solid #647c6e; border-radius: .4rem; background: transparent; color: inherit; font: inherit; cursor: pointer; }
    `);
    shadow.adoptedStyleSheets = [style];
    const title = document.createElement('h1');
    title.textContent = '参考资料';
    const resume = document.createElement('button');
    resume.type = 'button';
    resume.textContent = '继续阅读';
    resume.addEventListener('click', close);
    shadow.append(title, resume);
    dialog.addEventListener('cancel', (event) => event.preventDefault());
    document.documentElement.append(dialog);
    dialog.showModal();
    onOpen();
    for (const media of document.querySelectorAll<HTMLMediaElement>('video,audio')) media.pause();
    document.addEventListener('play', pauseMedia, true);
  }

  return { open, close, get active() { return Boolean(dialog?.isConnected && dialog.open); } };
}
