-- ==========================================================
-- Caja menor Bink (fase 2): recibo de caja menor digital, relación de
-- legalización, registro de avisos por correo y fondos fijos con reposiciones.
--
-- Solo cambios ADITIVOS sobre una base con datos:
--   * Tipos y tablas nuevas (vacías).
--   * "SoporteCajaMenor"."relacionId"/"fondoId"/"reposicionId" y
--     "ArchivoCajaMenor"."reciboFirmaId"/"reposicionId": columnas NULL sin
--     DEFAULT → ADD COLUMN es solo catálogo (instantáneo).
--   * Las FK de esas columnas se crean NOT VALID y luego se validan. OJO: como
--     Prisma corre todo el archivo en UNA transacción, los locks de ADD
--     CONSTRAINT (ACCESS EXCLUSIVE / SHARE ROW EXCLUSIVE) se conservan hasta el
--     COMMIT, así que NOT VALID + VALIDATE aquí NO evita el bloqueo: solo acorta
--     el escaneo. El bloqueo es breve (tablas pequeñas de la fase 1) pero real.
--   * El CHECK "ArchivoCajaMenor_un_solo_duenio" se reemplaza para admitir la
--     firma y el comprobante de reposición como dueños; mismo patrón NOT VALID +
--     VALIDATE y mismo bloqueo breve. Toda fila existente ya cumple (las
--     columnas nuevas son NULL).
--   * SET LOCAL lock_timeout = '5s' al inicio: si algún lock no se obtiene en 5 s
--     (p. ej. una transacción larga sobre esas tablas), la migración ABORTA y se
--     revierte entera, en vez de dejar la app colgada esperando el lock.
--   * CORRER FUERA DE HORARIO PICO.
--   * Trigger de exclusión soporte de fondo ↔ aplicaciones a transferencias
--     (CREATE TRIGGER toma un lock breve; las filas existentes no tienen fondo).
--   * Índices sobre "SoporteCajaMenor" y "ArchivoCajaMenor": CREATE INDEX sin
--     CONCURRENTLY (Prisma corre el archivo en una transacción). Bloquea
--     escrituras en esas tablas mientras se construye; son tablas de la fase 1
--     con pocas filas (segundos como mucho).
-- Generado con `prisma migrate diff` (schema de HEAD → schema nuevo) y ajustado
-- a mano (FK NOT VALID, CHECKs, índice parcial, trigger). Probado con
-- `migrate deploy` desde cero en una base local nueva.
-- Reversión: ver el bloque comentado al final.
-- ==========================================================
SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "EstadoReciboCM" AS ENUM ('VIGENTE', 'ANULADO');

-- CreateEnum
CREATE TYPE "TipoIdReciboCM" AS ENUM ('CC', 'NIT');

-- CreateEnum
CREATE TYPE "EstadoRelacionCM" AS ENUM ('VIGENTE', 'ANULADA');

-- CreateEnum
CREATE TYPE "TipoAvisoCM" AS ENUM ('NUEVA_TRANSFERENCIA', 'POR_VENCER', 'VENCIDA', 'SOBRE_TOPE', 'SOPORTE_RECHAZADO', 'CORTE_SEMANAL',
  'FONDO_UMBRAL', 'REPOSICION_SOLICITADA', 'REPOSICION_APROBADA', 'REPOSICION_PAGADA', 'REPOSICION_RECHAZADA');

-- CreateEnum
CREATE TYPE "EstadoAvisoCM" AS ENUM ('PENDIENTE', 'ENVIANDO', 'ENVIADO', 'OMITIDO', 'ERROR');

-- CreateEnum
CREATE TYPE "EstadoReposicionCM" AS ENUM ('SOLICITADA', 'APROBADA', 'PAGADA', 'RECHAZADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "OrigenPagoReposicionCM" AS ENUM ('CUENTA_BANCARIA', 'TARJETA_MADRE');

-- AlterTable
ALTER TABLE "SoporteCajaMenor" ADD COLUMN     "relacionId" INTEGER,
ADD COLUMN     "fondoId" INTEGER,
ADD COLUMN     "reposicionId" INTEGER;

-- AlterTable
ALTER TABLE "ArchivoCajaMenor" ADD COLUMN     "reciboFirmaId" INTEGER,
ADD COLUMN     "reposicionId" INTEGER;

-- CreateTable
CREATE TABLE "ReciboCajaMenor" (
    "id" SERIAL NOT NULL,
    "numero" INTEGER NOT NULL,
    "estado" "EstadoReciboCM" NOT NULL DEFAULT 'VIGENTE',
    "soporteId" INTEGER NOT NULL,
    "ciudad" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "pagadoA" TEXT NOT NULL,
    "tipoId" "TipoIdReciboCM" NOT NULL,
    "numeroId" TEXT NOT NULL,
    "concepto" TEXT NOT NULL,
    "valor" INTEGER NOT NULL,
    "valorLetras" TEXT NOT NULL,
    "firmoColaborador" BOOLEAN NOT NULL DEFAULT false,
    "registradoPorId" INTEGER,
    "anuladoPorId" INTEGER,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReciboCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RelacionCajaMenor" (
    "id" SERIAL NOT NULL,
    "consecutivo" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "total" INTEGER NOT NULL,
    "nSoportes" INTEGER NOT NULL,
    "estado" "EstadoRelacionCM" NOT NULL DEFAULT 'VIGENTE',
    "observacion" TEXT,
    "creadaPorId" INTEGER,
    "anuladaPorId" INTEGER,
    "anuladaEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RelacionCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemRelacionCajaMenor" (
    "id" SERIAL NOT NULL,
    "relacionId" INTEGER NOT NULL,
    "soporteId" INTEGER NOT NULL,
    "valor" INTEGER NOT NULL,

    CONSTRAINT "ItemRelacionCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvisoCajaMenor" (
    "id" SERIAL NOT NULL,
    "clave" TEXT NOT NULL,
    "tipo" "TipoAvisoCM" NOT NULL,
    "referencia" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "grupo" TEXT NOT NULL,
    "titularId" INTEGER,
    "estado" "EstadoAvisoCM" NOT NULL DEFAULT 'PENDIENTE',
    "datos" JSONB NOT NULL,
    "destinatarios" JSONB,
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reservadoEn" TIMESTAMP(3),
    "procesadoEn" TIMESTAMP(3),

    CONSTRAINT "AvisoCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReciboCajaMenor_numero_key" ON "ReciboCajaMenor"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "ReciboCajaMenor_soporteId_key" ON "ReciboCajaMenor"("soporteId");

-- CreateIndex
CREATE INDEX "ReciboCajaMenor_estado_idx" ON "ReciboCajaMenor"("estado");

-- CreateIndex
CREATE INDEX "ReciboCajaMenor_fecha_idx" ON "ReciboCajaMenor"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "RelacionCajaMenor_consecutivo_key" ON "RelacionCajaMenor"("consecutivo");

-- CreateIndex
CREATE UNIQUE INDEX "RelacionCajaMenor_anio_numero_key" ON "RelacionCajaMenor"("anio", "numero");

-- CreateIndex
CREATE INDEX "ItemRelacionCajaMenor_soporteId_idx" ON "ItemRelacionCajaMenor"("soporteId");

-- CreateIndex
CREATE UNIQUE INDEX "ItemRelacionCajaMenor_relacionId_soporteId_key" ON "ItemRelacionCajaMenor"("relacionId", "soporteId");

-- CreateIndex
CREATE UNIQUE INDEX "AvisoCajaMenor_clave_key" ON "AvisoCajaMenor"("clave");

-- CreateIndex
CREATE INDEX "AvisoCajaMenor_estado_creadoEn_idx" ON "AvisoCajaMenor"("estado", "creadoEn");

-- CreateIndex
CREATE INDEX "AvisoCajaMenor_tipo_fecha_idx" ON "AvisoCajaMenor"("tipo", "fecha");

-- CreateIndex
CREATE INDEX "SoporteCajaMenor_relacionId_idx" ON "SoporteCajaMenor"("relacionId");

-- CreateIndex
CREATE UNIQUE INDEX "ArchivoCajaMenor_reciboFirmaId_key" ON "ArchivoCajaMenor"("reciboFirmaId");

-- AddForeignKey (tablas nuevas: sin datos, validación instantánea)
ALTER TABLE "ReciboCajaMenor" ADD CONSTRAINT "ReciboCajaMenor_soporteId_fkey" FOREIGN KEY ("soporteId") REFERENCES "SoporteCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReciboCajaMenor" ADD CONSTRAINT "ReciboCajaMenor_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReciboCajaMenor" ADD CONSTRAINT "ReciboCajaMenor_anuladoPorId_fkey" FOREIGN KEY ("anuladoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RelacionCajaMenor" ADD CONSTRAINT "RelacionCajaMenor_creadaPorId_fkey" FOREIGN KEY ("creadaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RelacionCajaMenor" ADD CONSTRAINT "RelacionCajaMenor_anuladaPorId_fkey" FOREIGN KEY ("anuladaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ItemRelacionCajaMenor" ADD CONSTRAINT "ItemRelacionCajaMenor_relacionId_fkey" FOREIGN KEY ("relacionId") REFERENCES "RelacionCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ItemRelacionCajaMenor" ADD CONSTRAINT "ItemRelacionCajaMenor_soporteId_fkey" FOREIGN KEY ("soporteId") REFERENCES "SoporteCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey (tablas con datos: NOT VALID + VALIDATE; en una sola transacción el lock se conserva hasta el COMMIT)
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_relacionId_fkey" FOREIGN KEY ("relacionId") REFERENCES "RelacionCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "SoporteCajaMenor" VALIDATE CONSTRAINT "SoporteCajaMenor_relacionId_fkey";
ALTER TABLE "ArchivoCajaMenor" ADD CONSTRAINT "ArchivoCajaMenor_reciboFirmaId_fkey" FOREIGN KEY ("reciboFirmaId") REFERENCES "ReciboCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "ArchivoCajaMenor" VALIDATE CONSTRAINT "ArchivoCajaMenor_reciboFirmaId_fkey";

-- ---------- Reglas de integridad que Prisma no expresa (a mano) ----------
-- Un archivo pertenece exactamente a UNA cosa (soporte, transferencia, reintegro,
-- firma de recibo o comprobante de pago de una reposición).
ALTER TABLE "ArchivoCajaMenor" DROP CONSTRAINT "ArchivoCajaMenor_un_solo_duenio";
ALTER TABLE "ArchivoCajaMenor" ADD CONSTRAINT "ArchivoCajaMenor_un_solo_duenio"
  CHECK (num_nonnulls("soporteId", "transferenciaId", "reintegroId", "reciboFirmaId", "reposicionId") = 1) NOT VALID;
ALTER TABLE "ArchivoCajaMenor" VALIDATE CONSTRAINT "ArchivoCajaMenor_un_solo_duenio";

ALTER TABLE "ReciboCajaMenor" ADD CONSTRAINT "ReciboCajaMenor_valores" CHECK ("valor" > 0 AND "numero" > 0);
ALTER TABLE "ReciboCajaMenor" ADD CONSTRAINT "ReciboCajaMenor_anulado_con_motivo"
  CHECK ("estado" = 'VIGENTE' OR ("motivoAnulacion" IS NOT NULL AND "anuladoEn" IS NOT NULL));

ALTER TABLE "RelacionCajaMenor" ADD CONSTRAINT "RelacionCajaMenor_valores"
  CHECK ("total" > 0 AND "nSoportes" > 0 AND "numero" > 0 AND "desde" <= "hasta");
ALTER TABLE "RelacionCajaMenor" ADD CONSTRAINT "RelacionCajaMenor_anulada_con_motivo"
  CHECK ("estado" = 'VIGENTE' OR ("motivoAnulacion" IS NOT NULL AND "anuladaEn" IS NOT NULL));
ALTER TABLE "ItemRelacionCajaMenor" ADD CONSTRAINT "ItemRelacionCajaMenor_valor_positivo" CHECK ("valor" > 0);

ALTER TABLE "AvisoCajaMenor" ADD CONSTRAINT "AvisoCajaMenor_intentos" CHECK ("intentos" >= 0);

-- ==========================================================
-- Fondos fijos de caja menor y reposiciones RP-AAAA-NNN.
-- ==========================================================
-- CreateTable
CREATE TABLE "FondoCajaMenor" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "ciudad" TEXT NOT NULL,
    "titularId" INTEGER NOT NULL,
    "monto" INTEGER NOT NULL,
    "umbralPct" INTEGER NOT NULL DEFAULT 70,
    "esPrincipal" BOOLEAN NOT NULL DEFAULT false,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FondoCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReposicionCajaMenor" (
    "id" SERIAL NOT NULL,
    "consecutivo" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "fondoId" INTEGER NOT NULL,
    "titularId" INTEGER NOT NULL,
    "estado" "EstadoReposicionCM" NOT NULL DEFAULT 'SOLICITADA',
    "total" INTEGER NOT NULL,
    "nSoportes" INTEGER NOT NULL,
    "observacion" TEXT,
    "solicitadaPorId" INTEGER,
    "solicitadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aprobadaPorId" INTEGER,
    "aprobadaEn" TIMESTAMP(3),
    "origenPago" "OrigenPagoReposicionCM" NOT NULL DEFAULT 'CUENTA_BANCARIA',
    "fechaPago" DATE,
    "valorPagado" INTEGER,
    "refPago" TEXT,
    "pagoPorId" INTEGER,
    "pagoRegistradoEn" TIMESTAMP(3),
    "rechazadaPorId" INTEGER,
    "rechazadaEn" TIMESTAMP(3),
    "motivoRechazo" TEXT,
    "anuladaPorId" INTEGER,
    "anuladaEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReposicionCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemReposicionCajaMenor" (
    "id" SERIAL NOT NULL,
    "reposicionId" INTEGER NOT NULL,
    "soporteId" INTEGER NOT NULL,
    "valor" INTEGER NOT NULL,

    CONSTRAINT "ItemReposicionCajaMenor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FondoCajaMenor_nombre_key" ON "FondoCajaMenor"("nombre");
CREATE INDEX "FondoCajaMenor_titularId_idx" ON "FondoCajaMenor"("titularId");
CREATE UNIQUE INDEX "ReposicionCajaMenor_consecutivo_key" ON "ReposicionCajaMenor"("consecutivo");
CREATE INDEX "ReposicionCajaMenor_fondoId_estado_idx" ON "ReposicionCajaMenor"("fondoId", "estado");
CREATE INDEX "ReposicionCajaMenor_titularId_idx" ON "ReposicionCajaMenor"("titularId");
CREATE UNIQUE INDEX "ReposicionCajaMenor_anio_numero_key" ON "ReposicionCajaMenor"("anio", "numero");
CREATE INDEX "ItemReposicionCajaMenor_soporteId_idx" ON "ItemReposicionCajaMenor"("soporteId");
CREATE UNIQUE INDEX "ItemReposicionCajaMenor_reposicionId_soporteId_key" ON "ItemReposicionCajaMenor"("reposicionId", "soporteId");
-- Tablas con datos (fase 1): índices sobre columnas recién creadas, todas NULL (construcción inmediata).
CREATE UNIQUE INDEX "ArchivoCajaMenor_reposicionId_key" ON "ArchivoCajaMenor"("reposicionId");
CREATE INDEX "SoporteCajaMenor_fondoId_estado_idx" ON "SoporteCajaMenor"("fondoId", "estado");
CREATE INDEX "SoporteCajaMenor_reposicionId_idx" ON "SoporteCajaMenor"("reposicionId");

-- A lo sumo UN fondo principal (respaldo de la tarjeta madre).
-- ATENCIÓN: Prisma no expresa índices parciales; no está en schema.prisma (hay un comentario en el modelo
-- FondoCajaMenor). Las migraciones futuras NO deben borrarlo: revisar el SQL generado por `migrate dev`.
CREATE UNIQUE INDEX "FondoCajaMenor_un_principal" ON "FondoCajaMenor"("esPrincipal") WHERE "esPrincipal";

-- AddForeignKey (tablas nuevas)
ALTER TABLE "FondoCajaMenor" ADD CONSTRAINT "FondoCajaMenor_titularId_fkey" FOREIGN KEY ("titularId") REFERENCES "TitularCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_fondoId_fkey" FOREIGN KEY ("fondoId") REFERENCES "FondoCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_titularId_fkey" FOREIGN KEY ("titularId") REFERENCES "TitularCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_solicitadaPorId_fkey" FOREIGN KEY ("solicitadaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_aprobadaPorId_fkey" FOREIGN KEY ("aprobadaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_pagoPorId_fkey" FOREIGN KEY ("pagoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_rechazadaPorId_fkey" FOREIGN KEY ("rechazadaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_anuladaPorId_fkey" FOREIGN KEY ("anuladaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ItemReposicionCajaMenor" ADD CONSTRAINT "ItemReposicionCajaMenor_reposicionId_fkey" FOREIGN KEY ("reposicionId") REFERENCES "ReposicionCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ItemReposicionCajaMenor" ADD CONSTRAINT "ItemReposicionCajaMenor_soporteId_fkey" FOREIGN KEY ("soporteId") REFERENCES "SoporteCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey (tablas con datos: NOT VALID + VALIDATE)
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_fondoId_fkey" FOREIGN KEY ("fondoId") REFERENCES "FondoCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "SoporteCajaMenor" VALIDATE CONSTRAINT "SoporteCajaMenor_fondoId_fkey";
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_reposicionId_fkey" FOREIGN KEY ("reposicionId") REFERENCES "ReposicionCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "SoporteCajaMenor" VALIDATE CONSTRAINT "SoporteCajaMenor_reposicionId_fkey";
ALTER TABLE "ArchivoCajaMenor" ADD CONSTRAINT "ArchivoCajaMenor_reposicionId_fkey" FOREIGN KEY ("reposicionId") REFERENCES "ReposicionCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "ArchivoCajaMenor" VALIDATE CONSTRAINT "ArchivoCajaMenor_reposicionId_fkey";

-- Reglas de integridad
ALTER TABLE "FondoCajaMenor" ADD CONSTRAINT "FondoCajaMenor_valores"
  CHECK ("monto" > 0 AND "umbralPct" BETWEEN 1 AND 100);
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_valores"
  CHECK ("total" > 0 AND "nSoportes" > 0 AND "numero" > 0);
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_pagada_completa"
  CHECK ("estado" <> 'PAGADA' OR ("fechaPago" IS NOT NULL AND "valorPagado" = "total" AND "aprobadaEn" IS NOT NULL AND "pagoRegistradoEn" IS NOT NULL));
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_rechazada_con_motivo"
  CHECK ("estado" <> 'RECHAZADA' OR ("motivoRechazo" IS NOT NULL AND "rechazadaEn" IS NOT NULL));
ALTER TABLE "ReposicionCajaMenor" ADD CONSTRAINT "ReposicionCajaMenor_anulada_con_motivo"
  CHECK ("estado" <> 'ANULADA' OR ("motivoAnulacion" IS NOT NULL AND "anuladaEn" IS NOT NULL));
ALTER TABLE "ItemReposicionCajaMenor" ADD CONSTRAINT "ItemReposicionCajaMenor_valor_positivo" CHECK ("valor" > 0);
-- Una reposición vigente solo contiene soportes APROBADOS (toda fila existente tiene reposicionId NULL).
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_reposicion_aprobado"
  CHECK ("reposicionId" IS NULL OR "estado" = 'APROBADO') NOT VALID;
ALTER TABLE "SoporteCajaMenor" VALIDATE CONSTRAINT "SoporteCajaMenor_reposicion_aprobado";

-- Un soporte es gasto de un FONDO o de ANTICIPOS (aplicaciones), nunca de ambos.
-- Un CHECK no puede mirar otra tabla: trigger en las dos tablas.
CREATE FUNCTION "cm_soporte_fondo_excluyente"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'AplicacionSoporteCajaMenor' THEN
    IF EXISTS (SELECT 1 FROM "SoporteCajaMenor" WHERE "id" = NEW."soporteId" AND "fondoId" IS NOT NULL) THEN
      RAISE EXCEPTION 'El soporte % es gasto de un fondo fijo: no se aplica a transferencias', NEW."soporteId" USING ERRCODE = '23514';
    END IF;
  ELSIF NEW."fondoId" IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM "AplicacionSoporteCajaMenor" WHERE "soporteId" = NEW."id") THEN
      RAISE EXCEPTION 'El soporte % tiene aplicaciones a transferencias: no puede ser gasto de un fondo', NEW."id" USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "cm_aplicacion_no_fondo" BEFORE INSERT OR UPDATE OF "soporteId" ON "AplicacionSoporteCajaMenor"
  FOR EACH ROW EXECUTE FUNCTION "cm_soporte_fondo_excluyente"();
CREATE TRIGGER "cm_soporte_fondo_sin_aplicaciones" BEFORE INSERT OR UPDATE OF "fondoId" ON "SoporteCajaMenor"
  FOR EACH ROW EXECUTE FUNCTION "cm_soporte_fondo_excluyente"();

-- ---------- Reversión manual (NO se ejecuta) ----------
-- Pierde recibos, relaciones, fondos, reposiciones y bitácora de avisos: exportarlos antes.
-- DROP TRIGGER "cm_aplicacion_no_fondo" ON "AplicacionSoporteCajaMenor";
-- DROP TRIGGER "cm_soporte_fondo_sin_aplicaciones" ON "SoporteCajaMenor";
-- DROP FUNCTION "cm_soporte_fondo_excluyente"();
-- ALTER TABLE "SoporteCajaMenor" DROP CONSTRAINT "SoporteCajaMenor_reposicion_aprobado";
-- ALTER TABLE "ArchivoCajaMenor" DROP CONSTRAINT "ArchivoCajaMenor_un_solo_duenio";
-- DELETE FROM "ArchivoCajaMenor" WHERE "reciboFirmaId" IS NOT NULL OR "reposicionId" IS NOT NULL;
-- ALTER TABLE "ArchivoCajaMenor" DROP COLUMN "reciboFirmaId", DROP COLUMN "reposicionId";
-- ALTER TABLE "ArchivoCajaMenor" ADD CONSTRAINT "ArchivoCajaMenor_un_solo_duenio"
--   CHECK (num_nonnulls("soporteId", "transferenciaId", "reintegroId") = 1);
-- ALTER TABLE "SoporteCajaMenor" DROP COLUMN "relacionId", DROP COLUMN "fondoId", DROP COLUMN "reposicionId";
-- DROP TABLE "AvisoCajaMenor", "ItemRelacionCajaMenor", "ReciboCajaMenor", "RelacionCajaMenor",
--   "ItemReposicionCajaMenor", "ReposicionCajaMenor", "FondoCajaMenor";
-- DROP TYPE "EstadoReciboCM", "TipoIdReciboCM", "EstadoRelacionCM", "TipoAvisoCM", "EstadoAvisoCM",
--   "EstadoReposicionCM", "OrigenPagoReposicionCM";
-- DELETE FROM "_prisma_migrations" WHERE migration_name = '20261211180000_caja_menor_fase2';
