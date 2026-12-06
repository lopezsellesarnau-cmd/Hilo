import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { ChoiceChips } from '@/components/choice-chips';
import { OnboardingStep } from '@/components/onboarding-step';
import { TextField } from '@/components/text-field';
import { toast } from '@/components/toast';
import { t } from '@/i18n';
import { goBack } from '@/lib/nav';
import { findPlace, type Place } from '@/lib/place';
import { supabase } from '@/lib/supabase';
import { colors, family, fontWeight } from '@/theme';

const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid';

const LANGUAGES = [
  { value: 'es', label: 'Español' },
  { value: 'en', label: 'English' },
  { value: 'nl', label: 'Nederlands' },
] as const;

type Language = (typeof LANGUAGES)[number]['value'];

/**
 * Step 5: the language Hilo speaks with her and her town (for the weather and the holidays).
 * Split from the chat time step on 1 Dec 2026 so each step fits one screen.
 */
export default function PlaceStep() {
  const { seniorId = '', seniorName = '', from = '' } = useLocalSearchParams<{
    seniorId: string;
    seniorName: string;
    /** 'settings' when opened from Ajustes to change it: load what is saved and go back after */
    from?: string;
  }>();
  const editing = from === 'settings';
  const [language, setLanguage] = useState<Language>('es');
  // Her town: typed by the family, looked up once, saved with its coordinates for the weather
  const [town, setTown] = useState('');
  const [place, setPlace] = useState<Place | null>(null);
  const [placeState, setPlaceState] = useState<'idle' | 'searching' | 'notFound'>('idle');
  // Leaving the field and tapping Save both look it up: the second one waits for the first
  const searching = useRef<Promise<Place | null | 'notFound'> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) return;
    supabase
      .from('people')
      .select('locale, city, latitude, longitude, country_code, region_code')
      .eq('id', seniorId)
      .single()
      .then(({ data }) => {
        const savedLang = LANGUAGES.find((l) => l.value === data?.locale);
        if (savedLang) setLanguage(savedLang.value);
        if (data?.city && data.latitude != null && data.longitude != null && data.country_code) {
          setTown(data.city);
          setPlace({
            city: data.city,
            label: data.city,
            latitude: data.latitude,
            longitude: data.longitude,
            country_code: data.country_code,
            region_code: data.region_code,
          });
        }
      });
  }, [editing, seniorId]);

  /** Looks the town up unless it is the one already found. Null when the field is empty. */
  const lookUp = (): Promise<Place | null | 'notFound'> => {
    const query = town.trim();
    if (!query) return Promise.resolve(null);
    if (place && query === place.city) return Promise.resolve(place);
    if (searching.current) return searching.current;
    setPlaceState('searching');
    searching.current = findPlace(query, language).then((found) => {
      searching.current = null;
      setPlace(found);
      setPlaceState(found ? 'idle' : 'notFound');
      // "alcoy" or "amstedam" become the town's real name, so the family sees what was found
      if (found) setTown(found.city);
      return found ?? 'notFound';
    });
    return searching.current;
  };

  const next = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const found = await lookUp();
    if (found === 'notFound') return setSaving(false);
    const where = found
      ? {
          city: found.city,
          latitude: found.latitude,
          longitude: found.longitude,
          country_code: found.country_code,
          region_code: found.region_code,
        }
      : { city: null, latitude: null, longitude: null, country_code: null, region_code: null };
    const { error: e } = await supabase
      .from('people')
      // Onboarding (not editing): her time zone, and talk_time, which only marks the grandparent as set up for
      // nextFamilyRoute now that the "what time does Hilo call" step is gone (1.3)
      .update(editing ? { locale: language, ...where } : { locale: language, ...where, timezone: deviceTimezone, talk_time: '10:00' })
      .eq('id', seniorId);
    setSaving(false);
    if (e) {
      setError(t.common.saveFailed);
      return;
    }
    if (editing) {
      goBack('/family/today');
      toast(t.common.saved);
      return;
    }
    router.push({ pathname: '/onboarding/pills', params: { seniorId, seniorName } });
  };

  return (
    <OnboardingStep
      step={editing ? undefined : 6}
      mood={saving || placeState === 'searching' ? 'thinking' : 'idle'}
      question={t.placeStep.question(seniorName)}
      hint={t.placeStep.hint}
      footer={
        <BigButton
          scale="family"
          label={saving ? t.common.saving : editing ? t.common.save : t.common.continue}
          onPress={saving ? undefined : next}
        />
      }>
      <Text style={styles.label}>{t.talkStep.langLabel}</Text>
      <ChoiceChips label={t.talkStep.langA11y} options={LANGUAGES} value={language} onChange={setLanguage} />

      <View style={styles.spaced}>
        <TextField
          label={t.talkStep.placeLabel}
          placeholder={t.talkStep.placePlaceholder}
          value={town}
          onChangeText={(value) => {
            setTown(value);
            setPlaceState('idle');
          }}
          onBlur={() => lookUp()}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
        />
      </View>
      <Text style={placeState === 'notFound' ? styles.error : styles.note}>
        {placeState === 'searching'
          ? t.talkStep.placeSearching
          : placeState === 'notFound'
            ? t.talkStep.placeNotFound
            : place && town.trim() === place.city && place.label !== place.city
              ? t.talkStep.placeFound(place.label)
              : t.talkStep.placeHint}
      </Text>

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </OnboardingStep>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: family.fontSize.note,
    fontWeight: fontWeight.semibold,
    color: colors.muted,
    letterSpacing: 0.5,
  },
  spaced: {
    marginTop: 8,
  },
  note: {
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.muted,
  },
  error: {
    fontSize: family.fontSize.note,
    lineHeight: 21,
    color: colors.error,
    fontWeight: '600',
  },
});
