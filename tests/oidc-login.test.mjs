import { test } from "node:test";
import assert from "node:assert/strict";
import https from "node:https";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { createLogin } from "../packages/cli/oidc/auth.mjs";

test("OIDC: real TLS discovery, PKCE code exchange, signed identity, replay rejection and logout", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-oidc-"));
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      join(dir, "key.pem"),
      "-out",
      join(dir, "cert.pem"),
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
    ],
    { stdio: "ignore" },
  );
  const key = await readFile(join(dir, "key.pem")),
    cert = await readFile(join(dir, "cert.pem"));
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const { privateKey: wrongKey } = await generateKeyPair("RS256");
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: "fixture",
    alg: "RS256",
    use: "sig",
  };
  let issuer;
  const codes = new Map();
  let mode = "valid";
  const provider = https.createServer({ key, cert }, async (req, res) => {
    const url = new URL(req.url, issuer);
    const send = (value) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(value));
    };
    if (url.pathname === "/.well-known/openid-configuration")
      return send({
        issuer,
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        jwks_uri: issuer + "/jwks",
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_post"],
        code_challenge_methods_supported: ["S256"],
      });
    if (url.pathname === "/jwks") return send({ keys: [jwk] });
    if (url.pathname === "/token") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const data = new URLSearchParams(body);
      const code = codes.get(data.get("code"));
      codes.delete(data.get("code"));
      if (
        !code ||
        data.get("client_secret") !== "fixture-secret" ||
        createHash("sha256")
          .update(data.get("code_verifier") || "")
          .digest("base64url") !== code.challenge
      ) {
        res.statusCode = 400;
        return send({ error: "invalid_grant" });
      }
      const token = await new SignJWT({
        nonce: mode === "bad-nonce" ? "wrong" : code.nonce,
      })
        .setProtectedHeader({ alg: "RS256", kid: "fixture" })
        .setIssuer(issuer)
        .setSubject("alice-subject")
        .setAudience(mode === "bad-audience" ? "other" : "test-client")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(mode === "bad-signature" ? wrongKey : privateKey);
      return send({
        access_token: "fixture-access",
        token_type: "Bearer",
        id_token: token,
      });
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => provider.listen(0, "127.0.0.1", r));
  issuer = `https://localhost:${provider.address().port}`;
  const transport = async (url, options = {}) =>
    new Promise((accept, reject) => {
      const req = https.request(
        url,
        {
          method: options.method,
          headers: Object.fromEntries(new Headers(options.headers)),
          ca: cert,
          lookup: (_host, options, cb) =>
            options.all
              ? cb(null, [{ address: "127.0.0.1", family: 4 }])
              : cb(null, "127.0.0.1", 4),
        },
        (res) => {
          const chunks = [];
          res.on("data", (x) => chunks.push(x));
          res.on("end", () =>
            accept(
              new Response(Buffer.concat(chunks), {
                status: res.statusCode,
                headers: res.headers,
              }),
            ),
          );
        },
      );
      req.on("error", reject);
      req.end(options.body ? String(options.body) : undefined);
    });
  try {
    const host = "http://127.0.0.1:4175";
    const ended = [];
    let failEnd = true;
    const login = await createLogin({
      onSessionEnd: async (principal) => {
        ended.push(principal);
        if (failEnd) throw new Error("Synthetic revocation outage");
      },
      issuer,
      clientId: "test-client",
      clientSecret: "fixture-secret",
      hostOrigin: host,
      transport,
    });
    const attempt = async () => {
      const start = await login.handle(new Request(host + "/login"));
      const authorization = new URL(start.headers.get("location"));
      assert.equal(
        authorization.searchParams.get("code_challenge_method"),
        "S256",
      );
      const cookie = start.headers.get("set-cookie").split(";")[0];
      codes.set("code", {
        challenge: authorization.searchParams.get("code_challenge"),
        nonce: authorization.searchParams.get("nonce"),
      });
      const callback = new Request(
        host +
          "/callback?code=code&state=" +
          authorization.searchParams.get("state"),
        { headers: { cookie } },
      );
      return { callback, result: await login.handle(callback) };
    };
    let { callback, result } = await attempt();
    assert.equal(result.status, 303);
    const cookie = result.headers.get("set-cookie").split(";")[0];
    assert.match(result.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);
    const request = new Request(host, { headers: { cookie } });
    const principal = login.authenticate(request);
    assert.equal(principal.issuer, issuer);
    assert.equal(principal.subject, "alice-subject");
    assert.match(principal.loginSessionId, /^[a-f0-9]{64}$/);
    assert.ok(login.isActive(principal));
    assert.equal((await login.handle(callback)).status, 401);
    assert.equal(
      (
        await login.handle(
          new Request(host + "/logout", {
            method: "POST",
            headers: { cookie, origin: "https://attacker.example" },
          }),
        )
      ).status,
      403,
    );
    assert.ok(login.authenticate(request));
    const logout = () =>
      login.handle(
        new Request(host + "/logout", {
          method: "POST",
          headers: { cookie, origin: host },
        }),
      );
    assert.equal((await logout()).status, 503);
    assert.equal(login.isActive(principal), false);
    assert.equal(login.authenticate(request), null);
    failEnd = false;
    assert.equal(
      (
        await login.handle(
          new Request(host + "/logout", {
            method: "POST",
            headers: { cookie, origin: host },
          }),
        )
      ).status,
      303,
    );
    assert.equal(login.authenticate(request), null);
    assert.equal(ended.length, 2);
    assert.deepEqual(ended[0], principal);
    for (mode of ["bad-nonce", "bad-audience", "bad-signature"])
      assert.equal((await attempt()).result.status, 401);
  } finally {
    await new Promise((r) => provider.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});
