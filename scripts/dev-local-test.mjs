// Arranca `next dev` contra la base LOCAL de pruebas (contenedor biosteel-test-pg, puerto 5442).
// Fija DATABASE_URL en el entorno del proceso: Next no pisa variables ya definidas, así que el
// DATABASE_URL del .env (producción) NO se usa. Se niega si el host no es local.
// Uso: node scripts/dev-local-test.mjs   (o la configuración "biosteel-cm-test" de .claude/launch.json)
import { spawn } from "node:child_process";

const PUERTO = process.env.PORT ?? "3013";
const url = process.env.DATABASE_URL_LOCAL_TEST ?? "postgresql://biosteel:biosteel@localhost:5442/biosteel_test";
const host = new URL(url).hostname;
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
  console.error(`Se niega a arrancar: host "${host}" no es local.`);
  process.exit(1);
}
console.log(`BioSteel dev (pruebas) en http://localhost:${PUERTO} — base ${host}:${new URL(url).port}`);

const hijo = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", PUERTO], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url, APP_URL: `http://localhost:${PUERTO}`, NODE_ENV: "development" },
});
hijo.on("exit", (c) => process.exit(c ?? 0));
