import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { EyeIcon, EyeOffIcon, GoogleIcon } from '@/components/icons';
import { useSheet } from '@/components/sheet';
import { Btn, Tap } from '@/components/ui';
import { useAccount, type SyncState } from '@/sync/account';
import { C, F } from '@/theme';

const STATE_TEXT: Record<SyncState, string> = {
  off: 'Sin sincronizar',
  connecting: 'Conectando…',
  syncing: 'Sincronizando…',
  synced: 'Todo sincronizado',
  error: 'No se pudo sincronizar. Reintentando…',
};

function when(d?: Date) {
  if (!d) return '';
  return ` · ${d.toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
}

/** Sign in to sync the closet between devices, or see the sync state once signed in. */
export function AccountPanel({ onSignedOut }: { onSignedOut: () => void }) {
  const account = useAccount();
  const sheet = useSheet();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [confirm, setConfirm] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  if (!account.available) {
    return (
      <Text style={styles.help}>
        La sincronización no está configurada en esta versión de la app. Tu clóset se guarda solo en este dispositivo.
      </Text>
    );
  }

  if (account.user) {
    async function signOut() {
      const pending = await account.pendingChanges();
      const ok = await sheet.confirm({
        title: '¿Cerrar sesión de la cuenta?',
        message: pending
          ? `Hay ${pending} ${pending === 1 ? 'cambio' : 'cambios'} sin subir y se perderán. Los clósets se borrarán de este dispositivo, pero siguen en tu cuenta.`
          : 'Los clósets se borrarán de este dispositivo, pero siguen en tu cuenta. Vuelve a entrar para recuperarlos.',
        confirmLabel: 'Cerrar sesión',
        danger: true,
      });
      if (!ok) return;
      setBusy(true);
      try {
        await account.signOutAccount();
        onSignedOut();
      } finally {
        setBusy(false);
      }
    }

    return (
      <View style={styles.root}>
        <Text style={styles.label}>Cuenta</Text>
        <Text style={styles.email} numberOfLines={1}>
          {account.user.name ?? account.user.email}
        </Text>
        {(account.user.name || account.user.username) && (
          <Text style={styles.help} numberOfLines={1}>
            {[account.user.username && `@${account.user.username}`, account.user.email].filter(Boolean).join(' · ')}
          </Text>
        )}
        <View style={styles.status}>
          {(account.sync === 'syncing' || account.sync === 'connecting') && <ActivityIndicator size="small" color={C.tinta} />}
          <Text style={styles.help}>
            {STATE_TEXT[account.sync]}
            {account.sync === 'synced' && when(account.lastSyncedAt)}
          </Text>
        </View>
        <Btn label={busy ? 'Cerrando…' : 'Cerrar sesión de la cuenta'} variant="ghost" disabled={busy} onPress={signOut} />
      </View>
    );
  }

  const emailOk = /.+@.+\..+/.test(email.trim());
  const userOk = /^[a-z0-9._]{3,20}$/i.test(username.trim());
  const ok =
    mode === 'in'
      ? emailOk && password.length >= 6
      : name.trim().length > 0 && userOk && emailOk && password.length >= 6 && password === confirm;

  const hint =
    mode === 'up' && username.trim() && !userOk
      ? 'El usuario debe tener de 3 a 20 letras, números, puntos o guiones bajos.'
      : mode === 'up' && confirm && password !== confirm
        ? 'Las contraseñas no coinciden.'
        : null;

  function errorText(e: unknown) {
    const msg = (e as Error)?.message ?? '';
    if (/invalid login/i.test(msg)) return 'Correo o contraseña incorrectos.';
    if (/already registered/i.test(msg)) return 'Ya existe una cuenta con ese correo. Inicia sesión.';
    if (/database error saving new user/i.test(msg)) return 'Ese nombre de usuario ya está ocupado. Prueba con otro.';
    if (/email not confirmed/i.test(msg)) return 'Confirma tu correo con el enlace que te enviamos.';
    if (/provider is not enabled/i.test(msg)) return 'El acceso con Google aún no está activado en Supabase.';
    return msg || 'No se pudo conectar. Revisa tu internet.';
  }

  async function submit() {
    if (!ok || busy) return;
    setBusy(true);
    setNote(null);
    try {
      if (mode === 'in') await account.signIn(email, password);
      else if (await account.signUp({ name, username, email, password })) {
        setNote('Te enviamos un correo para confirmar tu cuenta. Abre el enlace desde este teléfono y entrarás solo.');
        setMode('in');
        setConfirm('');
      }
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      await account.signInWithGoogle();
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function switchMode() {
    setMode(mode === 'in' ? 'up' : 'in');
    setNote(null);
    setConfirm('');
  }

  const field = { placeholderTextColor: 'rgba(6,36,26,0.4)', style: styles.input } as const;

  return (
    <View style={styles.root}>
      <Text style={styles.help}>
        {mode === 'in'
          ? 'Entra con tu cuenta de O-fit Cloud para tener tus clósets en todos tus dispositivos. Lo que ya tienes aquí se sube al entrar.'
          : 'Crea tu cuenta de O-fit Cloud. Lo que ya tienes en este teléfono se sube al entrar.'}
      </Text>

      <Btn
        label={mode === 'in' ? 'Continuar con Google' : 'Crear cuenta con Google'}
        variant="white"
        icon={() => <GoogleIcon />}
        disabled={busy}
        onPress={google}
      />
      <View style={styles.orRow}>
        <View style={styles.orLine} />
        <Text style={styles.orText}>o con tu correo</Text>
        <View style={styles.orLine} />
      </View>

      {mode === 'up' && (
        <>
          <TextInput {...field} value={name} onChangeText={setName} placeholder="Nombre" autoComplete="name" textContentType="name" />
          <TextInput
            {...field}
            value={username}
            onChangeText={(t) => setUsername(t.replace(/\s/g, ''))}
            placeholder="Nombre de usuario"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username-new"
            textContentType="username"
            maxLength={20}
          />
        </>
      )}
      <TextInput
        {...field}
        value={email}
        onChangeText={setEmail}
        placeholder="Correo"
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
      />
      <PasswordInput
        value={password}
        onChangeText={setPassword}
        placeholder="Contraseña (mínimo 6 caracteres)"
        isNew={mode === 'up'}
        onSubmitEditing={mode === 'in' ? submit : undefined}
      />
      {mode === 'up' && (
        <PasswordInput value={confirm} onChangeText={setConfirm} placeholder="Confirmar contraseña" isNew onSubmitEditing={submit} />
      )}
      {(hint || note) && <Text style={styles.note}>{hint ?? note}</Text>}
      <Btn
        label={busy ? 'Un momento…' : mode === 'in' ? 'Iniciar sesión' : 'Crear cuenta'}
        variant={ok ? 'dark' : 'ghost'}
        disabled={!ok || busy}
        onPress={submit}
        style={!ok && styles.off}
      />
      <Tap onPress={switchMode} style={styles.link}>
        <Text style={styles.linkText}>{mode === 'in' ? '¿No tienes cuenta? Crea una' : '¿Ya tienes cuenta? Inicia sesión'}</Text>
      </Tap>
    </View>
  );
}

/** Password field with an eye button to show or hide what you typed. */
function PasswordInput({
  value,
  onChangeText,
  placeholder,
  isNew,
  onSubmitEditing,
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  isNew?: boolean;
  onSubmitEditing?: () => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.pwWrap}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="rgba(6,36,26,0.4)"
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={isNew ? 'new-password' : 'current-password'}
        textContentType={isNew ? 'newPassword' : 'password'}
        style={[styles.input, styles.pwInput]}
        returnKeyType={onSubmitEditing ? 'go' : 'next'}
        onSubmitEditing={onSubmitEditing}
      />
      <Tap
        onPress={() => setShown(!shown)}
        style={styles.eye}
        accessibilityLabel={shown ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
        {shown ? <EyeOffIcon color={C.tinta} /> : <EyeIcon color={C.tinta} />}
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  label: { fontFamily: F.bodyHeavy, fontSize: 15, color: C.tinta },
  email: { fontFamily: F.display, fontSize: 18, color: C.tinta },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  help: { fontFamily: F.bodySemi, fontSize: 14, lineHeight: 20, color: C.tinta, opacity: 0.8 },
  note: { fontFamily: F.bodyBold, fontSize: 14, color: C.tinta },
  input: {
    height: 56,
    borderRadius: 999,
    paddingHorizontal: 20,
    backgroundColor: C.papel,
    fontFamily: F.bodyBold,
    fontSize: 16,
    color: C.tinta,
  },
  pwWrap: { justifyContent: 'center' },
  pwInput: { paddingRight: 58 },
  eye: { position: 'absolute', right: 6, width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 2 },
  orLine: { flex: 1, height: 1, backgroundColor: 'rgba(6,36,26,0.2)' },
  orText: { fontFamily: F.bodyBold, fontSize: 13, color: C.tinta, opacity: 0.7 },
  link: { alignSelf: 'center', paddingVertical: 6 },
  linkText: { fontFamily: F.bodyBold, fontSize: 14, color: C.tinta, textDecorationLine: 'underline' },
  off: { opacity: 0.6 },
});
