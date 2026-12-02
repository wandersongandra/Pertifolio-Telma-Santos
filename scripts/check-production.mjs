const baseUrl = "https://www.telmaformadoraeducacional.com.br";
const routes = [
  "/",
  "/servicos/formacao-de-professores",
  "/servicos/assessoria-pedagogica",
  "/servicos/oficinas-pedagogicas",
  "/servicos/palestras-educacionais",
  "/servicos/dialogos-formativos",
  "/privacidade",
  "/termos",
  "/sitemap.xml",
  "/robots.txt",
  "/llms.txt",
  "/.well-known/security.txt",
];

const retiredManifest = "/manifest.webmanifest";

const requiredHeaders = [
  "strict-transport-security",
  "x-content-type-options",
  "x-frame-options",
  "referrer-policy",
  "permissions-policy",
  "cross-origin-opener-policy",
  "cross-origin-resource-policy",
  "cross-origin-embedder-policy",
  "content-security-policy",
];

const failures = [];
const htmlRoutes = new Set([
  "/",
  "/servicos/formacao-de-professores",
  "/servicos/assessoria-pedagogica",
  "/servicos/oficinas-pedagogicas",
  "/servicos/palestras-educacionais",
  "/servicos/dialogos-formativos",
  "/privacidade",
  "/termos",
]);

function validateCsp(csp, route) {
  if (!csp) return;

  const directives = new Map(
    csp
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...values] = part.split(/\s+/);
        return [name, values];
      })
  );

  const scriptSrc = directives.get("script-src") || [];
  const imageSrc = directives.get("img-src") || [];

  if (scriptSrc.includes("'unsafe-inline'")) failures.push(`${route}: script-src contém unsafe-inline`);
  if (scriptSrc.includes("'unsafe-eval'")) failures.push(`${route}: script-src contém unsafe-eval`);
  if (!scriptSrc.some((value) => value.startsWith("'sha256-"))) {
    failures.push(`${route}: script-src sem hashes SHA-256`);
  }
  if ((directives.get("script-src-attr") || []).join(" ") !== "'none'") {
    failures.push(`${route}: script-src-attr não bloqueia handlers inline`);
  }
  if (imageSrc.includes("https:") || imageSrc.includes("*")) {
    failures.push(`${route}: img-src permissivo demais`);
  }
  for (const [name, expected] of [
    ["base-uri", "'none'"],
    ["form-action", "'none'"],
    ["object-src", "'none'"],
    ["frame-ancestors", "'none'"],
    ["worker-src", "'none'"],
    ["manifest-src", "'none'"],
  ]) {
    if ((directives.get(name) || []).join(" ") !== expected) {
      failures.push(`${route}: ${name} não está em ${expected}`);
    }
  }
}

for (const route of routes) {
  const url = `${baseUrl}${route}`;
  try {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });

    if (response.status !== 200) failures.push(`${route}: HTTP ${response.status}`);

    for (const header of requiredHeaders) {
      if (!response.headers.has(header)) failures.push(`${route}: header ausente ${header}`);
    }

    if (response.headers.has("content-security-policy-report-only")) {
      failures.push(`${route}: CSP ainda está em modo Report-Only`);
    }
    if (response.headers.get("access-control-allow-origin") === "*") {
      failures.push(`${route}: CORS curinga não é permitido`);
    }
    if (response.headers.has("x-xss-protection")) {
      failures.push(`${route}: X-XSS-Protection legado ainda está presente`);
    }
    if (response.headers.has("x-powered-by")) {
      failures.push(`${route}: X-Powered-By expõe tecnologia do servidor`);
    }

    validateCsp(response.headers.get("content-security-policy"), route);

    if (htmlRoutes.has(route) && response.ok) {
      const body = await response.text();
      if (/<link\b[^>]*\brel\s*=\s*["']manifest["']/i.test(body)) {
        failures.push(`${route}: link de manifesto PWA ainda presente`);
      }
      const canonical =
        body.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ??
        body.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i);

      if (!canonical) failures.push(`${route}: canonical ausente`);
      else if (!canonical[1].startsWith(baseUrl)) {
        failures.push(`${route}: canonical fora do domínio oficial (${canonical[1]})`);
      }

      if (body.includes(".pages.dev")) {
        failures.push(`${route}: referência canônica indevida ao Cloudflare Pages`);
      }

      if (route === "/") {
        if (!body.includes("https://gandra.tech")) failures.push("/: link da Gandra Tech ausente");
        if (!body.includes("Gandra Tech")) failures.push("/: crédito Gandra Tech ausente");
      }
    }

    if (route === "/sitemap.xml" && response.ok) {
      const body = await response.text();
      if (body.includes(".pages.dev")) failures.push("/sitemap.xml: contém URL técnica do Pages");
      if (!body.includes(baseUrl)) failures.push("/sitemap.xml: domínio canônico oficial ausente");
    }

    if (route === "/robots.txt" && response.ok) {
      const body = await response.text();
      if (!body.includes(`Sitemap: ${baseUrl}/sitemap.xml`)) {
        failures.push("/robots.txt: sitemap canônico incorreto");
      }
    }

    if (route === "/.well-known/security.txt" && response.ok) {
      const body = await response.text();
      for (const field of ["Contact:", "Expires:", "Canonical:", "Preferred-Languages:"]) {
        if (!body.includes(field)) failures.push(`${route}: campo ausente ${field}`);
      }

      const expiresLine = body.split("\n").find((line) => line.startsWith("Expires:"));
      if (expiresLine) {
        const expiresAt = Date.parse(expiresLine.slice("Expires:".length).trim());
        if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
          failures.push(`${route}: Expires inválido ou vencido`);
        }
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "erro desconhecido";
    failures.push(`${route}: ${message}`);
  }
}

try {
  const response = await fetch(`${baseUrl}${retiredManifest}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (![404, 410].includes(response.status)) {
    failures.push(`${retiredManifest}: deve estar desativado (HTTP ${response.status})`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : "erro desconhecido";
  failures.push(`${retiredManifest}: ${message}`);
}

try {
  const response = await fetch(`${baseUrl}/__security-healthcheck-not-found__`, {
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status !== 404) failures.push(`404 probe: HTTP ${response.status}`);
  for (const header of requiredHeaders) {
    if (!response.headers.has(header)) failures.push(`404 probe: header ausente ${header}`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : "erro desconhecido";
  failures.push(`404 probe: ${message}`);
}

if (failures.length) {
  console.error("Healthcheck de produção falhou:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(
    `Healthcheck de produção passou: ${routes.length} URLs, 404, CSP por hash, headers, security.txt, canonical e crédito Gandra Tech validados.`
  );
}
