/**
 * Validation rules for O-fit Cloud accounts (business logic, no UI).
 * The username rule matches the CHECK constraint in supabase/migrations/20261214000000_accounts.sql.
 */

export const MIN_PASSWORD = 6;

export const isEmail = (email: string) => /.+@.+\..+/.test(email.trim());

export const isUsername = (username: string) => /^[a-z0-9._]{3,20}$/i.test(username.trim());

export type SignUpForm = { name: string; username: string; email: string; password: string; confirm: string };

/** First problem with the sign-up form to show the user, or null while there's nothing to point out. */
export function signUpHint(f: SignUpForm): string | null {
  if (f.username.trim() && !isUsername(f.username)) return 'El usuario debe tener de 3 a 20 letras, números, puntos o guiones bajos.';
  if (f.confirm && f.password !== f.confirm) return 'Las contraseñas no coinciden.';
  return null;
}

export const canSignIn = (email: string, password: string) => isEmail(email) && password.length >= MIN_PASSWORD;

export const canSignUp = (f: SignUpForm) =>
  f.name.trim().length > 0 && isUsername(f.username) && canSignIn(f.email, f.password) && f.password === f.confirm;

/** Turns Supabase auth errors into messages for the user. */
export function authErrorText(e: unknown) {
  const msg = (e as Error)?.message ?? '';
  if (/invalid login/i.test(msg)) return 'Correo o contraseña incorrectos.';
  if (/already registered/i.test(msg)) return 'Ya existe una cuenta con ese correo. Inicia sesión.';
  if (/database error saving new user/i.test(msg)) return 'Ese nombre de usuario ya está ocupado. Prueba con otro.';
  if (/email not confirmed/i.test(msg)) return 'Confirma tu correo con el enlace que te enviamos.';
  if (/provider is not enabled/i.test(msg)) return 'El acceso con Google aún no está activado en Supabase.';
  return msg || 'No se pudo conectar. Revisa tu internet.';
}
