const http = require("http");
const next = require("next");

process.env.NODE_ENV = "production";
const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOST || "0.0.0.0";
const port = Number.parseInt(process.env.PORT || "4015", 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare()
  .then(() => {
    http.createServer((request, response) => handle(request, response)).listen(port, hostname, () => {
      console.log(`[ASKOP] Server listening on http://${hostname}:${port}`);
    });
  })
  .catch((error) => {
    console.error("[ASKOP] Failed to start server:", error);
    process.exit(1);
  });
