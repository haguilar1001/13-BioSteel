// ==========================================================
// Caja menor Bink (fase 1) — API de servidor para las pantallas.
//
// Convenciones:
// - Todas las funciones que escriben reciben el `usuario` de sesión
//   (requireUsuario()) y validan permisos ADENTRO; no confiar en la UI.
// - Los errores de negocio son `ErrorCajaMenor` (mensaje apto para el
//   usuario). Cualquier otro error es inesperado: mostrar uno genérico.
// - Valores en pesos enteros; fechas "AAAA-MM-DD" (día de Colombia).
// - Archivos: pasar por `validarArchivo(formData.get("archivo"))` antes.
// - Estados y saldos: ver saldos.ts (definición de Vencida incluida).
// Fase 2: recibos.ts (recibo digital RCM), relaciones.ts (RL-AAAA-NNN),
// avisos.ts + avisos-reglas.ts (correos: cola idempotente + despacho),
// valor-en-letras.ts.
// ==========================================================
export { ErrorCajaMenor, ErrorRelacionGrande, MAX_SOPORTES_RELACION, ETIQUETA_TIPO_SOPORTE, TIPOS_SOPORTE, pesosDesdeTexto, CIUDADES_RECIBO, TIPOS_ID_RECIBO, formatoRecibo, formatoRelacion } from "./reglas";
export type { ReciboInput, RelacionInput, TipoIdRecibo, RolRevision, SoporteInput, ReintegroInput, TransferenciaInput, SaldoInicialInput, RubroInput, ConfigInput, TitularInput, TipoSoporte } from "./reglas";
export { ETIQUETA_ESTADO, ESTADOS_TRANSFERENCIA, hoyBogota } from "./saldos";
export type { EstadoTransferencia, EstadoSoporte, SaldosTransferencia, ResumenColaborador, KpisCajaMenor } from "./saldos";
export { validarArchivo, validarFirmaPng, TOPE_ARCHIVO, TOPE_FIRMA } from "./archivos";
export type { ArchivoValidado } from "./archivos";
export { accesoCajaMenor, titularDeUsuario } from "./acceso";
export type { AccesoCajaMenor, TransferenciaVista, ConfigCM } from "./acceso";
export { registrarTransferencia, registrarSaldoInicial, editarTransferencia, titularesActivos } from "./transferencias";
export { crearSoporte, editarSoporte, eliminarSoporte, aprobarSoporte, rechazarSoporte, reversarSoporte, buscarPosibleDuplicado, versionSoporte } from "./soportes";
export { registrarReintegro, conciliarReintegro, eliminarReintegro, puedeRegistrarParaOtros } from "./reintegros";
export {
  listarRubros, crearRubro, editarRubro, eliminarRubro, obtenerConfig, guardarConfig,
  listarTitulares, usuariosSinTitular, crearTitular, editarTitular,
} from "./catalogos";
export {
  miCajaMenor, transferenciasParaLegalizar, misSoportes, misReintegros, detalleTransferencia, detalleSoporte,
  tableroCajaMenor, transferenciasDeColaborador, soportesDeTitular, listarReintegros, bandejaRevision, obtenerArchivo,
} from "./consultas";
export type { MiCajaMenor, SoporteVista, ReintegroVista, DetalleTransferencia, FiltrosTablero, FilaTablero, Tablero, TipoArchivo } from "./consultas";

// ---------------- Fase 2 ----------------
export { valorEnLetras, numeroEnLetras, VALOR_MAXIMO_LETRAS } from "./valor-en-letras";
export { crearRecibo, anularRecibo, detalleRecibo, listarRecibos, datosPdfRecibo, marcaAguaRecibo } from "./recibos";
export type { ResultadoRecibo, ReciboVista, FiltrosRecibos, DatosPdfRecibo, MarcaAguaRecibo, PersonaFecha } from "./recibos";
export { soportesParaRelacion, crearRelacion, anularRelacion, listarRelaciones, detalleRelacion, datosPdfRelacion } from "./relaciones";
export type {
  SoporteRelacionVista, FiltrosSoportesRelacion, ResultadoRelacion, RelacionVista, TotalRubroRelacion, DetalleRelacion, DatosPdfRelacion,
} from "./relaciones";
export {
  encolarAviso, registrarAvisos, yaEnviado, marcarAvisoEnviado, marcarAvisoError, generarAvisosProgramados, reservarAvisos,
  procesarAvisosCajaMenor, correosConPermiso, correoDeTitular, datosTransferenciaAviso, datosSoporteAviso, listarAvisos,
} from "./avisos";
export type { EnviarAvisoCajaMenor, LoteAvisoListo, ResultadoAvisos } from "./avisos";
export {
  TIPOS_AVISO, DIAS_AVISO_POR_VENCER, MAX_INTENTOS_AVISO, decidirReintentoAviso, AUDIENCIA_AVISO, claveAviso, avisosDeVencimiento, avisoCorteSemanal,
  avisoNuevaTransferencia, avisoSobreTope, avisoSoporteRechazado, resolverDestinatarios, agruparAvisos, esDiaDeCorte, lunesDeSemana, diaSemana,
} from "./avisos-reglas";
export type {
  TipoAviso, UnidadAviso, LoteAviso, Destinatarios, DatosAviso, DatosTransferenciaAviso, DatosSoporteAviso, DatosCorteSemanal, FilaCorteSemanal,
} from "./avisos-reglas";

// ---------------- Reportes (fase 2) ----------------
export {
  reporteArqueo, reporteConciliacion, reporteGastoRubro, reporteAntiguedad, calcularArqueo, calcularAntiguedad, agruparGastoPorRubro,
  rangoAntiguedad, RANGOS_ANTIGUEDAD, rangoMes, esMesValido, etiquetaMes, etiquetaPeriodo,
  hojasArqueo, hojasAntiguedad, hojasConciliacion, hojasGastoRubro, hojasRelacion,
} from "./reportes";
export type { Arqueo, Antiguedad, GastoRubro, Conciliacion, Agrupacion, FiltrosGastoRubro, FilaArqueo, FilaAntiguedad, FilaGastoRubro, MovimientoConciliacion } from "./reportes";

// ---------------- Fondos fijos y reposiciones (fase 2) ----------------
// Gastos de un fondo: crearSoporte / editarSoporte / crearRecibo con `fondoId`
// (y sin `aplicaciones`). El pago de una reposición NO es una transferencia.
export {
  listarFondos, misFondos, fondosParaLegalizar, esResponsableDeFondo, detalleFondo, crearFondo, editarFondo, arqueoFondo, arqueoFondoPrincipal,
} from "./fondos";
export type { FondoVista, DetalleFondo } from "./fondos";
export {
  gastosParaReposicion, solicitarReposicion, aprobarReposicion, rechazarReposicion, anularReposicion, pagarReposicion,
  listarReposiciones, detalleReposicion, hojasReposicion,
} from "./reposiciones";
export type { ResultadoReposicion, ReposicionVista, FiltrosReposiciones, DetalleReposicion } from "./reposiciones";
export {
  ESTADOS_REPOSICION, ETIQUETA_ESTADO_REPOSICION, ORIGENES_PAGO, ETIQUETA_ORIGEN_PAGO, ETIQUETA_SEMAFORO, UMBRAL_DEFECTO,
  formatoReposicion, calcularSaldoFondo, calcularArqueoFondo, calcularArqueoPrincipal, semaforoFondo,
} from "./fondos-reglas";
export type {
  EstadoReposicion, OrigenPago, Semaforo, SaldoFondo, ArqueoFondo, ArqueoPrincipal, FondoInput, SolicitudReposicionInput, PagoReposicionInput, ArqueoInput,
} from "./fondos-reglas";
export { avisoFondoUmbral, avisoReposicion } from "./avisos-reglas";
export type { DatosFondoAviso, DatosReposicionAviso, TipoAvisoReposicion } from "./avisos-reglas";
