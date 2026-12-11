-- ==========================================================
-- Caja menor Bink (fase 1). Solo crea tablas y tipos nuevos: no toca datos
-- existentes. Las FK hacia "Usuario" toman un bloqueo breve sobre esa tabla
-- (las tablas nuevas están vacías, la validación es instantánea).
-- Generado con `prisma migrate diff` desde HEAD (la base de desarrollo
-- apunta a Railway; no se corrió `migrate dev`). Al final, CHECKs a mano.
-- Reversión: ver el bloque comentado al final del archivo.
-- ==========================================================
-- CreateEnum
CREATE TYPE "OrigenTransferenciaCM" AS ENUM ('MANUAL', 'EXTRACTO', 'SALDO_INICIAL');

-- CreateEnum
CREATE TYPE "TipoSoporteCM" AS ENUM ('RECIBO_CAJA_MENOR', 'FACTURA_ELECTRONICA', 'CUENTA_COBRO');

-- CreateEnum
CREATE TYPE "EstadoSoporteCM" AS ENUM ('EN_REVISION', 'APROBADO', 'RECHAZADO');

-- CreateTable
CREATE TABLE "TitularCajaMenor" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "documento" TEXT,
    "nombreExtracto" TEXT,
    "esTarjetaMadre" BOOLEAN NOT NULL DEFAULT false,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "usuarioId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TitularCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransferenciaCajaMenor" (
    "id" SERIAL NOT NULL,
    "consecutivo" TEXT NOT NULL,
    "titularId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "valor" INTEGER NOT NULL,
    "refBink" TEXT,
    "concepto" TEXT NOT NULL,
    "origen" "OrigenTransferenciaCM" NOT NULL DEFAULT 'MANUAL',
    "registradoPorId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TransferenciaCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RubroCajaMenor" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "cuentaSiesa" TEXT NOT NULL DEFAULT '',
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RubroCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SoporteCajaMenor" (
    "id" SERIAL NOT NULL,
    "titularId" INTEGER NOT NULL,
    "tipo" "TipoSoporteCM" NOT NULL,
    "rubroId" INTEGER NOT NULL,
    "fechaGasto" DATE NOT NULL,
    "valor" INTEGER NOT NULL,
    "tercero" TEXT NOT NULL,
    "terceroDoc" TEXT NOT NULL,
    "detalle" TEXT NOT NULL,
    "numero" TEXT,
    "cufe" TEXT,
    "claveDuplicado" TEXT,
    "justificacion" TEXT,
    "sobreTope" BOOLEAN NOT NULL DEFAULT false,
    "estado" "EstadoSoporteCM" NOT NULL DEFAULT 'EN_REVISION',
    "registradoPorId" INTEGER,
    "aprobContabilidadPorId" INTEGER,
    "aprobContabilidadEn" TIMESTAMP(3),
    "aprobGerenciaPorId" INTEGER,
    "aprobGerenciaEn" TIMESTAMP(3),
    "rechazadoPorId" INTEGER,
    "rechazadoEn" TIMESTAMP(3),
    "motivoRechazo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SoporteCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AplicacionSoporteCajaMenor" (
    "id" SERIAL NOT NULL,
    "soporteId" INTEGER NOT NULL,
    "transferenciaId" INTEGER NOT NULL,
    "valor" INTEGER NOT NULL,

    CONSTRAINT "AplicacionSoporteCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReintegroCajaMenor" (
    "id" SERIAL NOT NULL,
    "titularId" INTEGER NOT NULL,
    "transferenciaId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "valor" INTEGER NOT NULL,
    "referencia" TEXT,
    "conciliado" BOOLEAN NOT NULL DEFAULT false,
    "conciliadoPorId" INTEGER,
    "conciliadoEn" TIMESTAMP(3),
    "registradoPorId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReintegroCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArchivoCajaMenor" (
    "id" SERIAL NOT NULL,
    "soporteId" INTEGER,
    "transferenciaId" INTEGER,
    "reintegroId" INTEGER,
    "nombreArchivo" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "contenido" BYTEA NOT NULL,
    "subidoPorId" INTEGER,
    "subidoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArchivoCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigCajaMenor" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "plazoDias" INTEGER NOT NULL DEFAULT 5,
    "topeSoporte" INTEGER NOT NULL DEFAULT 150000,
    "formatoCodigo" TEXT NOT NULL DEFAULT '',
    "formatoVersion" TEXT NOT NULL DEFAULT '1',
    "formatoFecha" DATE,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,
    "actualizadoPorId" INTEGER,

    CONSTRAINT "ConfigCajaMenor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TitularCajaMenor_nombre_key" ON "TitularCajaMenor"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "TitularCajaMenor_usuarioId_key" ON "TitularCajaMenor"("usuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "TransferenciaCajaMenor_consecutivo_key" ON "TransferenciaCajaMenor"("consecutivo");

-- CreateIndex
CREATE INDEX "TransferenciaCajaMenor_titularId_fecha_idx" ON "TransferenciaCajaMenor"("titularId", "fecha");

-- CreateIndex
CREATE INDEX "TransferenciaCajaMenor_fecha_idx" ON "TransferenciaCajaMenor"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "RubroCajaMenor_nombre_key" ON "RubroCajaMenor"("nombre");

-- CreateIndex
CREATE INDEX "SoporteCajaMenor_titularId_estado_idx" ON "SoporteCajaMenor"("titularId", "estado");

-- CreateIndex
CREATE INDEX "SoporteCajaMenor_estado_sobreTope_idx" ON "SoporteCajaMenor"("estado", "sobreTope");

-- CreateIndex
CREATE INDEX "SoporteCajaMenor_claveDuplicado_idx" ON "SoporteCajaMenor"("claveDuplicado");

-- CreateIndex
CREATE INDEX "SoporteCajaMenor_rubroId_idx" ON "SoporteCajaMenor"("rubroId");

-- CreateIndex
CREATE INDEX "AplicacionSoporteCajaMenor_transferenciaId_idx" ON "AplicacionSoporteCajaMenor"("transferenciaId");

-- CreateIndex
CREATE UNIQUE INDEX "AplicacionSoporteCajaMenor_soporteId_transferenciaId_key" ON "AplicacionSoporteCajaMenor"("soporteId", "transferenciaId");

-- CreateIndex
CREATE INDEX "ReintegroCajaMenor_titularId_fecha_idx" ON "ReintegroCajaMenor"("titularId", "fecha");

-- CreateIndex
CREATE INDEX "ReintegroCajaMenor_transferenciaId_idx" ON "ReintegroCajaMenor"("transferenciaId");

-- CreateIndex
CREATE UNIQUE INDEX "ArchivoCajaMenor_soporteId_key" ON "ArchivoCajaMenor"("soporteId");

-- CreateIndex
CREATE UNIQUE INDEX "ArchivoCajaMenor_transferenciaId_key" ON "ArchivoCajaMenor"("transferenciaId");

-- CreateIndex
CREATE UNIQUE INDEX "ArchivoCajaMenor_reintegroId_key" ON "ArchivoCajaMenor"("reintegroId");

-- AddForeignKey
ALTER TABLE "TitularCajaMenor" ADD CONSTRAINT "TitularCajaMenor_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferenciaCajaMenor" ADD CONSTRAINT "TransferenciaCajaMenor_titularId_fkey" FOREIGN KEY ("titularId") REFERENCES "TitularCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferenciaCajaMenor" ADD CONSTRAINT "TransferenciaCajaMenor_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_titularId_fkey" FOREIGN KEY ("titularId") REFERENCES "TitularCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_rubroId_fkey" FOREIGN KEY ("rubroId") REFERENCES "RubroCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_aprobContabilidadPorId_fkey" FOREIGN KEY ("aprobContabilidadPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_aprobGerenciaPorId_fkey" FOREIGN KEY ("aprobGerenciaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_rechazadoPorId_fkey" FOREIGN KEY ("rechazadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AplicacionSoporteCajaMenor" ADD CONSTRAINT "AplicacionSoporteCajaMenor_soporteId_fkey" FOREIGN KEY ("soporteId") REFERENCES "SoporteCajaMenor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AplicacionSoporteCajaMenor" ADD CONSTRAINT "AplicacionSoporteCajaMenor_transferenciaId_fkey" FOREIGN KEY ("transferenciaId") REFERENCES "TransferenciaCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReintegroCajaMenor" ADD CONSTRAINT "ReintegroCajaMenor_titularId_fkey" FOREIGN KEY ("titularId") REFERENCES "TitularCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReintegroCajaMenor" ADD CONSTRAINT "ReintegroCajaMenor_transferenciaId_fkey" FOREIGN KEY ("transferenciaId") REFERENCES "TransferenciaCajaMenor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReintegroCajaMenor" ADD CONSTRAINT "ReintegroCajaMenor_conciliadoPorId_fkey" FOREIGN KEY ("conciliadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReintegroCajaMenor" ADD CONSTRAINT "ReintegroCajaMenor_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchivoCajaMenor" ADD CONSTRAINT "ArchivoCajaMenor_soporteId_fkey" FOREIGN KEY ("soporteId") REFERENCES "SoporteCajaMenor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchivoCajaMenor" ADD CONSTRAINT "ArchivoCajaMenor_transferenciaId_fkey" FOREIGN KEY ("transferenciaId") REFERENCES "TransferenciaCajaMenor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchivoCajaMenor" ADD CONSTRAINT "ArchivoCajaMenor_reintegroId_fkey" FOREIGN KEY ("reintegroId") REFERENCES "ReintegroCajaMenor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchivoCajaMenor" ADD CONSTRAINT "ArchivoCajaMenor_subidoPorId_fkey" FOREIGN KEY ("subidoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------- Reglas de integridad que Prisma no expresa (a mano) ----------
ALTER TABLE "TransferenciaCajaMenor" ADD CONSTRAINT "TransferenciaCajaMenor_valor_positivo" CHECK ("valor" > 0);
ALTER TABLE "SoporteCajaMenor" ADD CONSTRAINT "SoporteCajaMenor_valor_positivo" CHECK ("valor" > 0);
ALTER TABLE "AplicacionSoporteCajaMenor" ADD CONSTRAINT "AplicacionSoporteCajaMenor_valor_positivo" CHECK ("valor" > 0);
ALTER TABLE "ReintegroCajaMenor" ADD CONSTRAINT "ReintegroCajaMenor_valor_positivo" CHECK ("valor" > 0);
-- Un archivo pertenece exactamente a UNA cosa (soporte, transferencia o reintegro).
ALTER TABLE "ArchivoCajaMenor" ADD CONSTRAINT "ArchivoCajaMenor_un_solo_duenio"
  CHECK (num_nonnulls("soporteId", "transferenciaId", "reintegroId") = 1);
-- Configuración: fila única y parámetros positivos.
ALTER TABLE "ConfigCajaMenor" ADD CONSTRAINT "ConfigCajaMenor_fila_unica" CHECK ("id" = 1);
ALTER TABLE "ConfigCajaMenor" ADD CONSTRAINT "ConfigCajaMenor_parametros_positivos" CHECK ("plazoDias" > 0 AND "topeSoporte" > 0);

-- ---------- Reversión manual (NO se ejecuta) ----------
-- DROP TABLE "ArchivoCajaMenor", "AplicacionSoporteCajaMenor", "ReintegroCajaMenor",
--   "SoporteCajaMenor", "TransferenciaCajaMenor", "RubroCajaMenor", "TitularCajaMenor",
--   "ConfigCajaMenor";
-- DROP TYPE "OrigenTransferenciaCM", "TipoSoporteCM", "EstadoSoporteCM";
-- DELETE FROM "_prisma_migrations" WHERE migration_name = '20261211120000_caja_menor_bink';
