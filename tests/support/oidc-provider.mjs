// Isolated test identity provider. Never shipped with the generated host.
import https from "node:https";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
export async function startProvider(callback) {
  const directory = await mkdtemp(join(tmpdir(), "flashboard-idp-"));
  const certificate = join(directory, "cert.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      join(directory, "key.pem"),
      "-out",
      certificate,
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
    ],
    { stdio: "ignore" },
  );
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: "test-idp",
    alg: "RS256",
    use: "sig",
  };
  let issuer;
  const pending = new Map(),
    codes = new Map();
  const server = https.createServer(
    {
      key: await readFile(join(directory, "key.pem")),
      cert: await readFile(certificate),
    },
    async (req, res) => {
      const url = new URL(req.url, issuer);
      const json = (value) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(value));
      };
      if (url.pathname === "/.well-known/openid-configuration")
        return json({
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
      if (url.pathname === "/jwks") return json({ keys: [jwk] });
      if (url.pathname === "/authorize" && req.method === "GET") {
        if (
          url.searchParams.get("redirect_uri") !== callback ||
          url.searchParams.get("client_id") !== "fixture-client"
        ) {
          res.writeHead(400).end();
          return;
        }
        const id = randomBytes(16).toString("hex");
        pending.set(id, Object.fromEntries(url.searchParams));
        res.setHeader("Content-Type", "text/html");
        return res.end(
          `<html><title>Test company login</title><body><h1>Company sign in</h1><form action="/login" method="post"><input type="hidden" name="transaction" value="${id}"><label>Username<input name="username"></label><label>Password<input name="password" type="password"></label><button>Sign in</button></form></body></html>`,
        );
      }
      let body = "";
      for await (const chunk of req) body += chunk;
      const data = new URLSearchParams(body);
      if (url.pathname === "/login") {
        const tx = pending.get(data.get("transaction"));
        pending.delete(data.get("transaction"));
        if (
          !tx ||
          !["alice", "bob", "unassigned"].includes(data.get("username")) ||
          data.get("password") !== "synthetic-test-only"
        ) {
          res.writeHead(401).end("Invalid login");
          return;
        }
        const code = randomBytes(16).toString("hex");
        codes.set(code, { ...tx, subject: data.get("username") });
        const destination = new URL(callback);
        destination.searchParams.set("code", code);
        destination.searchParams.set("state", tx.state);
        res.writeHead(303, { Location: destination.href }).end();
        return;
      }
      if (url.pathname === "/token") {
        const code = codes.get(data.get("code"));
        codes.delete(data.get("code"));
        if (
          !code ||
          data.get("client_id") !== "fixture-client" ||
          data.get("client_secret") !== "fixture-secret" ||
          data.get("redirect_uri") !== callback ||
          createHash("sha256")
            .update(data.get("code_verifier") || "")
            .digest("base64url") !== code.code_challenge
        ) {
          res.writeHead(400);
          return json({ error: "invalid_grant" });
        }
        const token = await new SignJWT({ nonce: code.nonce })
          .setProtectedHeader({ alg: "RS256", kid: "test-idp" })
          .setIssuer(issuer)
          .setSubject(code.subject)
          .setAudience("fixture-client")
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(privateKey);
        return json({
          access_token: "test-only",
          token_type: "Bearer",
          id_token: token,
        });
      }
      res.writeHead(404).end();
    },
  );
  await new Promise((r) => server.listen(0, r));
  issuer = `https://localhost:${server.address().port}`;
  return {
    issuer,
    certificate,
    close: async () => {
      await new Promise((r) => server.close(r));
      await rm(directory, { recursive: true, force: true });
    },
  };
}
