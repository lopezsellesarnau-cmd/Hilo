import { Redirect, Slot, usePathname } from 'expo-router';
import Head from 'expo-router/head';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { supabase } from '@/lib/supabase';
import { reloadStaffSession, StaffContext, useStaffSession } from '@/staff/session';
import { CreateOrganisation, PickOrganisationBot, setWantsToStart, wantsToStart } from '@/staff/onboarding';
import { Sidebar } from '@/staff/sidebar';
import { staffColors, staffFont, staffText } from '@/staff/theme';
import { TwoFactor } from '@/staff/two-factor';

/**
 * Staff web (organisations). Web only, and only for accounts in org_members: everything below /staff goes
 * through here. It shares nothing with the family and senior screens except the Supabase client.
 */
export default function StaffLayout() {
  const session = useStaffSession();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  // "Or create an organisation": re-render into the sign-up screens
  const [, setStarting] = useState(false);

  // The phone app never shows the staff pages (App Review included)
  if (Platform.OS !== 'web') return <Redirect href="/" />;

  const head = (
    <Head>
      <title>Hilo for organisations</title>
      <meta name="robots" content="noindex, nofollow" />
    </Head>
  );

  if (session.status === 'loading') return <View style={styles.page}>{head}</View>;

  if (pathname === '/staff/login') {
    // Signed in with the email code: past the login, to the second step, the app, or "Not a staff account"
    // (which has Sign out). Staying here silently looked like a failed sign-in, and pressing Sign in again
    // sent a code already used: "Token has expired or is invalid".
    if (session.status !== 'signedOut') return <Redirect href="/staff" />;
    return (
      <>
        {head}
        <Slot />
      </>
    );
  }

  if (session.status === 'signedOut') return <Redirect href="/staff/login" />;

  if (session.status === 'mfaEnroll' || session.status === 'mfaVerify') {
    return (
      <>
        {head}
        <TwoFactor mode={session.status === 'mfaEnroll' ? 'enroll' : 'verify'} email={session.email} />
      </>
    );
  }

  // Came from "Create your organisation": name it, pick its bot, then the second step
  if (session.status === 'notStaff' && wantsToStart()) {
    return (
      <>
        {head}
        <CreateOrganisation email={session.email} />
      </>
    );
  }

  if (session.status === 'error') {
    return (
      <View style={[styles.page, styles.center]}>
        {head}
        <View style={styles.box}>
          <Text style={staffText.title}>Couldn’t check your account</Text>
          <Text style={[staffText.body, styles.gap]}>
            {`${session.email} is signed in, but Hilo couldn't check its organisation (${session.message}). Try again, or sign out and back in.`}
          </Text>
          <Pressable onPress={reloadStaffSession} style={styles.button} accessibilityRole="button">
            <Text style={styles.buttonText}>Try again</Text>
          </Pressable>
          <Pressable onPress={() => supabase.auth.signOut()} accessibilityRole="button">
            <Text style={styles.link}>Sign out</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (session.status === 'notStaff') {
    return (
      <View style={[styles.page, styles.center]}>
        {head}
        <View style={styles.box}>
          <Text style={staffText.title}>Not a staff account</Text>
          <Text style={[staffText.body, styles.gap]}>
            {`${session.email} is signed in, but it isn't part of an organisation on Hilo. Sign out and use your work email.`}
          </Text>
          <Pressable onPress={() => supabase.auth.signOut()} style={styles.button} accessibilityRole="button">
            <Text style={styles.buttonText}>Sign out</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setWantsToStart(true);
              setStarting(true);
            }}
            accessibilityRole="button">
            <Text style={styles.link}>Or create an organisation with this email</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // An organisation Hilo made by hand: its coordinator picks its bot once
  if (!session.member.bot && session.member.role === 'admin') {
    return (
      <>
        {head}
        <PickOrganisationBot name={session.member.orgName} />
      </>
    );
  }

  return (
    <StaffContext.Provider value={session.member}>
      {head}
      <View style={styles.shell}>
        {/* Below 900 px the menu keeps only its icons */}
        <Sidebar me={session.member} compact={width < 900} />
        <View style={styles.main}>
          <Slot />
        </View>
      </View>
    </StaffContext.Provider>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: staffColors.page },
  shell: { flex: 1, flexDirection: 'row', backgroundColor: staffColors.page },
  main: { flex: 1, minWidth: 0 },
  center: { alignItems: 'center', justifyContent: 'center', padding: 16 },
  box: { width: '100%', maxWidth: 440 },
  gap: { marginTop: 16, color: staffColors.soft },
  button: {
    marginTop: 32,
    alignSelf: 'flex-start',
    backgroundColor: staffColors.ink,
    borderRadius: 999,
    paddingHorizontal: 22,
    paddingVertical: 12,
  },
  buttonText: { fontFamily: staffFont, fontSize: 15, fontWeight: '500', color: '#fff' },
  link: {
    marginTop: 18,
    fontFamily: staffFont,
    fontSize: 14,
    color: staffColors.muted,
    textDecorationLine: 'underline',
  },
});
