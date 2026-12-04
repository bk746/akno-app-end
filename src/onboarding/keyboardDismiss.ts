export async function dismissKeyboardAndWait(): Promise<void> {
  const active = document.activeElement;
  if (active instanceof HTMLElement) {
    active.blur();
  }

  const vv = window.visualViewport;
  if (!vv) {
    await new Promise((r) => window.setTimeout(r, 320));
    return;
  }

  const threshold = 24;
  const deadline = Date.now() + 700;
  while (Date.now() < deadline) {
    const keyboardLikelyOpen =
      window.innerHeight - vv.height - vv.offsetTop > threshold;
    if (!keyboardLikelyOpen) break;
    await new Promise((r) => window.setTimeout(r, 40));
  }
  await new Promise((r) => window.setTimeout(r, 80));
}