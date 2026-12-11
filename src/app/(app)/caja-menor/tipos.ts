// Estado que devuelven las server actions de caja menor (sin "use server": se importa también en el cliente).
export interface EstadoAccion {
  ok?: boolean;
  error?: string;
  mensaje?: string;
}
