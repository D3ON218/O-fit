import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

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
  const [email, setEmail] = useState('');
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
          {account.user.email}
        </Text>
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

  const ok = /.+@.+\..+/.test(email.trim()) && password.length >= 6;

  async function submit() {
    if (!ok || busy) return;
    setBusy(true);
    setNote(null);
    try {
      if (mode === 'in') await account.signIn(email, password);
      else if (await account.signUp(email, password)) {
        setNote('Te enviamos un correo para confirmar tu cuenta. Confírmala y luego inicia sesión.');
        setMode('in');
      }
    } catch (e) {
      const msg = (e as Error)?.message ?? '';
      setNote(/invalid login/i.test(msg) ? 'Correo o contraseña incorrectos.' : msg || 'No se pudo conectar. Revisa tu internet.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root}>
      <Text style={styles.help}>
        Entra con tu cuenta para subir tus clósets a la nube y verlos en todos tus dispositivos. Lo que ya tienes aquí se sube al entrar.
      </Text>
      <TextInput
        value={email}
        onChangeText={setEmail}
        placeholder="Correo"
        placeholderTextColor="rgba(6,36,26,0.4)"
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        style={styles.input}
      />
      <TextInput
        value={password}
        onChangeText={setPassword}
        placeholder="Contraseña (mínimo 6 caracteres)"
        placeholderTextColor="rgba(6,36,26,0.4)"
        secureTextEntry
        autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
        textContentType={mode === 'in' ? 'password' : 'newPassword'}
        style={styles.input}
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      {note && <Text style={styles.note}>{note}</Text>}
      <Btn
        label={busy ? 'Un momento…' : mode === 'in' ? 'Iniciar sesión' : 'Crear cuenta'}
        variant={ok ? 'dark' : 'ghost'}
        disabled={!ok || busy}
        onPress={submit}
        style={!ok && styles.off}
      />
      <Tap onPress={() => setMode(mode === 'in' ? 'up' : 'in')} style={styles.link}>
        <Text style={styles.linkText}>{mode === 'in' ? '¿No tienes cuenta? Crea una' : '¿Ya tienes cuenta? Inicia sesión'}</Text>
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
  link: { alignSelf: 'center', paddingVertical: 6 },
  linkText: { fontFamily: F.bodyBold, fontSize: 14, color: C.tinta, textDecorationLine: 'underline' },
  off: { opacity: 0.6 },
});
