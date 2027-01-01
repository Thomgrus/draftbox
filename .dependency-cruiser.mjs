/** @type {import("dependency-cruiser").IConfiguration} */
export default {
  forbidden: [
    {
      name: "domain-imports-only-domain",
      comment:
        "src/domain may import only src/domain: no other layer, npm package or Node built-in. Fix the root cause: if the domain needs I/O or a library, declare a port in src/application/ports and implement it in src/adapters; if the imported code is pure domain logic, move it into src/domain.",
      severity: "error",
      from: { path: "^src/domain/" },
      to: { pathNot: "^src/domain/" },
    },
    {
      name: "browser-imports-only-browser-and-domain",
      comment:
        "src/browser runs in a browser, which loads each module from the application by its address: it may import only src/browser and src/domain, no npm package, no Node built-in and nothing of the server. Fix the root cause: a rule both sides hold belongs to src/domain; what only the server can do is asked of it over HTTP.",
      severity: "error",
      from: { path: "^src/browser/" },
      to: { pathNot: "^src/(browser|domain)/" },
    },
    {
      name: "only-the-contract-of-the-browser-is-imported",
      comment:
        "Nothing outside src/browser may import it, but for src/browser/contract.ts, which names what the page and its script agree on, and src/publisher, which publishes with the same engine: the rest never runs on the server. Fix the root cause: move what the server needs into src/domain, or name what both agree on in contract.ts.",
      severity: "error",
      from: { pathNot: "^src/(browser|publisher)/" },
      to: { path: "^src/browser/", pathNot: "^src/browser/contract\\.ts$" },
    },
    {
      name: "publisher-imports-no-server-and-no-package",
      comment:
        "src/publisher is the script that agents download and run: it may import only src/publisher, src/browser, src/domain and what Node has built in, no npm package and nothing of the server. Fix the root cause: a rule both sides hold belongs to src/domain; what only the server can do is asked of it over HTTP.",
      severity: "error",
      from: { path: "^src/publisher/" },
      to: {
        pathNot: "^src/(publisher|browser|domain)/",
        dependencyTypesNot: ["core"],
      },
    },
    {
      name: "only-the-contract-of-the-publisher-is-imported",
      comment:
        "Nothing outside src/publisher may import it, but for src/publisher/contract.ts, which names what the script and the tool that tells how to run it agree on: the rest runs on the machine of an agent alone. Fix the root cause: move what the server needs into src/domain, or name what both agree on in contract.ts.",
      severity: "error",
      from: { pathNot: "^src/publisher/" },
      to: {
        path: "^src/publisher/",
        pathNot: "^src/publisher/contract\\.ts$",
      },
    },
    {
      name: "application-imports-only-domain-and-application",
      comment:
        "src/application may import only src/domain and src/application: no adapter, npm package or Node built-in. Fix the root cause: declare what the use case needs as a port in src/application/ports, implement it in src/adapters, and let src/composition pass the implementation in.",
      severity: "error",
      from: { path: "^src/application/" },
      to: { pathNot: "^src/(domain|application)/" },
    },
    {
      name: "only-two-use-cases-take-a-visitor",
      comment:
        "Only src/application/ports/visiting.ts and the two use cases it names, serve-prototype-file.ts and explain-visit.ts, may import src/domain/visitor.ts in src/domain and src/application: a public prototype gives who did not sign in its site and nothing else. Fix the root cause: take an Email, a person who signed in. If someone who did not sign in really has to run this use case too, put its port in visiting.ts and add it here.",
      severity: "error",
      from: {
        path: "^src/(domain|application)/",
        pathNot:
          "^src/application/(ports/visiting|serve-prototype-file|explain-visit)\\.ts$",
      },
      to: { path: "^src/domain/visitor\\.ts$" },
    },
    {
      name: "only-composition-imports-adapters",
      comment:
        "Only the composition root, src/composition, may import src/adapters. Fix the root cause: depend on the port the adapter implements (src/application/ports) and let src/composition pass the adapter in.",
      severity: "error",
      from: { pathNot: "^src/(adapters|composition)/" },
      to: { path: "^src/adapters/" },
    },
    {
      name: "nothing-imports-composition",
      comment:
        "Nothing may import src/composition: it is where everything else is put together. Fix the root cause: move what you need out of it, a value into src/domain, a port into src/application/ports, an implementation into src/adapters, and let src/composition pass it in.",
      severity: "error",
      from: { pathNot: "^src/composition/" },
      to: { path: "^src/composition/" },
    },
    {
      name: "only-the-postgres-adapter-imports-the-driver",
      comment:
        "Only src/adapters/postgres may import pg. Fix the root cause: declare what you need to store or read as a port in src/application/ports and implement it in src/adapters/postgres.",
      severity: "error",
      from: { pathNot: "^src/adapters/postgres/" },
      to: { path: "node_modules/pg/" },
    },
    {
      name: "only-the-postgres-adapter-imports-drizzle",
      comment:
        "Only src/adapters/postgres may import drizzle-orm. Fix the root cause: declare what you need to store or read as a port in src/application/ports and implement it in src/adapters/postgres, whose repositories fail with errors that hold none of the values of a query, which a Drizzle error spells in its message.",
      severity: "error",
      from: { pathNot: "^src/adapters/postgres/" },
      to: { path: "node_modules/drizzle-orm/" },
    },
    {
      name: "only-two-adapters-import-oidc-provider",
      comment:
        "Only src/adapters/authorization-server, which sets the authorization server up, and src/adapters/postgres, for the storage it gives that server, may import oidc-provider. Fix the root cause: what the pages ask of the server goes through what src/adapters/authorization-server answers with, which src/composition passes in, and a use case knows nothing of it.",
      severity: "error",
      from: { pathNot: "^src/adapters/(authorization-server|postgres)/" },
      to: { path: "node_modules/oidc-provider/" },
    },
    {
      name: "only-the-mcp-adapter-imports-the-mcp-sdk",
      comment:
        "Only src/adapters/mcp may import the SDK of the Model Context Protocol. Fix the root cause: what agents call goes through what src/adapters/mcp answers with, a function from a request to its response, which src/composition passes to the HTTP adapter, and a use case knows nothing of the protocol.",
      severity: "error",
      from: { pathNot: "^src/adapters/mcp/" },
      to: { path: "node_modules/@modelcontextprotocol/" },
    },
    {
      name: "only-the-http-adapter-imports-hono",
      comment:
        "Only src/adapters/http may import hono. Fix the root cause: the HTTP adapter is where a request is routed, and a use case knows nothing of requests.",
      severity: "error",
      from: { pathNot: "^src/adapters/http/" },
      to: { path: "node_modules/hono/" },
    },
    {
      name: "only-adapters-import-zod",
      comment:
        "Only src/adapters may import zod. Fix the root cause: an adapter gives a shape to what comes from outside, a request body or the answer of a storage, and a use case takes values the domain has parsed.",
      severity: "error",
      from: { pathNot: "^src/adapters/" },
      to: { path: "node_modules/zod/" },
    },
    {
      name: "views-import-no-use-case",
      comment:
        "A view, under src/adapters/http/ui/views, may import nothing of src/application: it turns what it is given into HTML. Fix the root cause: call the use case in the page that renders the view, in src/adapters/http/ui/pages.tsx, and hand the view what came of it.",
      severity: "error",
      from: { path: "^src/adapters/http/ui/views/" },
      to: { path: "^src/application/" },
    },
    {
      name: "views-take-addresses-from-routes",
      comment:
        "A view, under src/adapters/http/ui/views, may import nothing of src/adapters/http outside src/adapters/http/ui: the addresses it links to are spelled in src/adapters/http/ui/routes.ts. Fix the root cause: export the address from routes.ts and import it from there.",
      severity: "error",
      from: { path: "^src/adapters/http/ui/views/" },
      to: { path: "^src/adapters/http/", pathNot: "^src/adapters/http/ui/" },
    },
    {
      name: "sign-in-addresses-import-nothing",
      comment:
        "src/adapters/http/sign-in-addresses.ts may import nothing: the views reach it through routes.ts, and must not come to depend on what signing in does. Fix the root cause: keep there only the addresses, as constants.",
      severity: "error",
      from: { path: "^src/adapters/http/sign-in-addresses\\.ts$" },
      to: {},
    },
    {
      name: "only-the-node-adapter-imports-the-node-server",
      comment:
        "Only src/adapters/node may import @hono/node-server. Fix the root cause: the application is a function from a request to its response, and src/adapters/node is where that function meets a socket.",
      severity: "error",
      from: { pathNot: "^src/adapters/node/" },
      to: { path: "node_modules/@hono/node-server/" },
    },
    {
      name: "domain-and-application-import-no-telemetry",
      comment:
        "src/domain and src/application may import no logger or telemetry package, pino or @opentelemetry/*: what goes wrong leaves them as an error that is thrown, or as what a port answers, and the edge tells of it. Fix the root cause: throw the error or return it, and let the adapter or src/composition, which builds the report function, write it.",
      severity: "error",
      from: { path: "^src/(domain|application)/" },
      to: { path: "node_modules/(pino|@opentelemetry/[^/]+)/" },
    },
    {
      name: "only-telemetry-imports-opentelemetry",
      comment:
        "Only src/adapters/telemetry and the preload, src/composition/telemetry.ts, may import @opentelemetry/* or import-in-the-middle: the preload loads them only when telemetry is to be sent, and an import from anywhere else would load them in every process, or before the hooks that instrument what it imports. Fix the root cause: configure what an instrumentation records in src/adapters/telemetry/instrumentations.ts, and leave the rest of the application unaware of it.",
      severity: "error",
      from: { pathNot: "^src/(adapters/telemetry/|composition/telemetry\\.ts$)" },
      to: { path: "node_modules/(@opentelemetry/[^/]+|import-in-the-middle)/" },
    },
    {
      name: "only-the-preload-imports-the-sdk",
      comment:
        "Only the preload, src/composition/telemetry.ts, may import the SDK of OpenTelemetry, its exporters and its resources, or the hooks of import-in-the-middle: it starts them once it knows that telemetry is to be sent, before the application imports anything. The metrics SDK and core have rules of their own, below. Fix the root cause: what records is an instrumentation, in src/adapters/telemetry/instrumentations.ts; what sends is the preload.",
      severity: "error",
      from: { pathNot: "^src/composition/telemetry\\.ts$" },
      to: {
        path: "node_modules/(@opentelemetry/(sdk-[^/]+|exporter-[^/]+|resources)|import-in-the-middle)/",
        pathNot: "node_modules/@opentelemetry/sdk-metrics/",
      },
    },
    {
      name: "only-the-preload-and-the-route-import-core",
      comment:
        "Only the preload and src/adapters/telemetry/route.ts may import the core of OpenTelemetry: the preload reads its settings with it, and route.ts names the route of a request in the metadata that the instrumentation of HTTP keeps there. The application imports route.ts only once it knows that telemetry is sent. Fix the root cause: what the application tells the telemetry goes through route.ts, given by the composition.",
      severity: "error",
      from: {
        pathNot: "^src/(composition/telemetry|adapters/telemetry/route)\\.ts$",
      },
      to: { path: "node_modules/@opentelemetry/core/" },
    },
    {
      name: "only-telemetry-keeps-metric-attributes",
      comment:
        "Only the preload and src/adapters/telemetry/instrumentations.ts may import the metrics SDK of OpenTelemetry: the instrumentations tell which attributes a metric keeps, with a view of that SDK, and the preload starts it. Fix the root cause: a metric is kept as views() in src/adapters/telemetry/instrumentations.ts says.",
      severity: "error",
      from: {
        pathNot:
          "^src/(composition/telemetry|adapters/telemetry/instrumentations)\\.ts$",
      },
      to: { path: "node_modules/@opentelemetry/sdk-metrics/" },
    },
    {
      name: "telemetry-settings-import-no-package",
      comment:
        "src/adapters/telemetry/settings.ts may import no npm package: the preload imports it in every process, to decide whether to load OpenTelemetry at all, and it would load the package even when nothing is sent. Fix the root cause: read the environment with what Node gives.",
      severity: "error",
      from: { path: "^src/adapters/telemetry/settings\\.ts$" },
      to: { path: "node_modules/" },
    },
    {
      name: "only-the-log-adapter-imports-pino",
      comment:
        "Only src/adapters/log may import pino. Fix the root cause: take the report function that src/composition builds with the logger of src/adapters/log, and let that adapter decide what a record holds and what it leaves out.",
      severity: "error",
      from: { pathNot: "^src/adapters/log/" },
      to: { path: "node_modules/pino/" },
    },
    {
      name: "only-the-oidc-adapter-imports-openid-client",
      comment:
        "Only src/adapters/oidc may import openid-client. Fix the root cause: ask for what you need of the identity provider through the IdentityProvider port in src/application/ports and implement it in src/adapters/oidc.",
      severity: "error",
      from: { pathNot: "^src/adapters/oidc/" },
      to: { path: "node_modules/openid-client/" },
    },
    {
      name: "src-imports-nothing-else-of-the-repository",
      comment:
        "src may import no file of the repository outside src, such as dev, tests, db or lint: what runs in production is made of src alone. Fix the root cause: move what both need into src and let the other side import it from there.",
      severity: "error",
      from: { path: "^src/" },
      to: { dependencyTypes: ["local"], pathNot: "^src/" },
    },
    {
      name: "src-imports-no-development-package",
      comment:
        "src may import no package listed under devDependencies: production installs none of them. Fix the root cause: list the package under dependencies if production really needs it, or move the code that needs it into dev or tests.",
      severity: "error",
      from: { path: "^src/" },
      to: { dependencyTypes: ["npm-dev"] },
    },
    {
      name: "no-import-cycles",
      comment:
        "Modules import each other in a cycle; type-only imports count. Fix the root cause: extract the code both sides need into a module that both import, or invert one dependency so it points toward the more stable module.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    // TypeScript 7.0 has no compiler API for dependency-cruiser, so swc parses the sources.
    parser: "swc",
    doNotFollow: { path: "node_modules" },
  },
};
