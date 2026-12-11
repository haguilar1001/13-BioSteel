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
// ==========================================================
export { ErrorCajaMenor, ETIQUETA_TIPO_SOPORTE, TIPOS_SOPORTE, pesosDesdeTexto } from "./reglas";
export type { RolRevision, SoporteInput, ReintegroInput, TransferenciaInput, SaldoInicialInput, RubroInput, ConfigInput, TitularInput, TipoSoporte } from "./reglas";
export { ETIQUETA_ESTADO, ESTADOS_TRANSFERENCIA, hoyBogota } from "./saldos";
export type { EstadoTransferencia, EstadoSoporte, SaldosTransferencia, ResumenColaborador, KpisCajaMenor } from "./saldos";
export { validarArchivo, TOPE_ARCHIVO } from "./archivos";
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
