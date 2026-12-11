// ==========================================================
// Caja menor Bink — datos y criterios de prueba, SOLO contra una base LOCAL.
//
//   1. Crea usuarios de prueba (Contabilidad, Gerente, colaboradores).
//   2. Carga la tabla del requerimiento (tarjeta madre, 1-nov a 10-dic-2026):
//      12 titulares, 53 transferencias y 21 reintegros, SIEMPRE llamando a la
//      capa de negocio (crearTitular, registrarTransferencia, registrarReintegro).
//   3. Verifica `tableroCajaMenor` contra la tabla (fila por fila y totales).
//   4. Ejecuta los criterios de aceptación sobre titulares de prueba aparte.
//
// Seguridad: se NIEGA a correr si el host de DATABASE_URL no es localhost,
// 127.0.0.1 o ::1. `_env` no pisa variables ya definidas en el entorno, pero
// si DATABASE_URL no viene del entorno el guard lo detendrá (el .env puede
// apuntar a producción).
//
// Uso (PowerShell o bash):
//   DATABASE_URL="postgresql://usuario:clave@localhost:5442/base" \
//   PRUEBA_CREDENCIALES="<ruta fuera del repo>/credenciales-prueba.md" \
//   npm run db:prueba-caja-menor            # datos + verificación + criterios
//   npm run db:prueba-caja-menor -- datos   # solo la tabla y su verificación
//   npm run db:prueba-caja-menor -- criterios
//   npm run db:prueba-caja-menor -- fase2    # recibo, relación y avisos
//   npm run db:prueba-caja-menor -- fondos   # fondos fijos, reposiciones y arqueos
// Requiere: migraciones aplicadas, `npm run db:seed` y `npm run db:caja-menor`.
// Idempotente: no duplica usuarios ni la tabla; los criterios crean datos
// nuevos en cada corrida (titulares "Prueba criterios A/B").
// ==========================================================
import "./_env";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { hash } from "@node-rs/argon2";

// ---------------- Guard de seguridad (antes de tocar Prisma) ----------------
function hostDeUrl(url: string | undefined): { host: string; puerto: string } {
  if (!url) throw new Error("DATABASE_URL no está definida.");
  const u = new URL(url);
  return { host: u.hostname.replace(/^\[|\]$/g, ""), puerto: u.port || "5432" };
}
const { host: HOST, puerto: PUERTO } = hostDeUrl(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1", "::1"].includes(HOST)) {
  console.error(`⛔ Se niega a correr: el host de DATABASE_URL es "${HOST}", no es local.`);
  process.exit(1);
}
(process.env as Record<string, string | undefined>).NODE_ENV ??= "production"; // evita el log de cada query de Prisma
console.log(`Base de datos efectiva: ${HOST}:${PUERTO}`);

const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

// ---------------- Tabla del requerimiento ----------------
interface Colab { nombre: string; transferido: number; reintegrado: number; saldo: number; nTransf: number; nReint: number }
const TABLA: Colab[] = [
  { nombre: "Silia Milena Díaz", transferido: 1186973, reintegrado: 0, saldo: 1186973, nTransf: 8, nReint: 0 },
  { nombre: "Moisés Rincón", transferido: 716000, reintegrado: 52800, saldo: 663200, nTransf: 7, nReint: 3 },
  { nombre: "Emaline Romero", transferido: 650000, reintegrado: 303027, saldo: 346973, nTransf: 9, nReint: 5 },
  { nombre: "Justin Johan Ortiz Ruiz", transferido: 150000, reintegrado: 0, saldo: 150000, nTransf: 4, nReint: 0 },
  { nombre: "Mario Orozco Trillo", transferido: 170000, reintegrado: 30000, saldo: 140000, nTransf: 5, nReint: 1 },
  { nombre: "Karina Rueda", transferido: 130000, reintegrado: 4599, saldo: 125401, nTransf: 3, nReint: 1 },
  { nombre: "Brenda P. Monsalve", transferido: 120000, reintegrado: 0, saldo: 120000, nTransf: 1, nReint: 0 },
  { nombre: "María Parejo", transferido: 150000, reintegrado: 34047, saldo: 115953, nTransf: 5, nReint: 2 },
  { nombre: "Heisa Buelvas", transferido: 230000, reintegrado: 116650, saldo: 113350, nTransf: 3, nReint: 3 },
  { nombre: "Marelvis María Bastidas Martínez", transferido: 191000, reintegrado: 115601, saldo: 75399, nTransf: 6, nReint: 5 },
  { nombre: "Tarek Munir Castañeda Ordoñez", transferido: 60000, reintegrado: 11705, saldo: 48295, nTransf: 1, nReint: 1 },
  { nombre: "Gustavo Adolfo Rodríguez Altahona", transferido: 30000, reintegrado: 0, saldo: 30000, nTransf: 1, nReint: 0 },
];
const TOTAL_TRANSF = 3_783_973;
const TOTAL_TRANSF_N = 53;
const TOTAL_REINT_N = 21;
/** Total de reintegrado que dice el requerimiento; las filas suman 668.429 (ver informe). */
const TOTAL_REINT_REQUERIMIENTO = 685_701;
const DESDE = "2026-11-01";
const HASTA = "2026-12-10";

/** Reparte `total` en `n` montos positivos con pesos distintos y múltiplos de $1.000 salvo el último. */
function repartir(total: number, n: number, semilla: number): number[] {
  if (n === 1) return [total];
  const pesos = Array.from({ length: n }, (_, i) => 3 + ((i * 7 + semilla * 5) % 6)); // 3..8
  const suma = pesos.reduce((a, b) => a + b, 0);
  const partes = pesos.map((p) => Math.max(1000, Math.floor((total * p) / suma / 1000) * 1000));
  const resto = total - partes.slice(0, -1).reduce((a, b) => a + b, 0);
  if (resto <= 0) throw new Error(`No se pudo repartir ${total} en ${n}`);
  partes[n - 1] = resto;
  return partes;
}

/** "AAAA-MM-DD" + días (calendario UTC puro; sin depender de la zona horaria del equipo). */
function mas(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

const PDF_MINIMO = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n", "latin1");
const JPG_MINIMO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);

async function main() {
  const etapa = process.argv[2] ?? "todo";
  const { prisma } = await import("../src/lib/db");
  const cm = await import("../src/lib/negocio/caja-menor");
  const { sumarDias } = await import("../src/lib/negocio/caja-menor/saldos");
  type U = Awaited<ReturnType<typeof usuarioPor>>;

  // ---------------- Resultados ----------------
  let fallas = 0;
  const resultados: string[] = [];
  const marca = (nombre: string, ok: boolean, detalle = "") => {
    if (!ok) fallas++;
    const l = `${ok ? "PASA " : "FALLA"} ${nombre}${detalle ? ` — ${detalle}` : ""}`;
    resultados.push(l);
    console.log(l);
  };
  /** La llamada DEBE lanzar ErrorCajaMenor; `patron` valida el mensaje. */
  async function debeFallar(nombre: string, fn: () => Promise<unknown>, patron: RegExp) {
    try {
      await fn();
      marca(nombre, false, "no lanzó error");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      marca(nombre, patron.test(msg), `mensaje: "${msg}"`);
    }
  }

  async function usuarioPor(email: string) {
    return prisma.usuario.findUniqueOrThrow({ where: { email }, include: { rol: true } });
  }

  // ---------------- Usuarios de prueba ----------------
  const credenciales: string[] = [];
  async function asegurarUsuario(email: string, nombre: string, rolNombre: string) {
    const existe = await prisma.usuario.findUnique({ where: { email } });
    if (existe) return existe;
    const clave = `Cm-${randomBytes(6).toString("hex")}-Xq!`;
    const rol = await prisma.rol.findUniqueOrThrow({ where: { nombre: rolNombre } });
    const u = await prisma.usuario.create({
      data: { nombre, email, passwordHash: await hash(clave, ARGON), rolId: rol.id, sedeId: null, activo: true },
    });
    credenciales.push(`| ${rolNombre} | ${nombre} | ${email} | ${clave} |`);
    return u;
  }
  await asegurarUsuario("contabilidad.prueba@biosteel.local", "Contabilidad Prueba", "Contabilidad – Caja menor");
  await asegurarUsuario("gerente.prueba@biosteel.local", "Gerente Prueba", "Gerente");
  await asegurarUsuario("karina.rueda.prueba@biosteel.local", "Karina Rueda (prueba)", "Colaborador – Caja menor");
  await asegurarUsuario("colab.a.prueba@biosteel.local", "Colaborador A (criterios)", "Colaborador – Caja menor");
  await asegurarUsuario("colab.b.prueba@biosteel.local", "Colaborador B (criterios)", "Colaborador – Caja menor");
  await asegurarUsuario("andrea.prueba@biosteel.local", "Andrea (fondo principal, prueba)", "Contabilidad – Caja menor");
  await asegurarUsuario("yeraldin.prueba@biosteel.local", "Yeraldin (fondo Santa Marta, prueba)", "Colaborador – Caja menor");
  if (credenciales.length > 0) {
    const ruta = process.env.PRUEBA_CREDENCIALES;
    if (!ruta) console.log("⚠️ Usuarios nuevos creados pero PRUEBA_CREDENCIALES no está definida: no se guardaron las claves.");
    else {
      const admin = process.env.SEED_ADMIN_EMAIL && process.env.SEED_ADMIN_PASSWORD
        ? [`| Administrador (seed) | ${process.env.SEED_ADMIN_NOMBRE ?? "Admin"} | ${process.env.SEED_ADMIN_EMAIL} | ${process.env.SEED_ADMIN_PASSWORD} |`] : [];
      fs.writeFileSync(ruta,
        `# Credenciales de prueba (solo base local ${HOST}:${PUERTO})\n\n| Rol | Nombre | Correo | Clave |\n|---|---|---|---|\n${[...admin, ...credenciales].join("\n")}\n`, "utf8");
      console.log(`Credenciales guardadas en el archivo indicado (${credenciales.length} usuarios nuevos).`);
    }
  }

  const contab = await usuarioPor("contabilidad.prueba@biosteel.local");
  const gerente = await usuarioPor("gerente.prueba@biosteel.local");
  const karinaUsr = await usuarioPor("karina.rueda.prueba@biosteel.local");
  const hoy = cm.hoyBogota();

  // ---------------- 2) Tabla del requerimiento ----------------
  async function cargarTabla() {
    console.log("\n== Carga de la tabla del requerimiento ==");
    for (const [idx, c] of TABLA.entries()) {
      let t = await prisma.titularCajaMenor.findUnique({ where: { nombre: c.nombre } });
      if (!t) {
        const r = await cm.crearTitular(contab, {
          nombre: c.nombre, usuarioId: c.nombre === "Karina Rueda" ? karinaUsr.id : null, esTarjetaMadre: false, activo: true,
        });
        t = await prisma.titularCajaMenor.findUniqueOrThrow({ where: { id: r.titularId } });
      }
      const ya = await prisma.transferenciaCajaMenor.count({ where: { titularId: t.id } });
      if (ya > 0) { console.log(`   · ${c.nombre}: ya tiene ${ya} transferencias, se omite`); continue; }

      const montos = repartir(c.transferido, c.nTransf, idx + 1);
      const ids: { id: number; valor: number; fecha: string }[] = [];
      for (let i = 0; i < c.nTransf; i++) {
        const offset = c.nTransf === 1 ? (idx * 3) % 40 : Math.round((i * 39) / (c.nTransf - 1)); // 0..39 → 1-nov..10-dic
        const fecha = mas(DESDE, offset);
        const r = await cm.registrarTransferencia(contab, {
          titularId: t.id, fecha, valor: montos[i]!, refBink: `PRUEBA-${idx + 1}-${i + 1}`, concepto: `Anticipo caja menor ${c.nombre}`,
        });
        ids.push({ id: r.transferenciaId, valor: montos[i]!, fecha });
      }
      if (c.nReint > 0) {
        // Reintegros sobre las nReint transferencias más grandes, proporcionales a su valor (nunca exceden la transferencia).
        const elegidas = [...ids].sort((a, b) => b.valor - a.valor).slice(0, c.nReint);
        const sumaElegidas = elegidas.reduce((s, e) => s + e.valor, 0);
        const partes = elegidas.map((e) => Math.floor((c.reintegrado * e.valor) / sumaElegidas));
        partes[0]! += c.reintegrado - partes.reduce((a, b) => a + b, 0);
        for (let j = 0; j < elegidas.length; j++) {
          const fecha = mas(elegidas[j]!.fecha, 3) > HASTA ? HASTA : mas(elegidas[j]!.fecha, 3);
          await cm.registrarReintegro(contab, {
            titularId: t.id, transferenciaId: elegidas[j]!.id, fecha, valor: partes[j]!, referencia: `REINT-PRUEBA-${idx + 1}-${j + 1}`,
          });
        }
      }
      console.log(`   + ${c.nombre}: ${c.nTransf} transferencias, ${c.nReint} reintegros`);
    }
  }

  // ---------------- 3) Verificación del tablero ----------------
  async function verificarTablero() {
    console.log("\n== Verificación de tableroCajaMenor (1-nov a 10-dic-2026) ==");
    const tab = await cm.tableroCajaMenor(contab, { desde: DESDE, hasta: HASTA });
    const porNombre = new Map(tab.filas.map((f) => [f.nombre, f]));
    let sumTransf = 0, sumReint = 0, sumSaldo = 0, sumN = 0;
    for (const c of TABLA) {
      const f = porNombre.get(c.nombre);
      const ok = !!f && f.transferido === c.transferido && f.reintegrado === c.reintegrado && f.saldoContable === c.saldo
        && f.saldoComprometido === c.saldo && f.nTransferencias === c.nTransf && f.legalizadoAprobado === 0 && f.enRevision === 0;
      marca(`Tablero ${c.nombre}`, ok,
        f ? `transf ${f.transferido}/${c.transferido}, reint ${f.reintegrado}/${c.reintegrado}, saldo ${f.saldoContable}/${c.saldo} (comprom. ${f.saldoComprometido}), n ${f.nTransferencias}/${c.nTransf}` : "sin fila");
      if (f) { sumTransf += f.transferido; sumReint += f.reintegrado; sumSaldo += f.saldoContable; sumN += f.nTransferencias; }
    }
    const reintN = await prisma.reintegroCajaMenor.count({ where: { titular: { nombre: { in: TABLA.map((c) => c.nombre) } } } });
    marca("Total transferido = 3.783.973", sumTransf === TOTAL_TRANSF, `${sumTransf}`);
    marca("Total nº transferencias = 53", sumN === TOTAL_TRANSF_N, `${sumN}`);
    marca("Total nº reintegros = 21", reintN === TOTAL_REINT_N, `${reintN}`);
    const reintFilas = TABLA.reduce((s, c) => s + c.reintegrado, 0);
    marca("Total reintegrado = suma de las filas de la tabla", sumReint === reintFilas, `tablero ${sumReint}, suma filas ${reintFilas}`);
    console.log(`   · NOTA: el requerimiento dice ${TOTAL_REINT_REQUERIMIENTO} reintegrado en total, pero sus filas suman ${reintFilas} (diferencia ${TOTAL_REINT_REQUERIMIENTO - reintFilas}).`);
    marca("Saldo contable total = transferido − reintegrado (filas)", sumSaldo === TOTAL_TRANSF - reintFilas, `${sumSaldo}`);
    // KPIs: con los titulares de criterios ya creados (corridas previas) caen más transferencias en el rango, así que se compara contra todas las filas.
    const k = tab.kpis;
    const sumF = (c: "transferido" | "reintegrado" | "saldoContable" | "enRevision" | "nTransferencias") => tab.filas.reduce((s, f) => s + f[c], 0);
    marca("KPIs cuadran con la suma de las filas",
      k.transferido === sumF("transferido") && k.reintegrado === sumF("reintegrado") && k.pendiente === sumF("saldoContable")
      && k.enRevision === sumF("enRevision") && k.nTransferencias === sumF("nTransferencias") && k.legalizado === tab.filas.reduce((s, f) => s + f.legalizadoAprobado, 0),
      `transf ${k.transferido}, reint ${k.reintegrado}, pendiente ${k.pendiente}, vencido ${k.vencido}, n ${k.nTransferencias}, nVencidas ${k.nVencidas}`);
    const extra = tab.filas.length - TABLA.length;
    if (extra === 0) {
      marca("KPIs exactos (sin datos de criterios en el rango)", k.transferido === TOTAL_TRANSF && k.nTransferencias === TOTAL_TRANSF_N && k.pendiente === TOTAL_TRANSF - reintFilas,
        `transferido ${k.transferido}, nTransf ${k.nTransferencias}, pendiente ${k.pendiente}`);
    } else console.log(`   · (${extra} fila(s) de titulares de criterios en el rango: KPIs exactos solo en la primera corrida)`);
    // Criterio de aceptación: tablero y arqueo al mismo corte dan el mismo saldo pendiente por colaborador (TODOS los titulares).
    const tabCorte = await cm.tableroCajaMenor(contab, { hasta: HASTA });
    const arq = await cm.reporteArqueo(contab, { corte: HASTA });
    const difs: string[] = [];
    const mapT = new Map(tabCorte.filas.map((f) => [f.titularId, f]));
    for (const a of arq.filas) {
      const f = mapT.get(a.titularId);
      if (!f || f.saldoContable !== a.saldo || f.legalizadoAprobado !== a.legalizado || f.reintegrado !== a.reintegrado || f.transferido !== a.transferido) {
        difs.push(`${a.nombre}: arqueo ${a.saldo}, tablero ${f?.saldoContable ?? "sin fila"}`);
      }
    }
    marca(`Tablero y arqueo al ${HASTA} coinciden en TODOS los titulares (${arq.filas.length})`,
      difs.length === 0 && tabCorte.filas.length === arq.filas.length && tabCorte.kpis.pendiente === arq.totales.saldo,
      difs.length ? difs.join("; ") : `saldo total ${arq.totales.saldo}`);
  }

  // ---------------- 4) Criterios de aceptación ----------------
  async function criterios() {
    console.log("\n== Criterios de aceptación ==");
    const rubro = (await cm.listarRubros(true))[0];
    const { validarBytes } = await import("../src/lib/negocio/caja-menor/archivos");
    const pdf = validarBytes(PDF_MINIMO, "factura.pdf");
    const jpg = validarBytes(JPG_MINIMO, "recibo.jpg");
    if (!rubro) throw new Error("Faltan rubros: corra npm run db:caja-menor.");

    async function titularCriterio(nombre: string, email: string, nombreUsuario: string) {
      const usr = await asegurarUsuario(email, nombreUsuario, "Colaborador – Caja menor");
      let t = await prisma.titularCajaMenor.findUnique({ where: { nombre } });
      if (!t) {
        const r = await cm.crearTitular(contab, { nombre, usuarioId: usr.id, esTarjetaMadre: false, activo: true });
        t = await prisma.titularCajaMenor.findUniqueOrThrow({ where: { id: r.titularId } });
      }
      return { t, usr: await usuarioPor(email) };
    }
    const A = await titularCriterio("Prueba criterios A", "colab.a.prueba@biosteel.local", "Colaborador A (criterios)");
    const B = await titularCriterio("Prueba criterios B", "colab.b.prueba@biosteel.local", "Colaborador B (criterios)");
    const colA: U = A.usr, colB: U = B.usr;
    const ayer = sumarDias(hoy, -1);

    const nuevaTransf = async (usr: U, titularId: number, valor: number, fecha = ayer, archivo = null as typeof pdf | null) =>
      (await cm.registrarTransferencia(usr, { titularId, fecha, valor, concepto: "Anticipo de prueba (criterios)" }, archivo)).transferenciaId;
    const base = (tid: number, valor: number, extra: Record<string, unknown> = {}) => ({
      tipo: "CUENTA_COBRO" as const, rubroId: rubro.id, fechaGasto: ayer, valor, tercero: "Tercero Prueba SAS", terceroDoc: "900123456-7",
      detalle: "Gasto de prueba", aplicaciones: [{ transferenciaId: tid, valor }], ...extra,
    });
    const transf = async (usr: U, id: number) => (await cm.miCajaMenor(usr))!.transferencias.find((t) => t.id === id)!;
    const version = async (usr: U, id: number) => cm.versionSoporte((await cm.detalleSoporte(usr, id)).updatedAt);

    // C1: el colaborador solo ve lo suyo
    {
      const tA = await nuevaTransf(contab, A.t.id, 80_000, ayer, pdf);
      const sA = (await cm.crearSoporte(colA, base(tA, 10_000), pdf)).soporteId;
      const mioB = await cm.miCajaMenor(colB);
      marca("C1 miCajaMenor(B) no contiene transferencias de A", !!mioB && mioB.transferencias.every((t) => t.titularId === B.t.id) && !mioB.transferencias.some((t) => t.id === tA));
      await debeFallar("C1 detalleTransferencia(B, id de A) → no existe", () => cm.detalleTransferencia(colB, tA), /no existe/i);
      await debeFallar("C1 detalleSoporte(B, soporte de A) → no existe", () => cm.detalleSoporte(colB, sA), /no existe/i);
      await debeFallar("C1 obtenerArchivo(B, comprobante de A) → no existe", () => cm.obtenerArchivo(colB, "transferencia", tA), /no existe/i);
      const sArch = (await cm.crearSoporte(colA, base(tA, 5_000, { tipo: "CUENTA_COBRO" }), pdf)).soporteId;
      await debeFallar("C1 obtenerArchivo(B, soporte de A) → no existe", () => cm.obtenerArchivo(colB, "soporte", sArch), /no existe/i);
      await debeFallar("C1 obtenerArchivo con ID inexistente → mismo mensaje", () => cm.obtenerArchivo(colB, "soporte", 99_999_999), /no existe/i);
      const propio = await cm.obtenerArchivo(colA, "soporte", sArch);
      marca("C1 el dueño sí obtiene su archivo", propio.mime === "application/pdf" && propio.contenido.length === pdf.tamano);
      await debeFallar("C1 colaborador no ve el tablero", () => cm.tableroCajaMenor(colB), /permiso/i);
      await debeFallar("C1 colaborador no registra transferencias", () => cm.registrarTransferencia(colA, { titularId: A.t.id, fecha: ayer, valor: 1000, concepto: "Intento" }), /permiso/i);
      await debeFallar("C1 colaborador no aprueba soportes", () => cm.aprobarSoporte(colB, sA, "CONTABILIDAD", "0"), /permiso/i);
    }

    // C5: transferencia de 200.000 sin restricción (y base de C4)
    const t200 = await nuevaTransf(contab, A.t.id, 200_000);
    marca("C5 transferencia de 200.000 se registra sin restricción", (await transf(colA, t200)).valor === 200_000);

    // C3: soporte 45.401 + reintegro 4.599 cierran transferencia de 50.000
    {
      const t50 = await nuevaTransf(contab, A.t.id, 50_000);
      const s = (await cm.crearSoporte(colA, base(t50, 45_401), pdf)).soporteId;
      await cm.registrarReintegro(colA, { transferenciaId: t50, fecha: hoy, valor: 4_599 });
      const antes = await transf(colA, t50);
      marca("C3 antes de aprobar: En revisión (comprometido 0)", antes.estado === "EN_REVISION" && antes.saldos.comprometido === 0 && antes.saldos.contable === 45_401,
        `estado ${antes.estado}, comprometido ${antes.saldos.comprometido}, contable ${antes.saldos.contable}`);
      const r = await cm.aprobarSoporte(contab, s, "CONTABILIDAD", await version(contab, s));
      const desp = await transf(colA, t50);
      marca("C3 tras aprobación de Contabilidad: Legalizada", r.estado === "APROBADO" && desp.estado === "LEGALIZADA" && desp.saldos.contable === 0, `estado ${desp.estado}`);
    }

    // C2 + C4: Gerencia y tope
    {
      const sBajo = (await cm.crearSoporte(colA, base(t200, 20_000), pdf)).soporteId;
      await debeFallar("C2 Gerencia no registra transferencias", () => cm.registrarTransferencia(gerente, { titularId: A.t.id, fecha: ayer, valor: 10_000, concepto: "Intento gerencia" }), /permiso/i);
      await debeFallar("C2 Gerencia no aprueba soporte bajo el tope (como GERENCIA)", async () => cm.aprobarSoporte(gerente, sBajo, "GERENCIA", await version(contab, sBajo)), /sobre el tope/i);
      await debeFallar("C2 Gerencia no aprueba bajo el tope (como CONTABILIDAD)", async () => cm.aprobarSoporte(gerente, sBajo, "CONTABILIDAD", await version(contab, sBajo)), /permiso/i);
      await debeFallar("C2 Gerencia no rechaza soporte bajo el tope", async () => cm.rechazarSoporte(gerente, sBajo, "motivo de prueba", "GERENCIA", await version(contab, sBajo)), /sobre el tope/i);

      await debeFallar("C4 soporte de 180.000 sin justificación falla", () => cm.crearSoporte(colA, base(t200, 180_000), pdf), /justificaci/i);
      const r = await cm.crearSoporte(colA, base(t200, 180_000, { justificacion: "Compra urgente de insumos para el evento" }), pdf);
      const det = await cm.detalleSoporte(colA, r.soporteId);
      marca("C4 con justificación queda En revisión y sobre el tope", det.estado === "EN_REVISION" && det.sobreTope && r.sobreTope);
      const c1 = await cm.aprobarSoporte(contab, r.soporteId, "CONTABILIDAD", await version(contab, r.soporteId));
      marca("C4 tras Contabilidad sigue En revisión (falta Gerencia)", c1.estado === "EN_REVISION");
      await debeFallar("C4 Contabilidad no puede aprobar dos veces", async () => cm.aprobarSoporte(contab, r.soporteId, "CONTABILIDAD", await version(contab, r.soporteId)), /ya aprob|Solo se aprueban/i);
      const g1 = await cm.aprobarSoporte(gerente, r.soporteId, "GERENCIA", await version(contab, r.soporteId));
      marca("C4 tras Gerencia (persona distinta) queda Aprobado", g1.estado === "APROBADO", `estado ${g1.estado}`);
      // Misma persona con las dos aprobaciones (admin tiene ambos permisos): segundo soporte sobre el tope
      // Admin (tiene revisar y aprobar_tope): el de SEED_ADMIN_EMAIL si existe en esta base; si no, el primer Administrador.
      const adminSeed = process.env.SEED_ADMIN_EMAIL ? await prisma.usuario.findUnique({ where: { email: process.env.SEED_ADMIN_EMAIL } }) : null;
      const admin = await usuarioPor(adminSeed?.email
        ?? (await prisma.usuario.findFirstOrThrow({ where: { rol: { nombre: "Administrador" }, activo: true }, orderBy: { id: "asc" } })).email);
      const t2 = await nuevaTransf(contab, A.t.id, 200_000);
      const r2 = await cm.crearSoporte(colA, base(t2, 160_000, { justificacion: "Mantenimiento correctivo urgente" }), pdf);
      await cm.aprobarSoporte(admin, r2.soporteId, "CONTABILIDAD", await version(admin, r2.soporteId));
      await debeFallar("C4 la misma persona no da las dos aprobaciones", async () => cm.aprobarSoporte(admin, r2.soporteId, "GERENCIA", await version(admin, r2.soporteId)), /misma persona/i);
      const g2 = await cm.aprobarSoporte(gerente, r2.soporteId, "GERENCIA", await version(admin, r2.soporteId));
      marca("C4 orden inverso/otra persona: Aprobado", g2.estado === "APROBADO");
    }

    // C6: rechazo devuelve el saldo
    {
      const t100 = await nuevaTransf(contab, A.t.id, 100_000);
      const s = (await cm.crearSoporte(colA, base(t100, 30_000), pdf)).soporteId;
      const a = (await transf(colA, t100)).saldos;
      await cm.rechazarSoporte(contab, s, "Factura ilegible", "CONTABILIDAD", await version(contab, s));
      const d = (await transf(colA, t100)).saldos;
      marca("C6 rechazo devuelve el saldo", a.comprometido === 70_000 && d.comprometido === 100_000 && d.contable === 100_000, `comprometido ${a.comprometido} → ${d.comprometido}`);
    }

    // C7: vencida
    {
      const t5 = await nuevaTransf(contab, A.t.id, 25_000, sumarDias(hoy, -5));
      const t4 = await nuevaTransf(contab, A.t.id, 26_000, sumarDias(hoy, -4));
      const v5 = await transf(colA, t5), v4 = await transf(colA, t4);
      marca("C7 transferencia sin soportes de hace 5 días → Vencida", v5.estado === "VENCIDA", `estado ${v5.estado}`);
      marca("C7 (control) de hace 4 días → Pendiente", v4.estado === "PENDIENTE", `estado ${v4.estado}`);
    }

    // C8: factura sin número ni CUFE; duplicado
    {
      const tA = await nuevaTransf(contab, A.t.id, 90_000);
      const tB = await nuevaTransf(contab, B.t.id, 90_000);
      await debeFallar("C8 factura sin archivo no se guarda", () => cm.crearSoporte(colA, base(tA, 10_000, { tipo: "FACTURA_ELECTRONICA" }), null), /archivo|adjunt/i);
      await debeFallar("C8 un soporte tipo recibo no se crea por crearSoporte (solo con recibo digital)", () => cm.crearSoporte(colA, base(tA, 10_000, { tipo: "RECIBO_CAJA_MENOR" }), null), /recibo digital/i);
      const r = await cm.crearSoporte(colA, base(tA, 10_000, { tipo: "FACTURA_ELECTRONICA" }), pdf);
      const s = await cm.detalleSoporte(colA, r.soporteId);
      marca("C8 factura sin número ni CUFE (con archivo) se guarda", s.estado === "EN_REVISION" && s.numero === null && s.cufe === null && s.archivo != null);
      const nro = `FE-${Date.now() % 100000}`;
      const p1 = await cm.crearSoporte(colA, base(tA, 11_000, { tipo: "FACTURA_ELECTRONICA", numero: nro, terceroDoc: "900.555.111-2" }), jpg);
      const p2 = await cm.crearSoporte(colB, base(tB, 12_000, { tipo: "FACTURA_ELECTRONICA", numero: nro, terceroDoc: "9005551112" }), pdf);
      marca("C8 primera factura con número no avisa", p1.avisos.length === 0, JSON.stringify(p1.avisos));
      marca("C8 mismo número + NIT repetido da aviso de duplicado (y se guarda)", p2.avisos.some((a) => /duplicado/i.test(a)) && (await cm.detalleSoporte(colB, p2.soporteId)).estado === "EN_REVISION", JSON.stringify(p2.avisos));
    }

    // C9: versión del soporte
    {
      const t = await nuevaTransf(contab, A.t.id, 60_000);
      const s = (await cm.crearSoporte(colA, base(t, 15_000), pdf)).soporteId;
      const vVieja = await version(colA, s);
      await new Promise((r) => setTimeout(r, 20));
      await cm.editarSoporte(colA, s, base(t, 16_000, { detalle: "Detalle corregido por el titular" }));
      await debeFallar("C9 aprobar con versión vieja falla", () => cm.aprobarSoporte(contab, s, "CONTABILIDAD", vVieja), /modificado/i);
      await debeFallar("C9 rechazar con versión vieja falla", () => cm.rechazarSoporte(contab, s, "motivo de prueba", "CONTABILIDAD", vVieja), /modificado/i);
      const ok = await cm.aprobarSoporte(contab, s, "CONTABILIDAD", await version(contab, s));
      marca("C9 con la versión nueva sí aprueba", ok.estado === "APROBADO");
      await debeFallar("C9 el dueño no edita un soporte aprobado", () => cm.editarSoporte(colA, s, base(t, 17_000)), /aprobado/i);
    }

    // C10: tablero = suma por colaborador (contra SQL independiente)
    {
      const tab = await cm.tableroCajaMenor(contab, { desde: "2026-01-01", hasta: hoy });
      const sum = (c: "saldoContable" | "saldoComprometido") => tab.filas.reduce((s, f) => s + f[c], 0);
      const filas = await prisma.$queryRaw<{ contable: bigint; comprometido: bigint }[]>`
        SELECT
          COALESCE(SUM(t.valor),0)
            - COALESCE((SELECT SUM(a.valor) FROM "AplicacionSoporteCajaMenor" a JOIN "SoporteCajaMenor" s ON s.id = a."soporteId" WHERE s.estado = 'APROBADO'),0)
            - COALESCE((SELECT SUM(r.valor) FROM "ReintegroCajaMenor" r),0) AS contable,
          COALESCE(SUM(t.valor),0)
            - COALESCE((SELECT SUM(a.valor) FROM "AplicacionSoporteCajaMenor" a JOIN "SoporteCajaMenor" s ON s.id = a."soporteId" WHERE s.estado IN ('APROBADO','EN_REVISION')),0)
            - COALESCE((SELECT SUM(r.valor) FROM "ReintegroCajaMenor" r),0) AS comprometido
        FROM "TransferenciaCajaMenor" t WHERE t.fecha BETWEEN '2026-01-01' AND ${hoy}::date`;
      const sql = { contable: Number(filas[0]!.contable), comprometido: Number(filas[0]!.comprometido) };
      marca("C10 saldo contable del tablero = suma por colaborador = SQL independiente",
        tab.kpis.pendiente === sum("saldoContable") && sum("saldoContable") === sql.contable, `kpi ${tab.kpis.pendiente}, filas ${sum("saldoContable")}, sql ${sql.contable}`);
      marca("C10 saldo comprometido por colaborador suma = SQL independiente", sum("saldoComprometido") === sql.comprometido, `filas ${sum("saldoComprometido")}, sql ${sql.comprometido}`);
    }
  }

  // ---------------- 5) Fase 2: recibo, relación de legalización y avisos ----------------
  async function fase2() {
    console.log("\n== Fase 2: recibo, relación y avisos ==");
    const rubro = (await cm.listarRubros(true))[0];
    if (!rubro) throw new Error("Faltan rubros: corra npm run db:caja-menor.");
    const { pngPrueba } = await import("../src/lib/negocio/caja-menor/png-prueba");
    const firma = `data:image/png;base64,${pngPrueba().toString("base64")}`;
    const colA = await usuarioPor("colab.a.prueba@biosteel.local");
    const colB = await usuarioPor("colab.b.prueba@biosteel.local");
    const A = await prisma.titularCajaMenor.findUniqueOrThrow({ where: { usuarioId: colA.id } });
    const ayer = sumarDias(hoy, -1);
    const nuevaTransf = async (valor: number, fecha = ayer) =>
      (await cm.registrarTransferencia(contab, { titularId: A.id, fecha, valor, concepto: "Anticipo de prueba (fase 2)" })).transferenciaId;
    const recibo = (tid: number, valor: number, extra: Record<string, unknown> = {}) => ({
      ciudad: "Barranquilla", fecha: ayer, pagadoA: "Taxi placa ABC123", tipoId: "CC" as const, numeroId: "1.234.567",
      concepto: "Taxi a la clínica (prueba)", rubroId: rubro.id, valor, aplicaciones: [{ transferenciaId: tid, valor }], ...extra,
    });
    const transf = async (id: number) => (await cm.miCajaMenor(colA))!.transferencias.find((t) => t.id === id)!;
    const version = async (id: number) => cm.versionSoporte((await cm.detalleSoporte(contab, id)).updatedAt);

    // R1: consecutivo sin saltos, anulado conserva su número, valor en letras
    const tR = await nuevaTransf(200_000);
    const r1 = await cm.crearRecibo(colA, recibo(tR, 20_000), firma);
    const r2 = await cm.crearRecibo(colA, recibo(tR, 15_000, { firmoColaborador: true }), firma);
    const r3 = await cm.crearRecibo(colA, recibo(tR, 10_000), firma);
    const n = (c: string) => Number(c.slice(4));
    marca("R1 consecutivos seguidos RCM", n(r2.consecutivo) === n(r1.consecutivo) + 1 && n(r3.consecutivo) === n(r2.consecutivo) + 1,
      `${r1.consecutivo}, ${r2.consecutivo}, ${r3.consecutivo}`);
    const d1 = await cm.detalleRecibo(colA, r1.reciboId);
    marca("R1 valor en letras y soporte EN_REVISION tipo recibo", d1.valorLetras === "Veinte mil pesos m/cte." && d1.soporte.estado === "EN_REVISION" && d1.tieneFirma,
      d1.valorLetras);
    const antes = (await transf(tR)).saldos.comprometido;
    await cm.anularRecibo(colA, r2.reciboId, "Valor mal digitado en el recibo");
    const d2 = await cm.detalleRecibo(colA, r2.reciboId);
    marca("R1 anulado conserva número, soporte RECHAZADO y saldo devuelto",
      d2.estado === "ANULADO" && d2.consecutivo === r2.consecutivo && d2.soporte.estado === "RECHAZADO" && (await transf(tR)).saldos.comprometido === antes + 15_000);
    const r4 = await cm.crearRecibo(colA, recibo(tR, 5_000), firma);
    marca("R1 tras anular, el siguiente NO reutiliza el número", n(r4.consecutivo) === n(r3.consecutivo) + 1, r4.consecutivo);
    const lista = await cm.listarRecibos(colA, {});
    marca("R1 el anulado sigue en la lista", lista.some((x) => x.id === r2.reciboId && x.estado === "ANULADO"));
    await debeFallar("R1 anular dos veces falla", () => cm.anularRecibo(colA, r2.reciboId, "Otra vez por error"), /ya está anulado/i);
    await debeFallar("R1 B no ve el recibo de A", () => cm.detalleRecibo(colB, r1.reciboId), /no existe/i);
    await debeFallar("R1 B no anula el recibo de A", () => cm.anularRecibo(colB, r1.reciboId, "Intento ajeno"), /no existe/i);
    await debeFallar("R1 B no descarga la firma de A", () => cm.obtenerArchivo(colB, "firma", r1.reciboId), /no existe/i);
    await debeFallar("R1 el soporte del recibo no se edita por la vía de soportes", () => cm.editarSoporte(colA, r1.soporteId, {
      tipo: "RECIBO_CAJA_MENOR", rubroId: rubro.id, fechaGasto: ayer, valor: 20_000, tercero: "Taxi prueba", terceroDoc: "1234567", detalle: "Cambio",
      aplicaciones: [{ transferenciaId: tR, valor: 20_000 }] }), /anule el recibo/i);
    await debeFallar("R1 el soporte del recibo no se elimina", () => cm.eliminarSoporte(colA, r1.soporteId), /anule el recibo/i);
    await debeFallar("R1 firma que no es PNG falla", () => cm.crearRecibo(colA, recibo(tR, 1_000), "data:image/jpeg;base64,/9j/4AAQ"), /PNG/i);
    await debeFallar("R1 recibo sobre el tope sin justificación falla", () => cm.crearRecibo(colA, recibo(tR, 160_000), firma), /justificaci/i);
    const rTope = await cm.crearRecibo(colA, recibo(tR, 151_000, { justificacion: "Transporte de material urgente a cirugía" }), firma);
    const avTope = await prisma.avisoCajaMenor.findFirst({ where: { tipo: "SOBRE_TOPE", referencia: `S${rTope.soporteId}` } });
    marca("R1 recibo sobre el tope encola aviso a Gerencia", rTope.sobreTope && avTope?.estado === "PENDIENTE");

    // R2: PDF del recibo (marca de agua y aprobaciones)
    const pdf0 = await cm.datosPdfRecibo(colA, r1.reciboId);
    marca("R2 PDF pendiente lleva marca de agua", pdf0.marcaAgua === "PENDIENTE DE APROBACIÓN" && pdf0.firma != null && pdf0.firma.contenido.length > 0);
    await cm.aprobarSoporte(contab, r1.soporteId, "CONTABILIDAD", await version(r1.soporteId));
    const pdf1 = await cm.datosPdfRecibo(contab, r1.reciboId);
    marca("R2 PDF aprobado sin marca y con aprobación de Contabilidad", pdf1.marcaAgua === null && pdf1.aprobaciones.contabilidad?.nombre === contab.nombre,
      JSON.stringify(pdf1.aprobaciones.contabilidad));
    marca("R2 PDF anulado lleva marca ANULADO", (await cm.datosPdfRecibo(colA, r2.reciboId)).marcaAgua === "ANULADO");
    await debeFallar("R2 recibo aprobado no se anula sin reversa", () => cm.anularRecibo(colA, r1.reciboId, "Ya no lo quiero"), /reversar/i);

    // L1: relación de legalización
    const tL = await nuevaTransf(90_000);
    const sL = (await cm.crearSoporte(colA, { tipo: "CUENTA_COBRO", rubroId: rubro.id, fechaGasto: ayer, valor: 30_000, tercero: "Mensajero SAS",
      terceroDoc: "900111222", detalle: "Mensajería de muestras", aplicaciones: [{ transferenciaId: tL, valor: 30_000 }] },
      (await import("../src/lib/negocio/caja-menor/archivos")).validarBytes(PDF_MINIMO, "cc.pdf"))).soporteId;
    await cm.aprobarSoporte(contab, sL, "CONTABILIDAD", await version(sL));
    const elegibles = await cm.soportesParaRelacion(contab, { desde: ayer, hasta: hoy, titularId: A.id });
    marca("L1 soportes aprobados disponibles para relación", elegibles.some((x) => x.soporteId === sL) && elegibles.some((x) => x.soporteId === r1.soporteId)
      && elegibles.every((x) => x.estado === "APROBADO"));
    await debeFallar("L1 colaborador no crea relaciones", () => cm.crearRelacion(colA, { desde: ayer, hasta: hoy, soporteIds: [sL] }), /permiso/i);
    await debeFallar("L1 soporte en revisión no entra", () => cm.crearRelacion(contab, { desde: ayer, hasta: hoy, soporteIds: [r3.soporteId] }), /no está aprobado/i);
    const rel = await cm.crearRelacion(contab, { desde: ayer, hasta: hoy, soporteIds: [sL, r1.soporteId] });
    marca("L1 relación RL con total", /^RL-\d{4}-\d{3,}$/.test(rel.consecutivo) && rel.total === 50_000 && rel.nSoportes === 2, `${rel.consecutivo} ${rel.total}`);
    await debeFallar("L1 el mismo soporte no entra en otra relación", () => cm.crearRelacion(contab, { desde: ayer, hasta: hoy, soporteIds: [sL] }), /otra relación/i);
    await debeFallar("L1 soporte en relación no se reversa", () => cm.reversarSoporte(contab, sL, "Error de digitación"), /relación/i);
    await debeFallar("L1 soporte en relación no se edita", () => cm.editarSoporte(colA, sL, { tipo: "CUENTA_COBRO", rubroId: rubro.id, fechaGasto: ayer,
      valor: 30_000, tercero: "Mensajero SAS", terceroDoc: "900111222", detalle: "Cambio", aplicaciones: [{ transferenciaId: tL, valor: 30_000 }] }), /relación/i);
    await debeFallar("L1 soporte en relación no se elimina", () => cm.eliminarSoporte(colA, sL), /relación/i);
    await debeFallar("L1 recibo en relación no se anula", () => cm.anularRecibo(contab, r1.reciboId, "Intento de anulación"), /relación/i);
    const pdfRel = await cm.datosPdfRelacion(gerente, rel.relacionId);
    marca("L1 PDF de relación: adjuntos (archivo y recibo) y total por rubro", pdfRel.adjuntos.length === 2
      && pdfRel.adjuntos.some((a) => a.soporteId === sL && a.archivoId != null) && pdfRel.adjuntos.some((a) => a.reciboId === r1.reciboId)
      && pdfRel.porRubro.reduce((s2, x) => s2 + x.valor, 0) === 50_000 && pdfRel.marcaAgua === null);
    await cm.anularRelacion(contab, rel.relacionId, "Periodo equivocado");
    const detRel = await cm.detalleRelacion(contab, rel.relacionId);
    marca("L1 anulada conserva número e ítems", detRel.relacion.estado === "ANULADA" && detRel.soportes.length === 2);
    await cm.reversarSoporte(contab, sL, "Revisión posterior a la anulación");
    marca("L1 tras anular la relación, el soporte se puede reversar", (await cm.detalleSoporte(contab, sL)).estado === "EN_REVISION");
    await debeFallar("L1 soporte que estuvo en relación no se elimina", () => cm.eliminarSoporte(colA, sL), /relación/i);
    const rel2 = await cm.crearRelacion(contab, { desde: ayer, hasta: hoy, soporteIds: [r1.soporteId] });
    marca("L1 el soporte liberado entra en otra relación con número nuevo", rel2.consecutivo !== rel.consecutivo, rel2.consecutivo);

    // V1: avisos por vencer / vencida (plazo 5)
    const cfg = await cm.obtenerConfig();
    const tPV = await nuevaTransf(11_000, sumarDias(hoy, -(cfg.plazoDias - 2))); // vence en 2 días
    const tV = await nuevaTransf(12_000, sumarDias(hoy, -cfg.plazoDias)); // vence hoy → Vencida
    const tOk = await nuevaTransf(13_000, ayer); // lejos de vencer
    const g1 = await cm.generarAvisosProgramados(hoy);
    const claves = new Set(g1.unidades.map((u) => u.clave));
    const venc = (id: number, f: string) => `T${id}:${sumarDias(f, cfg.plazoDias)}`;
    marca("V1 POR_VENCER 2 días antes", claves.has(`POR_VENCER:${venc(tPV, sumarDias(hoy, -(cfg.plazoDias - 2)))}`));
    marca("V1 VENCIDA el día que vence", claves.has(`VENCIDA:${venc(tV, sumarDias(hoy, -cfg.plazoDias))}`));
    marca("V1 lejos del plazo no avisa", ![...claves].some((c) => c.includes(`:T${tOk}:`)));
    const g1b = await cm.generarAvisosProgramados(sumarDias(hoy, 1));
    marca("V1 al día siguiente por vencer conserva la clave (1 día antes)", g1b.unidades.some((u) => u.clave === `POR_VENCER:${venc(tPV, sumarDias(hoy, -(cfg.plazoDias - 2)))}`));
    const g2 = await cm.generarAvisosProgramados(hoy);
    marca("V1 generar dos veces no duplica (0 nuevas)", g2.nuevas === 0, `nuevas ${g2.nuevas}`);
    const lunes = cm.lunesDeSemana(sumarDias(hoy, 7));
    const gL = await cm.generarAvisosProgramados(lunes);
    marca("V1 corte semanal el lunes", gL.unidades.some((u) => u.clave === `CORTE_SEMANAL:semana:${lunes}`));
    marca("V1 aviso de nueva transferencia encolado", await prisma.avisoCajaMenor.count({ where: { clave: `NUEVA_TRANSFERENCIA:T${tOk}:${hoy}` } }) === 1);

    await cm.rechazarSoporte(contab, r3.soporteId, "Recibo sin detalle suficiente", "CONTABILIDAD", await version(r3.soporteId));
    marca("V1 rechazo encola aviso al colaborador", await prisma.avisoCajaMenor.count({ where: { clave: `SOPORTE_RECHAZADO:S${r3.soporteId}:${hoy}`, estado: "PENDIENTE" } }) === 1);

    // V2: despacho idempotente (enviador falso: no sale ningún correo)
    const enviados: string[] = [];
    let fallar = true;
    const enviar = async (lote: { grupo: string; tipo: string; unidades: { clave: string }[] }) => {
      if (fallar && lote.tipo === "SOBRE_TOPE") { fallar = false; throw new Error("Brevo caído (simulado)"); }
      enviados.push(...lote.unidades.map((u) => u.clave));
    };
    const p1 = await cm.procesarAvisosCajaMenor(enviar, { hoy, limite: 5000 });
    const clavePV = `POR_VENCER:${venc(tPV, sumarDias(hoy, -(cfg.plazoDias - 2)))}`;
    marca("V2 primera corrida envía por vencer", enviados.includes(clavePV) && await cm.yaEnviado(clavePV), `lotes ${p1.lotes}, enviados ${p1.enviados}, omitidos ${p1.omitidos}, errores ${p1.errores}`);
    marca("V2 un error de envío queda ERROR (no bloquea los demás)", p1.errores >= 1 && p1.enviados >= 1);
    const n1 = enviados.length;
    const p2 = await cm.procesarAvisosCajaMenor(enviar, { hoy, limite: 5000 });
    const reenviados = enviados.slice(n1);
    marca("V2 segunda corrida no reenvía lo enviado (solo reintenta el error)", !reenviados.includes(clavePV) && reenviados.every((c) => c.startsWith("SOBRE_TOPE")) && p2.errores === 0,
      `reenviados ${reenviados.length}`);
    marca("V2 el rechazo quedó enviado", await cm.yaEnviado(`SOPORTE_RECHAZADO:S${r3.soporteId}:${hoy}`));
    // V3: reintentos (ERROR solo tras 1 hora; ENVIANDO atascado con intentos agotados pasa a ERROR definitivo)
    const enError = await prisma.avisoCajaMenor.findMany({ where: { estado: "ERROR", intentos: { lt: 3 } }, select: { id: true } });
    marca("V3 el ERROR recién ocurrido NO se reintentó dentro de la hora (el despacho no lo tomó)", enError.length >= 1 && reenviados.length === 0, `en ERROR ${enError.length}, reenviados ${reenviados.length}`);
    const idsError = enError.map((x) => x.id);
    await prisma.avisoCajaMenor.updateMany({ where: { id: { in: idsError } }, data: { procesadoEn: new Date(Date.now() - 2 * 3600_000) } });
    const hizoRes = await cm.reservarAvisos(1000);
    marca("V3 pasada 1 hora el ERROR se vuelve a reservar", idsError.every((i) => hizoRes.some((f) => f.id === i)), `reservadas ${hizoRes.length}`);
    await cm.marcarAvisoError(hizoRes.map((f) => f.id), "limpieza de la prueba");
    await prisma.avisoCajaMenor.updateMany({ where: { id: { in: hizoRes.map((f) => f.id) } }, data: { intentos: 3 } }); // no vuelven a salir
    const atascado = await prisma.avisoCajaMenor.create({ data: {
      clave: `PRUEBA_ATASCADO:${Date.now()}`, tipo: "VENCIDA", referencia: "T0", fecha: new Date(), grupo: `prueba-atascado-${Date.now()}`, datos: {},
      estado: "ENVIANDO", intentos: 3, reservadoEn: new Date(Date.now() - 3600_000),
    } });
    const reservadas = await cm.reservarAvisos(1000);
    const despues = await prisma.avisoCajaMenor.findUniqueOrThrow({ where: { id: atascado.id } });
    marca("V3 ENVIANDO atascado con 3 intentos pasa a ERROR definitivo y no se reserva", despues.estado === "ERROR" && despues.intentos === 3 && !reservadas.some((f) => f.id === atascado.id),
      `${despues.estado} ${despues.intentos}`);
    await prisma.avisoCajaMenor.update({ where: { id: atascado.id }, data: { estado: "OMITIDO" } });
    await prisma.avisoCajaMenor.updateMany({ where: { id: { in: reservadas.map((f) => f.id) } }, data: { estado: "OMITIDO" } });
  }

  // ---------------- 6) Fondos fijos, reposiciones y arqueos ----------------
  async function fondos() {
    console.log("\n== Fondos fijos y reposiciones ==");
    const rubro = (await cm.listarRubros(true))[0];
    if (!rubro) throw new Error("Faltan rubros: corra npm run db:caja-menor.");
    const { validarBytes } = await import("../src/lib/negocio/caja-menor/archivos");
    const { pngPrueba } = await import("../src/lib/negocio/caja-menor/png-prueba");
    const pdf = validarBytes(PDF_MINIMO, "soporte.pdf");
    const firma = `data:image/png;base64,${pngPrueba().toString("base64")}`;
    const andrea = await usuarioPor("andrea.prueba@biosteel.local");
    const yer = await usuarioPor("yeraldin.prueba@biosteel.local");
    const colA = await usuarioPor("colab.a.prueba@biosteel.local");
    const ayer = sumarDias(hoy, -1);

    // F0: titulares y fondos de la tabla del requerimiento (idempotente)
    const TABLA_FONDOS = [
      { nombre: "Barranquilla (principal)", ciudad: "Barranquilla", titular: "Andrea Rodríguez Arrieta", monto: 3_000_000, esPrincipal: true, usuarioId: andrea.id },
      { nombre: "Santa Marta", ciudad: "Santa Marta", titular: "Yeraldin Martínez Pérez", monto: 300_000, esPrincipal: false, usuarioId: yer.id },
      { nombre: "Cartagena", ciudad: "Cartagena", titular: "Mercedes Moreno Atencia", monto: 300_000, esPrincipal: false, usuarioId: null },
      { nombre: "Cali", ciudad: "Cali", titular: "Nicole Ortega Fernández", monto: 1_000_000, esPrincipal: false, usuarioId: null },
      { nombre: "Barranquilla Quirófano", ciudad: "Barranquilla", titular: "Jesny Lombo Santamaría", monto: 400_000, esPrincipal: false, usuarioId: null },
    ];
    const ids: Record<string, { fondoId: number; titularId: number }> = {};
    for (const f of TABLA_FONDOS) {
      let t = await prisma.titularCajaMenor.findUnique({ where: { nombre: f.titular } });
      if (!t) {
        const r = await cm.crearTitular(contab, { nombre: f.titular, usuarioId: f.usuarioId, esTarjetaMadre: f.esPrincipal, activo: true });
        t = await prisma.titularCajaMenor.findUniqueOrThrow({ where: { id: r.titularId } });
      }
      let fondo = await prisma.fondoCajaMenor.findUnique({ where: { nombre: f.nombre } });
      if (!fondo) {
        const r = await cm.crearFondo(contab, { nombre: f.nombre, ciudad: f.ciudad, titularId: t.id, monto: f.monto, esPrincipal: f.esPrincipal });
        fondo = await prisma.fondoCajaMenor.findUniqueOrThrow({ where: { id: r.fondoId } });
      }
      ids[f.nombre] = { fondoId: fondo.id, titularId: t.id };
    }
    const lista = await cm.listarFondos(contab);
    marca("F0 los 5 fondos de la tabla con monto, responsable y umbral 70 %", TABLA_FONDOS.every((f) => lista.some((x) =>
      x.nombre === f.nombre && x.monto === f.monto && x.titular.nombre === f.titular && x.esPrincipal === f.esPrincipal && x.umbralPct === 70)));
    await debeFallar("F0 no se crea un segundo fondo principal", () => cm.crearFondo(contab, {
      nombre: `Otro principal ${Date.now()}`, ciudad: "Barranquilla", titularId: ids["Barranquilla (principal)"]!.titularId, monto: 1_000, esPrincipal: true }), /fondo principal/i);
    await debeFallar("F0 colaborador no crea fondos", () => cm.crearFondo(yer, { nombre: "X", ciudad: "X", titularId: 1, monto: 1 }), /permiso/i);
    const PRINCIPAL = ids["Barranquilla (principal)"]!.fondoId;
    const YER = ids["Santa Marta"]!.titularId;

    // Fondo de ciudad nuevo por corrida (mismas condiciones que Santa Marta) para no depender del estado anterior.
    const F = (await cm.crearFondo(contab, { nombre: `Santa Marta prueba ${Date.now()}`, ciudad: "Santa Marta", titularId: YER, monto: 300_000, umbralPct: 70 })).fondoId;
    const saldo = async () => (await cm.detalleFondo(yer, F)).fondo.saldo;
    const avisosF = (tipo: "FONDO_UMBRAL") => prisma.avisoCajaMenor.count({ where: { tipo, referencia: { startsWith: `F${F}-` } } });
    const gasto = (valor: number, extra: Record<string, unknown> = {}) => ({
      tipo: "CUENTA_COBRO" as const, rubroId: rubro.id, fechaGasto: ayer, valor, tercero: "Proveedor Santa Marta SAS", terceroDoc: "800111222",
      detalle: "Gasto del fondo (prueba)", fondoId: F, ...extra,
    });
    const version = async (id: number) => cm.versionSoporte((await cm.detalleSoporte(contab, id)).updatedAt);
    const nTransfYer = () => prisma.transferenciaCajaMenor.count({ where: { titularId: YER } });
    const transfYer0 = await nTransfYer();

    // F1: gastos, umbral y agotamiento
    const s1 = (await cm.crearSoporte(yer, gasto(150_000), pdf)).soporteId;
    const sa = await saldo();
    marca("F1 gasto de 150.000: disponible 150.000, semáforo OK, sin aviso", sa.disponible === 150_000 && sa.semaforo === "OK" && (await avisosF("FONDO_UMBRAL")) === 0,
      `disp ${sa.disponible} ${sa.semaforo}`);
    const s2 = (await cm.crearSoporte(yer, gasto(100_000), pdf)).soporteId;
    const sb = await saldo();
    const avU = await prisma.avisoCajaMenor.findFirst({ where: { tipo: "FONDO_UMBRAL", referencia: `F${F}-C0` } });
    marca("F1 al 83 % (≥ 70 %) semáforo AVISO y encola FONDO_UMBRAL a la responsable", sb.semaforo === "AVISO" && sb.pctUsado === 83 && avU?.estado === "PENDIENTE" && avU.titularId === YER,
      `${sb.pctUsado} % ${sb.semaforo}`);
    await debeFallar("F1 gasto que deja el disponible negativo se rechaza", () => cm.crearSoporte(yer, gasto(60_000), pdf), /supera el disponible/i);
    await debeFallar("F1 otra persona no imputa al fondo ajeno", () => cm.crearSoporte(colA, gasto(1_000), pdf), /no está a su cargo/i);
    await debeFallar("F1 fondo y transferencias a la vez no", () => cm.crearSoporte(yer, gasto(1_000, { aplicaciones: [{ transferenciaId: 1, valor: 1_000 }] }), pdf), /no a ambos/i);
    const rec = await cm.crearRecibo(yer, { ciudad: "Santa Marta", fecha: ayer, pagadoA: "Mototaxi", tipoId: "CC", numeroId: "1.111.222",
      concepto: "Traslado de muestras (prueba fondo)", rubroId: rubro.id, valor: 50_000, fondoId: F }, firma);
    const sc = await saldo();
    marca("F1 recibo digital imputado al fondo lo agota (disponible 0, AGOTADO) sin segundo aviso del ciclo",
      sc.disponible === 0 && sc.semaforo === "AGOTADO" && (await avisosF("FONDO_UMBRAL")) === 1 && (await cm.datosPdfRecibo(yer, rec.reciboId)).fondo != null);
    await debeFallar("F1 otro colaborador no ve el fondo", () => cm.detalleFondo(colA, F), /no existe/i);
    marca("F1 la responsable ve su fondo en misFondos", (await cm.misFondos(yer)).some((f) => f.id === F));
    marca("F1 el colaborador sin fondo no ve fondos", (await cm.listarFondos(colA)).length === 0);
    marca("F1 arqueo del fondo con tarjeta en 0 cuadra (300.000 = 0 + gastos no repuestos)", (await cm.arqueoFondo(contab, F, { saldoTarjeta: 0 })).cuadra);

    // F2: solicitar → rechazar libera
    await cm.aprobarSoporte(contab, s1, "CONTABILIDAD", await version(s1));
    await cm.aprobarSoporte(contab, s2, "CONTABILIDAD", await version(s2));
    const rp1 = await cm.solicitarReposicion(yer, { fondoId: F, observacion: "Primera reposición" });
    marca("F2 la reposición toma solo los aprobados (250.000, 2 gastos) y RP-AAAA-NNN", rp1.total === 250_000 && rp1.nSoportes === 2 && /^RP-\d{4}-\d{3,}$/.test(rp1.consecutivo),
      `${rp1.consecutivo} ${rp1.total}`);
    marca("F2 aviso REPOSICION_SOLICITADA encolado", await prisma.avisoCajaMenor.count({ where: { clave: `REPOSICION_SOLICITADA:RP${rp1.reposicionId}:${hoy}` } }) === 1);
    await debeFallar("F2 la responsable no aprueba reposiciones", () => cm.aprobarReposicion(yer, rp1.reposicionId), /permiso/i);
    await debeFallar("F2 un gasto en reposición no se reversa", () => cm.reversarSoporte(contab, s1, "Revisión de prueba"), /reposici/i);
    await debeFallar("F2 sin gastos aprobados libres no hay otra solicitud", () => cm.solicitarReposicion(yer, { fondoId: F }), /No hay gastos/i);
    await cm.rechazarReposicion(contab, rp1.reposicionId, "Falta el soporte del peaje");
    const d1 = await cm.detalleReposicion(yer, rp1.reposicionId);
    const libres = await prisma.soporteCajaMenor.count({ where: { id: { in: [s1, s2] }, reposicionId: null } });
    marca("F2 rechazo libera los gastos, conserva la foto y no cambia el disponible",
      d1.reposicion.estado === "RECHAZADA" && d1.items.length === 2 && libres === 2 && (await saldo()).disponible === 0);
    marca("F2 aviso REPOSICION_RECHAZADA encolado", await prisma.avisoCajaMenor.count({ where: { clave: `REPOSICION_RECHAZADA:RP${rp1.reposicionId}:${hoy}` } }) === 1);

    // F3: ciclo completo solicitar → aprobar → pagar
    await cm.aprobarSoporte(contab, rec.soporteId, "CONTABILIDAD", await version(rec.soporteId));
    const rp2 = await cm.solicitarReposicion(contab, { fondoId: F }); // Contabilidad la pide por ella
    marca("F3 segunda solicitud: 300.000, 3 gastos, número siguiente", rp2.total === 300_000 && rp2.nSoportes === 3
      && Number(rp2.consecutivo.slice(8)) === Number(rp1.consecutivo.slice(8)) + 1, rp2.consecutivo);
    await debeFallar("F3 quien solicitó no aprueba", () => cm.aprobarReposicion(contab, rp2.reposicionId), /otra persona/i);
    await cm.aprobarReposicion(andrea, rp2.reposicionId);
    marca("F3 aprobada por otra persona de Contabilidad + aviso", (await cm.detalleReposicion(contab, rp2.reposicionId)).reposicion.estado === "APROBADA"
      && await prisma.avisoCajaMenor.count({ where: { clave: `REPOSICION_APROBADA:RP${rp2.reposicionId}:${hoy}` } }) === 1);
    await debeFallar("F3 la responsable no anula una aprobada", () => cm.anularReposicion(yer, rp2.reposicionId, "Ya no la necesito"), /solo Contabilidad/i);
    await debeFallar("F3 el pago debe ser igual al total", () => cm.pagarReposicion(andrea, rp2.reposicionId, { fechaPago: hoy, valor: 299_999 }), /igual al total/i);
    await debeFallar("F3 la responsable no registra el pago", () => cm.pagarReposicion(yer, rp2.reposicionId, { fechaPago: hoy, valor: 300_000 }), /permiso/i);
    const arqPAntes = await cm.arqueoFondoPrincipal(contab, { saldoTarjeta: 0 });
    await debeFallar("F3 quien solicitó la reposición no registra su pago", () => cm.pagarReposicion(contab, rp2.reposicionId, { fechaPago: hoy, valor: 300_000 }), /otra persona/i);
    await debeFallar("F3 la reposición de ciudad no se paga desde la tarjeta madre", () => cm.pagarReposicion(andrea, rp2.reposicionId, { fechaPago: hoy, valor: 300_000, origenPago: "TARJETA_MADRE" }), /tarjeta madre/i);
    const pago = await cm.pagarReposicion(andrea, rp2.reposicionId, { fechaPago: hoy, valor: 300_000, refPago: "BINK-REP-001" }, pdf);
    const arqPDesp = await cm.arqueoFondoPrincipal(contab, { saldoTarjeta: 0 });
    const sd = await saldo();
    const rp2v = (await cm.detalleReposicion(yer, rp2.reposicionId)).reposicion;
    marca("F3 pagada: el disponible vuelve a 300.000 (OK) y el gasto queda repuesto",
      pago.disponibleFondo === 300_000 && sd.disponible === 300_000 && sd.semaforo === "OK" && sd.repuesto === 300_000 && rp2v.estado === "PAGADA"
      && rp2v.origenPago === "CUENTA_BANCARIA" && rp2v.tieneComprobante, `disp ${sd.disponible}`);
    marca("F3 aviso REPOSICION_PAGADA encolado", await prisma.avisoCajaMenor.count({ where: { clave: `REPOSICION_PAGADA:RP${rp2.reposicionId}:${hoy}` } }) === 1);
    marca("F3 el pago de la reposición NO es una transferencia (anticipos de la responsable sin cambio)",
      (await nTransfYer()) === transfYer0 && ((await cm.miCajaMenor(yer))?.transferencias.length ?? 0) === transfYer0);
    marca("F3 la reposición de ciudad (cuenta bancaria) no mueve el arqueo del principal", JSON.stringify(arqPAntes) === JSON.stringify(arqPDesp));
    marca("F3 arqueo de ciudad tras el pago: 300.000 en tarjeta cuadra", (await cm.arqueoFondo(yer, F, { saldoTarjeta: 300_000 })).cuadra);
    const comp = await cm.obtenerArchivo(yer, "reposicion", rp2.reposicionId);
    marca("F3 la responsable descarga el comprobante del pago", comp.mime === "application/pdf");
    await debeFallar("F3 otro colaborador no descarga el comprobante", () => cm.obtenerArchivo(colA, "reposicion", rp2.reposicionId), /no existe/i);
    await debeFallar("F3 una pagada no se anula", () => cm.anularReposicion(contab, rp2.reposicionId, "Intento de anular"), /pagada/i);
    await debeFallar("F3 un gasto que estuvo en reposición no se elimina", () => cm.eliminarSoporte(yer, s1), /aprobado|reposici/i);
    // Acceso histórico: la reposición guarda la responsable al solicitarla; si el fondo cambia de responsable
    // (simulado directo en la base), la anterior conserva su reposición y comprobante pero ya no ve el fondo.
    marca("F3 la reposición guarda la responsable del fondo al solicitarla", (await prisma.reposicionCajaMenor.findUniqueOrThrow({ where: { id: rp2.reposicionId } })).titularId === YER);
    const otraTitular = ids["Cartagena"]!.titularId;
    await prisma.fondoCajaMenor.update({ where: { id: F }, data: { titularId: otraTitular } });
    try {
      marca("F3 tras cambiar la responsable, la anterior sigue viendo SU reposición y comprobante",
        (await cm.detalleReposicion(yer, rp2.reposicionId)).reposicion.id === rp2.reposicionId
        && (await cm.listarReposiciones(yer)).some((r) => r.id === rp2.reposicionId)
        && (await cm.obtenerArchivo(yer, "reposicion", rp2.reposicionId)).mime === "application/pdf");
      await debeFallar("F3 tras cambiar la responsable, la anterior ya no ve el fondo", () => cm.detalleFondo(yer, F), /no existe/i);
    } finally {
      await prisma.fondoCajaMenor.update({ where: { id: F }, data: { titularId: YER } });
    }
    // Nuevo ciclo: el umbral vuelve a avisar una vez.
    await cm.crearSoporte(yer, gasto(110_000), pdf);
    await cm.crearSoporte(yer, gasto(110_000), pdf);
    marca("F3 nuevo ciclo: otro FONDO_UMBRAL con clave del ciclo 1", (await avisosF("FONDO_UMBRAL")) === 2
      && await prisma.avisoCajaMenor.count({ where: { tipo: "FONDO_UMBRAL", referencia: `F${F}-C1` } }) === 1);
    const rp3 = await cm.solicitarReposicion(yer, { fondoId: F }).catch(() => null);
    marca("F3 sin aprobados no se solicita (los nuevos están en revisión)", rp3 === null);

    // F4: arqueo del fondo principal — cuadre con movimientos armados a mano.
    // Saldo de tarjeta inicial supuesto: 5.000.000; la diferencia inicial (datos de corridas anteriores) debe mantenerse
    // exactamente igual después de cada movimiento si cada uno se refleja bien.
    const A = await prisma.titularCajaMenor.findUniqueOrThrow({ where: { usuarioId: colA.id } });
    let tarjeta = 5_000_000;
    const arqP = () => cm.arqueoFondoPrincipal(contab, { saldoTarjeta: tarjeta });
    const a0 = await arqP();
    const pasos: string[] = [];
    const igual = async (paso: string) => { const a = await arqP(); if (a.diferencia !== a0.diferencia) pasos.push(`${paso}: ${a.diferencia} ≠ ${a0.diferencia}`); return a; };
    const tA = (await cm.registrarTransferencia(contab, { titularId: A.id, fecha: ayer, valor: 100_000, concepto: "Anticipo (prueba arqueo principal)" })).transferenciaId;
    tarjeta -= 100_000;
    const a1 = await igual("anticipo 100.000");
    const sA = (await cm.crearSoporte(colA, { tipo: "CUENTA_COBRO", rubroId: rubro.id, fechaGasto: ayer, valor: 60_000, tercero: "Taxi SAS", terceroDoc: "900777888",
      detalle: "Taxi (prueba arqueo)", aplicaciones: [{ transferenciaId: tA, valor: 60_000 }] }, pdf)).soporteId;
    await igual("legalización en revisión");
    await cm.aprobarSoporte(contab, sA, "CONTABILIDAD", await version(sA));
    const a2 = await igual("legalización aprobada 60.000");
    await cm.registrarReintegro(colA, { transferenciaId: tA, fecha: hoy, valor: 40_000 });
    tarjeta += 40_000;
    const a3 = await igual("reintegro 40.000");
    const sD = (await cm.crearSoporte(andrea, { tipo: "CUENTA_COBRO", rubroId: rubro.id, fechaGasto: ayer, valor: 25_000, tercero: "Papelería SAS",
      terceroDoc: "900555444", detalle: "Gasto directo tarjeta madre (prueba)", fondoId: PRINCIPAL }, pdf)).soporteId;
    tarjeta -= 25_000;
    await igual("gasto directo 25.000 en revisión");
    await cm.aprobarSoporte(contab, sD, "CONTABILIDAD", await version(sD));
    const a4 = await igual("gasto directo aprobado");
    marca("F4 componentes del arqueo se mueven lo esperado",
      a1.anticiposPendientes - a0.anticiposPendientes === 100_000 && a2.anticiposPendientes - a1.anticiposPendientes === -60_000
      && a2.anticiposLegalizadosNoRepuestos - a1.anticiposLegalizadosNoRepuestos === 60_000 && a3.anticiposPendientes - a2.anticiposPendientes === -40_000
      && a4.gastosDirectosNoRepuestos - a3.gastosDirectosNoRepuestos === 25_000,
      `pend ${a0.anticiposPendientes}→${a1.anticiposPendientes}→${a2.anticiposPendientes}→${a3.anticiposPendientes}, leg ${a1.anticiposLegalizadosNoRepuestos}→${a2.anticiposLegalizadosNoRepuestos}, dir ${a3.gastosDirectosNoRepuestos}→${a4.gastosDirectosNoRepuestos}`);
    // Cambiar la responsable de CUALQUIER fondo (incluido el principal) se bloquea con gastos en revisión o sin reponer.
    const suplente = await prisma.titularCajaMenor.findUnique({ where: { nombre: "Suplente tarjeta madre (prueba)" } })
      ?? await prisma.titularCajaMenor.findUniqueOrThrow({ where: { id: (await cm.crearTitular(contab, { nombre: "Suplente tarjeta madre (prueba)", usuarioId: null, esTarjetaMadre: true, activo: true })).titularId } });
    const fp = await prisma.fondoCajaMenor.findUniqueOrThrow({ where: { id: PRINCIPAL } });
    await debeFallar("F4 el principal no cambia de responsable con gastos sin reponer", () => cm.editarFondo(contab, PRINCIPAL, {
      nombre: fp.nombre, ciudad: fp.ciudad, titularId: suplente.id, monto: fp.monto, umbralPct: fp.umbralPct, esPrincipal: true, activo: true }), /en revisión o sin reponer/i);
    await debeFallar("F4 el fondo de ciudad no cambia de responsable con gastos en revisión", () => cm.editarFondo(contab, F, {
      nombre: `Santa Marta prueba`, ciudad: "Santa Marta", titularId: suplente.id, monto: 300_000, umbralPct: 70, esPrincipal: false, activo: true }), /sin reponer|en revisión/i);
    const rpP = await cm.solicitarReposicion(andrea, { fondoId: PRINCIPAL, observacion: "Abono de Beneficio (prueba)" });
    await debeFallar("F4 la responsable del principal no aprueba su reposición", () => cm.aprobarReposicion(andrea, rpP.reposicionId), /otra persona/i);
    await cm.aprobarReposicion(contab, rpP.reposicionId);
    await debeFallar("F4 el principal no se repone desde la tarjeta madre", () => cm.pagarReposicion(contab, rpP.reposicionId, { fechaPago: hoy, valor: rpP.total, origenPago: "TARJETA_MADRE" }), /tarjeta madre/i);
    await debeFallar("F4 la responsable del principal no registra el pago de su reposición", () => cm.pagarReposicion(andrea, rpP.reposicionId, { fechaPago: hoy, valor: rpP.total }), /otra persona/i);
    await cm.pagarReposicion(contab, rpP.reposicionId, { fechaPago: hoy, valor: rpP.total, refPago: "Abono de Beneficio" });
    tarjeta += rpP.total;
    const a5 = await igual(`reposición del principal ${rpP.total}`);
    marca("F4 la reposición del principal incluye legalizaciones de anticipos y gastos directos (todo repuesto)",
      rpP.total >= 85_000 && a5.anticiposLegalizadosNoRepuestos === 0 && a5.gastosDirectosNoRepuestos === 0, `total ${rpP.total}`);
    marca("F4 arqueo del principal: la diferencia no cambia con ningún movimiento (cuadre)", pasos.length === 0, pasos.join("; ") || `diferencia ${a0.diferencia}`);
    // El cuadre absoluto (diferencia 0) con un ejemplo armado a mano está en fondos.test.ts: esta base local
    // trae anticipos de prueba por más de $3.000.000, así que aquí se prueba que la diferencia no se mueve.
  }

  if (etapa === "todo" || etapa === "datos") { await cargarTabla(); await verificarTablero(); }
  if (etapa === "todo" || etapa === "criterios") await criterios();
  if (etapa === "todo" || etapa === "fase2") await fase2();
  if (etapa === "todo" || etapa === "fondos") await fondos();

  console.log(`\nResumen: ${resultados.length - fallas} PASAN, ${fallas} FALLAN`);
  await prisma.$disconnect();
  if (fallas > 0) process.exitCode = 1;
}

main().catch((e) => { console.error("❌ Error:", e); process.exit(1); });
