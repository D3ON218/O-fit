import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { Btn, Mega, Tap, Txt } from '@/components/ui';
import { useBack } from '@/lib/back';
import { useAccount, type MergeChoice, type MergePlan, type ProfileFate } from '@/sync/account';
import { C, F, SIZES } from '@/theme';

/**
 * Shown right after signing in when this phone has profiles of its own and the account already has some.
 * Nothing is uploaded until the user picks what to do.
 */
export function SignInChoice() {
  const account = useAccount();
  const choice = account.mergeChoice;
  if (!choice) return null;
  return <ChoiceView key={choice.local.map((p) => p.id).join()} choice={choice} onDone={account.resolveMerge} />;
}

function ChoiceView({ choice, onDone }: { choice: MergeChoice; onDone: (p: MergePlan) => Promise<void> }) {
  const insets = useSafeAreaInsets();
  const [each, setEach] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fates, setFates] = useState<Record<string, ProfileFate>>(() =>
    Object.fromEntries(
      choice.local.map((p) => {
        // A profile with the same name as one in the account is most likely the same person.
        const twin = choice.remote.find((r) => r.name.trim().toLowerCase() === p.name.trim().toLowerCase());
        return [p.id, twin ? { kind: 'into', remoteId: twin.id } : { kind: 'upload' }];
      })
    )
  );

  // Back mustn't skip the question: it steps out of "profile by profile" or does nothing.
  useBack(() => {
    if (each) setEach(false);
  });

  async function pick(plan: MergePlan) {
    if (busy) return;
    setBusy(true);
    try {
      await onDone(plan);
    } finally {
      setBusy(false);
    }
  }

  const names = (list: { name: string }[]) => list.map((p) => p.name).join(', ');

  return (
    <Animated.View style={styles.backdrop} entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 30 }]}
        showsVerticalScrollIndicator={false}>
        <Mega size={34} color={C.lima}>
          {each ? 'Perfil por\nperfil' : '¿Juntamos\ntus perfiles?'}
        </Mega>

        {each ? (
          <View style={styles.group}>
            <Txt style={styles.help}>Decide qué pasa con cada perfil de este teléfono.</Txt>
            {choice.local.map((p) => (
              <View key={p.id} style={styles.card}>
                <View style={styles.who}>
                  <Avatar profile={{ ...p, photoUri: undefined }} size={44} />
                  <Text style={styles.name} numberOfLines={1}>
                    {p.name}
                  </Text>
                </View>
                <View style={styles.chips}>
                  <Chip label="Subir como está" on={fates[p.id]?.kind === 'upload'} onPress={() => setFates({ ...fates, [p.id]: { kind: 'upload' } })} />
                  <Chip label="Descartar" on={fates[p.id]?.kind === 'discard'} danger onPress={() => setFates({ ...fates, [p.id]: { kind: 'discard' } })} />
                </View>
                <Text style={styles.small}>O juntar sus prendas con:</Text>
                <View style={styles.chips}>
                  {choice.remote.map((r) => {
                    const fate = fates[p.id];
                    return (
                      <Chip
                        key={r.id}
                        label={r.name}
                        on={fate?.kind === 'into' && fate.remoteId === r.id}
                        onPress={() => setFates({ ...fates, [p.id]: { kind: 'into', remoteId: r.id } })}
                      />
                    );
                  })}
                </View>
              </View>
            ))}
            <View style={styles.row}>
              <Btn label="Atrás" variant="ghost" onPress={() => setEach(false)} style={styles.flex} />
              <Btn label={busy ? 'Un momento…' : 'Listo'} disabled={busy} onPress={() => pick({ kind: 'each', fates })} style={styles.flex} />
            </View>
          </View>
        ) : (
          <View style={styles.group}>
            <Txt style={styles.help}>
              {`Este teléfono tiene ${choice.local.length === 1 ? 'el perfil' : 'los perfiles'} ${names(choice.local)}, y tu cuenta ya tiene ${names(choice.remote)}.`}
            </Txt>
            <Option
              title="Juntar todo"
              help="Sube los perfiles de este teléfono a tu cuenta junto a los que ya tienes."
              disabled={busy}
              onPress={() => pick({ kind: 'all' })}
            />
            <Option
              title="Quedarme con lo de la cuenta"
              help="Borra los perfiles de este teléfono y descarga los de tu cuenta."
              disabled={busy}
              onPress={() => pick({ kind: 'account' })}
            />
            <Option
              title="Elegir perfil por perfil"
              help="Sube, descarta o junta cada perfil con uno de tu cuenta."
              disabled={busy}
              onPress={() => setEach(true)}
            />
          </View>
        )}
      </ScrollView>
    </Animated.View>
  );
}

function Option({ title, help, disabled, onPress }: { title: string; help: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Tap onPress={onPress} disabled={disabled} squash={0.97} style={styles.option}>
      <Text style={styles.optionTitle}>{title}</Text>
      <Text style={styles.optionHelp}>{help}</Text>
    </Tap>
  );
}

function Chip({ label, on, danger, onPress }: { label: string; on: boolean; danger?: boolean; onPress: () => void }) {
  return (
    <Tap
      onPress={onPress}
      squash={0.95}
      style={[styles.chip, on && (danger ? styles.chipDanger : styles.chipOn)]}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}>
      <Text style={[styles.chipText, on && danger && styles.chipTextDanger]} numberOfLines={1}>
        {label}
      </Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, zIndex: 90, backgroundColor: C.bosque },
  content: { paddingHorizontal: SIZES.gutter, gap: 22 },
  group: { gap: 12 },
  help: { fontFamily: F.bodySemi, fontSize: 15, lineHeight: 21, color: C.menta },
  option: { backgroundColor: C.papel, borderRadius: 28, paddingVertical: 16, paddingHorizontal: 20, gap: 4 },
  optionTitle: { fontFamily: F.bodyHeavy, fontSize: 17, color: C.tinta },
  optionHelp: { fontFamily: F.bodySemi, fontSize: 14, lineHeight: 19, color: C.tinta, opacity: 0.75 },
  card: { backgroundColor: C.papel, borderRadius: 28, padding: 16, gap: 10 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, fontFamily: F.bodyHeavy, fontSize: 17, color: C.tinta },
  small: { fontFamily: F.bodyBold, fontSize: 13, color: C.tinta, opacity: 0.7 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 38, paddingHorizontal: 14, borderRadius: 99, justifyContent: 'center', backgroundColor: 'rgba(6,36,26,0.1)' },
  chipOn: { backgroundColor: C.lima },
  chipDanger: { backgroundColor: C.rojo },
  chipText: { fontFamily: F.bodyBold, fontSize: 14, color: C.tinta },
  chipTextDanger: { color: '#FFFFFF' },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1, paddingHorizontal: 12 },
});
