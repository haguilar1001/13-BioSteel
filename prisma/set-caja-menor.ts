// ==========================================================
// Caja menor Bink — siembra idempotente (se puede correr varias veces).
//   1. Permisos cajamenor.* (catálogo de src/lib/rbac/permissions.ts).
//   2. Roles "Contabilidad – Caja menor" y "Colaborador – Caja menor" si no existen.
//   3. Alcance de los permisos cajamenor.* en los roles base, según MATRIZ_ROLES
//      (solo esas claves: no toca el resto de permisos de cada rol).
//   4. Rubros del requerimiento (crea los que falten; no renombra ni reactiva).
//   5. Fila de configuración (plazo 5 días, tope $150.000) si no existe.
// No crea titulares, usuarios ni movimientos.
//
// Uso:   npm run db:caja-menor
//        DRY=1 npm run db:caja-menor     (solo reporta, no escribe)
// Requiere la migración 20261211120000_caja_menor_bink aplicada.
// ==========================================================
import "./_env";
import { PrismaClient, type AlcancePermiso } from "@prisma/client";
import { PERMISOS, ROLES_BASE, MATRIZ_ROLES } from "../src/lib/rbac/permissions";

const prisma = new PrismaClient();
const DRY = process.env.DRY === "1";

const RUBROS = [
  "Transporte",
  "Mensajería y muestras",
  "Cafetería",
  "Parqueadero y peajes",
  "Papelería",
  "Mantenimiento",
  "Otros",
];

const ROLES_CAJA = ["Contabilidad – Caja menor", "Colaborador – Caja menor"];

async function main() {
  console.log(`💵 Caja menor Bink — siembra${DRY ? "  (DRY-RUN)" : ""}`);

  // 1) Permisos
  const permisosCaja = PERMISOS.filter((p) => p.clave.startsWith("cajamenor."));
  for (const p of permisosCaja) {
    const existe = await prisma.permiso.findUnique({ where: { clave: p.clave } });
    if (!existe) console.log(`   + permiso ${p.clave}`);
    if (!DRY) {
      await prisma.permiso.upsert({ where: { clave: p.clave }, update: { modulo: p.modulo, descripcion: p.descripcion }, create: p });
    }
  }

  // 2) Roles nuevos
  for (const rolDef of ROLES_BASE.filter((r) => ROLES_CAJA.includes(r.nombre))) {
    const existe = await prisma.rol.findUnique({ where: { nombre: rolDef.nombre } });
    if (!existe) {
      console.log(`   + rol "${rolDef.nombre}"`);
      if (!DRY) await prisma.rol.create({ data: { nombre: rolDef.nombre, sistema: rolDef.sistema } });
    }
  }

  // 3) Matriz (solo claves cajamenor.*)
  for (const rolDef of ROLES_BASE) {
    const rol = await prisma.rol.findUnique({ where: { nombre: rolDef.nombre } });
    if (!rol) { console.log(`   · rol "${rolDef.nombre}" no existe en la BD, se omite`); continue; }
    let cambios = 0;
    for (const [clave, alcance] of Object.entries(MATRIZ_ROLES[rolDef.nombre])) {
      if (!clave.startsWith("cajamenor.")) continue;
      const permiso = await prisma.permiso.findUnique({ where: { clave } });
      if (!permiso) continue;
      const actual = await prisma.rolPermiso.findUnique({ where: { rolId_permisoId: { rolId: rol.id, permisoId: permiso.id } } });
      if (actual?.alcance === alcance) continue;
      cambios++;
      if (!DRY) {
        await prisma.rolPermiso.upsert({
          where: { rolId_permisoId: { rolId: rol.id, permisoId: permiso.id } },
          update: { alcance: alcance as AlcancePermiso },
          create: { rolId: rol.id, permisoId: permiso.id, alcance: alcance as AlcancePermiso },
        });
      }
    }
    console.log(`   ✓ ${rolDef.nombre}: ${cambios} permiso(s) de caja menor ajustado(s)`);
  }

  // 4) Rubros
  for (let i = 0; i < RUBROS.length; i++) {
    const nombre = RUBROS[i]!;
    const existe = await prisma.rubroCajaMenor.findUnique({ where: { nombre } });
    if (existe) continue;
    console.log(`   + rubro ${nombre}`);
    if (!DRY) await prisma.rubroCajaMenor.create({ data: { nombre, orden: (i + 1) * 10, cuentaSiesa: "" } });
  }

  // 5) Configuración
  const cfg = await prisma.configCajaMenor.findUnique({ where: { id: 1 } });
  if (!cfg) {
    console.log("   + configuración (plazo 5 días, tope $150.000)");
    if (!DRY) await prisma.configCajaMenor.create({ data: { id: 1, plazoDias: 5, topeSoporte: 150_000 } });
  }

  console.log("✅ Listo. Pendiente manual: cuentas Siesa de los rubros, titulares y vincular usuarios.");
}

main()
  .catch((e) => { console.error("❌", e); process.exit(1); })
  .finally(() => prisma.$disconnect());
