-- CreateTable
CREATE TABLE "BalanceConsolidado" (
    "id" SERIAL NOT NULL,
    "anio" INTEGER NOT NULL,
    "mes" INTEGER NOT NULL,
    "totalActivo" DECIMAL(18,2) NOT NULL,
    "activoCorriente" DECIMAL(18,2) NOT NULL,
    "activoNoCorriente" DECIMAL(18,2) NOT NULL,
    "totalPasivo" DECIMAL(18,2) NOT NULL,
    "pasivoCorriente" DECIMAL(18,2) NOT NULL,
    "pasivoNoCorriente" DECIMAL(18,2) NOT NULL,
    "totalPatrimonio" DECIMAL(18,2) NOT NULL,
    "utilidadEjercicio" DECIMAL(18,2) NOT NULL,
    "detalle" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BalanceConsolidado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BalanceConsolidado_anio_mes_idx" ON "BalanceConsolidado"("anio", "mes");

-- CreateIndex
CREATE UNIQUE INDEX "BalanceConsolidado_anio_mes_key" ON "BalanceConsolidado"("anio", "mes");
