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
      tipo: "RECIBO_CAJA_MENOR" as const, rubroId: rubro.id, fechaGasto: ayer, valor, tercero: "Tercero Prueba SAS", terceroDoc: "900123456-7",
      detalle: "Gasto de prueba", aplicaciones: [{ transferenciaId: tid, valor }], ...extra,
    });
    const transf = async (usr: U, id: number) => (await cm.miCajaMenor(usr))!.transferencias.find((t) => t.id === id)!;
    const version = async (usr: U, id: number) => cm.versionSoporte((await cm.detalleSoporte(usr, id)).updatedAt);

    // C1: el colaborador solo ve lo suyo
    {
      const tA = await nuevaTransf(contab, A.t.id, 80_000, ayer, pdf);
      const sA = (await cm.crearSoporte(colA, base(tA, 10_000), null)).soporteId;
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
      const s = (await cm.crearSoporte(colA, base(t50, 45_401), null)).soporteId;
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
      const sBajo = (await cm.crearSoporte(colA, base(t200, 20_000), null)).soporteId;
      await debeFallar("C2 Gerencia no registra transferencias", () => cm.registrarTransferencia(gerente, { titularId: A.t.id, fecha: ayer, valor: 10_000, concepto: "Intento gerencia" }), /permiso/i);
      await debeFallar("C2 Gerencia no aprueba soporte bajo el tope (como GERENCIA)", async () => cm.aprobarSoporte(gerente, sBajo, "GERENCIA", await version(contab, sBajo)), /sobre el tope/i);
      await debeFallar("C2 Gerencia no aprueba bajo el tope (como CONTABILIDAD)", async () => cm.aprobarSoporte(gerente, sBajo, "CONTABILIDAD", await version(contab, sBajo)), /permiso/i);
      await debeFallar("C2 Gerencia no rechaza soporte bajo el tope", async () => cm.rechazarSoporte(gerente, sBajo, "motivo de prueba", "GERENCIA", await version(contab, sBajo)), /sobre el tope/i);

      await debeFallar("C4 soporte de 180.000 sin justificación falla", () => cm.crearSoporte(colA, base(t200, 180_000), null), /justificaci/i);
      const r = await cm.crearSoporte(colA, base(t200, 180_000, { justificacion: "Compra urgente de insumos para el evento" }), null);
      const det = await cm.detalleSoporte(colA, r.soporteId);
      marca("C4 con justificación queda En revisión y sobre el tope", det.estado === "EN_REVISION" && det.sobreTope && r.sobreTope);
      const c1 = await cm.aprobarSoporte(contab, r.soporteId, "CONTABILIDAD", await version(contab, r.soporteId));
      marca("C4 tras Contabilidad sigue En revisión (falta Gerencia)", c1.estado === "EN_REVISION");
      await debeFallar("C4 Contabilidad no puede aprobar dos veces", async () => cm.aprobarSoporte(contab, r.soporteId, "CONTABILIDAD", await version(contab, r.soporteId)), /ya aprob|Solo se aprueban/i);
      const g1 = await cm.aprobarSoporte(gerente, r.soporteId, "GERENCIA", await version(contab, r.soporteId));
      marca("C4 tras Gerencia (persona distinta) queda Aprobado", g1.estado === "APROBADO", `estado ${g1.estado}`);
      // Misma persona con las dos aprobaciones (admin tiene ambos permisos): segundo soporte sobre el tope
      const admin = await usuarioPor(process.env.SEED_ADMIN_EMAIL ?? "admin@biosteel.co");
      const t2 = await nuevaTransf(contab, A.t.id, 200_000);
      const r2 = await cm.crearSoporte(colA, base(t2, 160_000, { justificacion: "Mantenimiento correctivo urgente" }), null);
      await cm.aprobarSoporte(admin, r2.soporteId, "CONTABILIDAD", await version(admin, r2.soporteId));
      await debeFallar("C4 la misma persona no da las dos aprobaciones", async () => cm.aprobarSoporte(admin, r2.soporteId, "GERENCIA", await version(admin, r2.soporteId)), /misma persona/i);
      const g2 = await cm.aprobarSoporte(gerente, r2.soporteId, "GERENCIA", await version(admin, r2.soporteId));
      marca("C4 orden inverso/otra persona: Aprobado", g2.estado === "APROBADO");
    }

    // C6: rechazo devuelve el saldo
    {
      const t100 = await nuevaTransf(contab, A.t.id, 100_000);
      const s = (await cm.crearSoporte(colA, base(t100, 30_000), null)).soporteId;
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
      const s = (await cm.crearSoporte(colA, base(t, 15_000), null)).soporteId;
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

  if (etapa === "todo" || etapa === "datos") { await cargarTabla(); await verificarTablero(); }
  if (etapa === "todo" || etapa === "criterios") await criterios();

  console.log(`\nResumen: ${resultados.length - fallas} PASAN, ${fallas} FALLAN`);
  await prisma.$disconnect();
  if (fallas > 0) process.exitCode = 1;
}

main().catch((e) => { console.error("❌ Error:", e); process.exit(1); });
