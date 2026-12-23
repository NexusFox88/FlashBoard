import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

// Local-only host. Both adapters get the same login and iframe. The browser
// has two public synthetic account buttons in place of a production IdP.
export async function host() {
  const accounts = new Map([
    ["Alex", "acme"],
    ["Bea", "beta"],
  ]);
  const sessions = new Map();
  let adapter;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
    );
    function reply(code, body = "", type = "text/plain") {
      res.writeHead(code, { "Content-Type": type + "; charset=utf-8" });
      res.end(body);
    }
    try {
      if (req.headers.host !== new URL(origin).host) return reply(403);
      const url = new URL(req.url, origin);
      if (req.method === "GET" && req.url === "/")
        return reply(200, shell, "text/html");
      if (req.method === "GET" && req.url === "/chart")
        return reply(200, chart, "text/html");
      if (req.method !== "POST" || req.headers.origin !== origin || !adapter)
        return reply(403);
      const key = req.headers.cookie?.match(/(?:^|; )bench=([a-f0-9-]+)/)?.[1];
      const login = sessions.get(key);
      if (url.pathname === "/login") {
        const tenant = accounts.get(url.searchParams.get("name"));
        if (login || !tenant) return reply(403);
        const id = randomUUID();
        sessions.set(id, { tenant, accessKey: randomUUID() });
        res.setHeader(
          "Set-Cookie",
          "bench=" + id + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=300",
        );
        return reply(200);
      }
      if (url.pathname === "/logout" && login) {
        sessions.delete(key);
        await adapter.revoke(login.accessKey);
        return reply(200);
      }
      if (url.pathname === "/ticket") {
        if (!login) return reply(401);
        return reply(200, await adapter.issue(login));
      }
      if (url.pathname !== "/data" && url.pathname !== "/export")
        return reply(404);
      // A copied credential must be rejected by the adapter, independently
      // of the host cookie. Never put tickets into URLs or diagnostics.
      const ticket = req.headers["x-viewer"];
      if (!ticket) return reply(401);
      const csv = url.pathname === "/export";
      const result = await adapter.read(
        ticket,
        url.searchParams.get("country"),
        csv,
      );
      if (csv)
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="report.csv"',
        );
      return csv
        ? reply(200, result, "text/csv")
        : reply(200, JSON.stringify(result), "application/json");
    } catch {
      reply(403);
    }
  });
  await new Promise((ok, no) =>
    server.once("error", no).listen(0, "127.0.0.1", ok),
  );
  const origin = "http://127.0.0.1:" + server.address().port;
  return {
    origin,
    bind(a) {
      adapter = a;
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

const shell = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px system-ui;color:#132e49;background:#f2f6fa;margin:5% auto;width:min(92%,880px)}header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:26px}strong{margin-right:auto}button{font:inherit;background:white;border:1px solid #cfdbe6;padding:8px 12px;border-radius:8px;cursor:pointer}iframe{background:white;border:1px solid #dce4ef;border-radius:16px;width:100%;height:408px;box-sizing:border-box}</style>
<header><strong>Northwind / Sales</strong><span id="name"></span><button>Alex</button><button>Bea</button><button hidden>Log out</button></header>
<main></main>
<script>
const buttons=document.querySelectorAll('button')
for(const b of buttons)b.onclick=async()=>{
 const out=b===buttons[2]
 const res=await fetch(out?'/logout':'/login?name='+b.textContent,{method:'POST'})
 if(!res.ok)return
 document.querySelector('#name').textContent=out?'':b.textContent
 for(const x of buttons)x.hidden=(x===buttons[2])===out
 document.querySelector('main').innerHTML=out?'':'<iframe title="Revenue" src="/chart"></iframe>'
}
</script>`;
const chart = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px system-ui;color:#163450;margin:6%}header{display:flex;gap:8px;flex-wrap:wrap;align-items:center}strong{margin-right:auto}button,select{background:white;color:#204870;font:inherit;padding:7px;border:1px solid #dae1eb;border-radius:6px}output{display:block;font-size:clamp(38px,7vw,60px);letter-spacing:-.045em;font-weight:550;margin:20px 0 28px}section{display:grid;grid-template-columns:32px 1fr 68px;gap:14px;align-items:center;margin:20px auto;text-align:right}i{background:#1660ce;border-radius:4px;height:28px}section+section i{background:#009a98}</style>
<header><strong>Revenue</strong><select aria-label="Country"><option value="">All markets</option><option>US</option><option>GB</option></select><button disabled>CSV</button></header>
<output></output><main></main>
<script type=module>
const select=document.querySelector('select'),csv=document.querySelector('button')
const response=await fetch('/ticket',{method:'POST'})
if(!response.ok)throw Error('Login required')
const ticket=await response.text()
const read=async path=>{
 const r=await fetch(path+(select.value?'?country='+select.value:''),{method:'POST',headers:{'X-Viewer':ticket}})
 if(!r.ok)throw Error('Read refused')
 return r
}
const money=n=>'$'+n.toLocaleString('en-US')
async function render(){
 select.disabled=csv.disabled=true
 const rows=await (await read('/data')).json()
 const total=rows.reduce((n,r)=>n+Number(r.revenue),0)
 document.querySelector('output').textContent=money(total)
 const main=document.querySelector('main');main.replaceChildren()
 for(const row of rows.sort((a,b)=>b.revenue-a.revenue)){
  const bar=document.createElement('section'),fill=document.createElement('i')
  fill.style.width=(100*Number(row.revenue)/total)+'%'
  bar.append(row.country,fill,money(Number(row.revenue)))
  main.append(bar)
 }
 select.disabled=csv.disabled=false
}
select.onchange=render
csv.onclick=async()=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(await (await read('/export')).blob());a.download='revenue.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
await render()
</script>`;
