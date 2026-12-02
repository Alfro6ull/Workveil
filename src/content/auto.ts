// Registered only for an explicitly granted site. The worker checks the exact
// origin as well (a Chrome match pattern can span several localhost ports).
void chrome.runtime.sendMessage({ type: 'workveil:auto' }).catch(() => {});
