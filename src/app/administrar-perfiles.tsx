import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { BackIcon, CheckIcon } from '@/components/icons';
import { Rise } from '@/components/motion';
import { ProfileForm } from '@/components/profile-form';
import { useSheet } from '@/components/sheet';
import { Btn, Mega, Round, Tap, Txt } from '@/components/ui';
import type { Profile } from '@/data/types';
import { useBack } from '@/lib/back';
import { useCloset } from '@/store/closet';
import { C, F, SIZES } from '@/theme';

/** Who keeps the name and photo after a merge: one of the merged profiles, or a new one. */
type Keep = { kind: 'profile'; id: string } | { kind: 'custom' };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Profile manager: delete several profiles at once, or merge them into one. */
export default function AdministrarPerfiles() {
  const insets = useSafeAreaInsets();
  const sheet = useSheet();
  const { profiles, counts, deleteProfile, mergeProfiles } = useCloset();
  const [selected, setSelected] = useState<string[]>([]);
  const [merging, setMerging] = useState(false);
  const [keep, setKeep] = useState<Keep | null>(null);

  const chosen = profiles.filter((p) => selected.includes(p.id));
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  function back() {
    if (merging) setMerging(false);
    else if (router.canGoBack()) router.back();
    else router.replace('/perfiles');
  }
  useBack(() => {
    back();
  });

  async function remove() {
    const n = chosen.length;
    const ok = await sheet.confirm({
      title: n === 1 ? `¿Eliminar a ${chosen[0].name}?` : `¿Eliminar ${n} perfiles?`,
      message: 'Se borrarán sus prendas, fotos y outfits guardados. No se puede deshacer.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    chosen.forEach((p) => deleteProfile(p.id));
    setSelected([]);
  }

  function startMerge() {
    setKeep({ kind: 'profile', id: chosen[0].id });
    setMerging(true);
  }

  function merge(patch?: { name: string; photoUri?: string }) {
    if (!keep) return;
    // A custom name/photo goes on the first selected profile; its row becomes the merged profile.
    const baseId = keep.kind === 'profile' ? keep.id : chosen[0].id;
    mergeProfiles(
      chosen.map((p) => p.id),
      baseId,
      patch
    );
    setSelected([]);
    setMerging(false);
  }

  const total = chosen.reduce(
    (acc, p) => ({ items: acc.items + (counts[p.id]?.items ?? 0), favs: acc.favs + (counts[p.id]?.favs ?? 0) }),
    { items: 0, favs: 0 }
  );

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 34, paddingBottom: insets.bottom + 140 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <Rise i={0} style={styles.head}>
          <Round label="Volver" onPress={back}>
            <BackIcon color={C.menta} />
          </Round>
          <Mega size={36}>{merging ? 'Fusionar\nperfiles' : 'Tus\nperfiles'}</Mega>
        </Rise>

        {merging ? (
          <Animated.View entering={FadeIn.duration(220)} style={styles.group} key="merge">
            <Txt style={styles.help}>
              {`Las ${plural(total.items, 'prenda', 'prendas')} y ${plural(total.favs, 'outfit', 'outfits')} de ${chosen
                .map((p) => p.name)
                .join(', ')} quedarán en un solo perfil. ¿Qué nombre y foto conserva?`}
            </Txt>
            {chosen.map((p) => (
              <Choice key={p.id} on={keep?.kind === 'profile' && keep.id === p.id} onPress={() => setKeep({ kind: 'profile', id: p.id })}>
                <Avatar profile={p} size={48} />
                <View style={styles.rowText}>
                  <Text style={styles.rowLabel} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={styles.rowHelp}>{p.photoUri ? 'Su nombre y su foto' : 'Su nombre (sin foto)'}</Text>
                </View>
              </Choice>
            ))}
            <Choice on={keep?.kind === 'custom'} onPress={() => setKeep({ kind: 'custom' })}>
              <View style={styles.newAvatar}>
                <Text style={styles.newAvatarText}>+</Text>
              </View>
              <View style={styles.rowText}>
                <Text style={styles.rowLabel}>Nombre y foto nuevos</Text>
                <Text style={styles.rowHelp}>Elige cómo se llamará el perfil fusionado</Text>
              </View>
            </Choice>

            {keep?.kind === 'custom' ? (
              <Animated.View entering={FadeIn.duration(220)} style={styles.card}>
                <ProfileForm
                  initial={{ name: '', color: chosen[0].color }}
                  submitLabel="Fusionar"
                  onCancel={() => setMerging(false)}
                  onSubmit={(v) => merge({ name: v.name, photoUri: v.photoUri })}
                />
              </Animated.View>
            ) : (
              <View style={styles.actions}>
                <Btn label="Cancelar" variant="ghost" onPress={() => setMerging(false)} style={styles.flex} />
                <Btn label="Fusionar" variant="dark" onPress={() => merge()} style={styles.flex} />
              </View>
            )}
          </Animated.View>
        ) : (
          <Animated.View entering={FadeIn.duration(220)} style={styles.group} key="list">
            <Txt style={styles.help}>
              Toca los perfiles para seleccionarlos. Puedes eliminarlos o fusionar dos o más en uno solo con todas sus prendas.
            </Txt>
            {profiles.map((p) => (
              <ProfileRow key={p.id} profile={p} count={counts[p.id]} on={selected.includes(p.id)} onPress={() => toggle(p.id)} />
            ))}
          </Animated.View>
        )}
      </ScrollView>

      {!merging && selected.length > 0 && (
        <Animated.View entering={FadeIn.duration(180)} style={[styles.bar, { paddingBottom: insets.bottom + 16 }]}>
          <Btn label={`Eliminar (${selected.length})`} variant="danger" onPress={remove} style={styles.flex} />
          <Btn
            label="Fusionar"
            variant={selected.length >= 2 ? 'lime' : 'ghost'}
            disabled={selected.length < 2}
            onPress={startMerge}
            style={[styles.flex, selected.length < 2 && styles.off]}
          />
        </Animated.View>
      )}
    </KeyboardAvoidingView>
  );
}

function ProfileRow({
  profile,
  count,
  on,
  onPress,
}: {
  profile: Profile;
  count?: { items: number; favs: number };
  on: boolean;
  onPress: () => void;
}) {
  return (
    <Choice on={on} onPress={onPress} square>
      <Avatar profile={profile} size={52} />
      <View style={styles.rowText}>
        <Text style={styles.rowLabel} numberOfLines={1}>
          {profile.name}
        </Text>
        <Text style={styles.rowHelp}>
          {plural(count?.items ?? 0, 'prenda', 'prendas')} · {plural(count?.favs ?? 0, 'outfit', 'outfits')}
        </Text>
      </View>
    </Choice>
  );
}

/** A row with a check (square) or radio (round) mark on the right. */
function Choice({ on, onPress, square, children }: { on: boolean; onPress: () => void; square?: boolean; children: React.ReactNode }) {
  return (
    <Tap
      onPress={onPress}
      squash={0.97}
      style={[styles.row, on && styles.rowOn]}
      accessibilityRole={square ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: on }}>
      {children}
      <View style={[styles.mark, square ? styles.markSquare : styles.markRound, on && styles.markOn]}>
        {on && <CheckIcon size={18} color={C.tinta} />}
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.menta },
  content: { paddingHorizontal: SIZES.gutter, gap: 22 },
  head: { gap: 18 },
  group: { gap: 10 },
  help: { fontFamily: F.bodySemi, fontSize: 15, lineHeight: 21, color: C.bosque, marginBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: C.papel,
    borderRadius: 30,
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 16,
    minHeight: 68,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  rowOn: { borderColor: C.bosque },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontFamily: F.bodyHeavy, fontSize: 16, color: C.tinta },
  rowHelp: { fontFamily: F.bodySemi, fontSize: 13, color: C.tinta, opacity: 0.7 },
  mark: { width: 28, height: 28, borderWidth: 2.5, borderColor: 'rgba(6,36,26,0.35)', alignItems: 'center', justifyContent: 'center' },
  markSquare: { borderRadius: 9 },
  markRound: { borderRadius: 14 },
  markOn: { backgroundColor: C.lima, borderColor: C.lima },
  newAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2.5,
    borderStyle: 'dashed',
    borderColor: C.bosque,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newAvatarText: { fontFamily: F.display, fontSize: 22, color: C.bosque },
  card: { backgroundColor: 'rgba(14,59,46,0.08)', borderRadius: 32, padding: 20, marginTop: 6 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: SIZES.gutter,
    paddingTop: 14,
    backgroundColor: C.menta,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    boxShadow: '0 -6px 20px rgba(6,36,26,0.12)',
  },
  flex: { flex: 1, paddingHorizontal: 12 },
  off: { opacity: 0.6 },
});
