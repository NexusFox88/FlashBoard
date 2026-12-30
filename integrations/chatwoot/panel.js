const root = document.documentElement;
const { chat, account } = root.dataset;
const find = (selector) => document.querySelector(selector);
const form = find("form"),
  code = find("#code"),
  state = find("#status"),
  refresh = find("#refresh"),
  lock = find("#lock");
let context,
  lastSeen = 0,
  revision = 0,
  timer,
  chain = Promise.resolve();
let session = sessionStorage.getItem("reports");
function enqueue(work) {
  chain = chain
    .then(work)
    .catch(() => reset("Access expired or unavailable. Pair again."));
}
async function post(path, data) {
  const r = await fetch("/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(26000),
  });
  if (!r.ok) throw Error("Denied");
  return r.json();
}
function clear() {
  revision++;
  clearTimeout(timer);
  find("iframe")?.remove();
  code.value = "";
  form.hidden = refresh.hidden = lock.hidden = true;
}
function reset(message) {
  clear();
  const previous = session;
  session = null;
  sessionStorage.removeItem("reports");
  if (previous) void post("close", { session: previous }).catch(() => {});
  state.textContent = message;
  form.hidden = !context;
}
function load() {
  clear();
  const request = revision;
  if (!context) {
    state.textContent = "Waiting for Chatwoot";
    return;
  }
  if (!session) {
    form.hidden = false;
    state.textContent = "Pair this tab";
    return;
  }
  state.textContent = "Checking access…";
  lock.hidden = false;
  enqueue(async () => {
    if (request !== revision) return;
    const { url } = await post("viewer", { session, ...context });
    if (request !== revision) return;
    const frame = document.createElement("iframe");
    frame.title = "Customer order dashboard";
    frame.src = url;
    frame.referrerPolicy = "no-referrer";
    find("main").append(frame);
    state.textContent = "Contact #" + context.contact;
    refresh.hidden = false;
    timer = setTimeout(load, 75000);
  });
}
window.addEventListener("message", (e) => {
  if (e.source !== window.parent || e.source === window || e.origin !== chat)
    return;
  let message;
  try {
    message = JSON.parse(e.data);
  } catch {
    return;
  }
  if (message?.event !== "appContext") return;
  const data = message.data,
    conv = data?.conversation;
  root.classList.toggle("dark", data?.theme === "dark");
  const next = {
    account: conv?.account_id,
    agent: data?.currentAgent?.id,
    conversation: conv?.id,
    contact: conv?.meta?.sender?.id,
  };
  if (
    String(next.account) !== account ||
    Object.values(next).some((n) => !Number.isSafeInteger(n) || n < 1)
  ) {
    context = null;
    reset("No matching conversation");
    return;
  }
  lastSeen = Date.now();
  if (JSON.stringify(context) === JSON.stringify(next)) return;
  if (context && context.agent !== next.agent) reset("Agent changed");
  context = next;
  load();
});
function request() {
  if (context && Date.now() - lastSeen > 6500) {
    context = null;
    load();
    if (session)
      enqueue(async () => {
        if (session && !context) await post("hide", { session });
      });
  }
  if (parent !== window)
    parent.postMessage("chatwoot-dashboard-app:fetch-info", chat);
}
form.onsubmit = (e) => {
  e.preventDefault();
  if (!context || session) return;
  const request = revision,
    body = { code: code.value.trim(), agent: context.agent };
  form.hidden = true;
  code.value = "";
  enqueue(async () => {
    const result = await post("pair", body);
    if (request !== revision) {
      await post("close", { session: result.session });
      return;
    }
    session = result.session;
    sessionStorage.setItem("reports", session);
    load();
  });
};
refresh.onclick = load;
lock.onclick = () => reset("Disconnected");
document.addEventListener("visibilitychange", request);
window.addEventListener("pagehide", () => {
  if (session)
    fetch("/hide", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session }),
      keepalive: true,
    }).catch(() => {});
  clear();
  context = null;
});
request();
setInterval(request, 1750);
