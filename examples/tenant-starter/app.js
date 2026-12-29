const $ = (s) => document.querySelector(s);
let version = 0,
  timer,
  previous,
  refresh = 0;
const alert = $("[role=alert]");
async function post(action, body = {}) {
  const response = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error();
  return response.json();
}
function clearReport() {
  $("#mount").replaceChildren();
  $("#workspace").hidden = true;
  previous = null;
}
function reset() {
  clearReport();
  $("#identity").textContent = "";
  $("#logout").hidden = true;
  $("#notice").hidden = true;
  $("#retry").hidden = true;
  alert.textContent = "";
}
async function sync(action, body) {
  const v = ++version;
  clearTimeout(timer);
  if (action && action !== "member") clearReport();
  alert.textContent = "";
  try {
    if (action) await post(action, body);
    if (v !== version) return;
    const s = await post("status");
    if (v !== version) return;
    $("#retry").hidden = true;
    $("#welcome").hidden = s.signedIn;
    if (!s.signedIn) {
      reset();
      return;
    }
    $("#logout").hidden = false;
    $("#identity").textContent =
      (s.person === "alex" ? "Alex" : "Sam") +
      (s.enabled ? (s.role === "owner" ? " · Owner" : " · Viewer") : "");
    $("#notice").hidden = s.enabled;
    if (!s.enabled) {
      clearReport();
    } else {
      const current = s.person + "/" + s.tenant;
      if (previous !== current || Date.now() > refresh) {
        clearReport();
        const grant = await post("viewer", { tenant: s.tenant });
        if (v !== version) return;
        const frame = document.createElement("iframe");
        frame.title = "Workspace sales";
        frame.src = grant.url;
        $("#mount").replaceChildren(frame);
        $("#tenant").replaceChildren(
          ...s.choices.map((t) => new Option(t.name, t.id)),
        );
        $("#tenant").value = s.tenant;
        $("#tenant").disabled = s.choices.length < 2;
        $("#workspace").hidden = false;
        previous = current;
        refresh = Date.now() + 90000;
      }
      $("#team").hidden = s.member === null;
      $("#membership").textContent = s.member
        ? "Can view Studio North sales."
        : "No current access to Studio North.";
      $("#change").textContent = s.member ? "Revoke access" : "Restore access";
      $("#change").onclick = () => sync("member", { enabled: !s.member });
    }
    timer = setTimeout(() => sync(), 2000);
  } catch {
    if (v !== version) return;
    clearReport();
    alert.textContent =
      action === "login"
        ? "Check your account, password and membership."
        : action === "logout"
          ? "Sign out failed. Try again."
          : "Cannot verify access. Check your connection or sign in again.";
    $("#retry").hidden = action === "login";
  }
}
$("form").onsubmit = (e) => {
  e.preventDefault();
  const values = Object.fromEntries(new FormData(e.target));
  e.target.elements.password.value = "";
  void sync("login", values);
};
$("#tenant").onchange = (e) => sync("select", { tenant: e.target.value });
$("#logout").onclick = () => sync("logout");
$("#retry").onclick = () => sync();
window.addEventListener("pagehide", () => {
  version++;
  clearTimeout(timer);
  reset();
});
window.addEventListener("pageshow", () => sync());
