(() => {
  const form = document.querySelector("#flashboard-options");
  const panel = document.querySelector("#flashboard-view");
  const message = document.querySelector("#flashboard-message");
  if (!form) return;
  let timeout;
  async function show() {
    clearTimeout(timeout);
    panel.replaceChildren();
    const body = new FormData(form);
    const currency = body.get("currency");
    const label = currency + " · Last " + body.get("days") + " days";
    message.textContent = "Opening " + label;
    for (const input of form.elements) input.disabled = true;
    try {
      const response = await fetch(window.ajaxurl, {
        method: "POST",
        body,
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok) throw new Error();
      const { data } = await response.json();
      const frame = document.createElement("iframe");
      frame.title = "Store sales in " + currency;
      frame.referrerPolicy = "no-referrer";
      frame.style.cssText =
        "display:block;border:0;width:100%;height:76vh;min-height:480px";
      frame.src = data.url;
      panel.replaceChildren(frame);
      message.textContent = label + " · Filter by status inside the report.";
      timeout = setTimeout(() => {
        panel.replaceChildren();
        message.textContent =
          "Session ended. Refresh the report to check access again.";
      }, 90000);
    } catch {
      message.textContent =
        "Could not open this report. Check your access or retry.";
    } finally {
      for (const input of form.elements) input.disabled = false;
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    show();
  });
  form.addEventListener("change", show);
  show();
})();
