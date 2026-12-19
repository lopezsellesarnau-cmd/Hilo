import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import {
  clock,
  useAccessLog,
  usePeopleOverview,
  useStaffPeople,
  useTeam,
  type AccessEntry,
  type TeamMember,
} from '@/staff/data';
import { DevicesSection } from '@/staff/devices-section';
import { useStaff } from '@/staff/session';
import { staffColors, staffFont } from '@/staff/theme';

const PERIODS = [7, 30, 90] as const;
const faint = '#b9b8b4';
const display = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';

const month = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
/** "Today", "Yesterday", "Wed 17 Dec" */
const dayTitle = (iso: string) => {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const n = Math.round((start(new Date()) - start(d)) / 86_400_000);
  return n === 0
    ? 'Today'
    : n === 1
      ? 'Yesterday'
      : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
};

const initials = (name: string | null | undefined) =>
  (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

const roleName = (role: TeamMember['role']) =>
  role === 'admin' ? 'Coordinator' : role === 'clinician' ? 'Clinician' : 'Carer';

/**
 * Team, in the quiet style: the staff as small tiles (who they are, their role, how many people they look
 * after), the access log as a day-by-day feed, and on the side the browsers that open documents and how
 * to add someone. Coordinators see the log and the browsers; carers see the team.
 * The database writes the log (staff_access_log migration); nobody can change or delete it.
 */
export default function Team() {
  const me = useStaff();
  const team = useTeam();
  const overview = usePeopleOverview();
  const admin = me.role === 'admin';
  const looksAfter = (id: string) => (overview.data ?? []).filter((p) => p.carer_id === id).length;

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.column}>
      <View style={styles.head}>
        <Text style={styles.h1} accessibilityRole="header">
          Team
        </Text>
        <Text style={styles.sub}>
          {me.orgName}
          {team.data ? ` · ${team.data.length} ${team.data.length === 1 ? 'person' : 'people'}` : ''}
        </Text>
      </View>

      {team.error ? (
        <Failed onRetry={team.reload} />
      ) : (
        <View style={styles.grid}>
          {(team.data ?? []).map((m, i) => {
            const n = looksAfter(m.user_id);
            return (
              <Animated.View
                key={m.user_id}
                entering={FadeInDown.delay(i * 40).duration(300)}
                style={[styles.tile, m.user_id === me.userId && styles.tileMe]}>
                <View style={[styles.avatar, m.role === 'admin' && styles.avatarAdmin]}>
                  <Text style={[styles.avatarText, m.role === 'admin' && { color: '#fff' }]}>
                    {initials(m.display_name)}
                  </Text>
                </View>
                <Text style={styles.name} numberOfLines={1}>
                  {m.display_name}
                  {m.user_id === me.userId ? <Text style={styles.you}>{'  you'}</Text> : null}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {roleName(m.role)}
                  {n ? ` · ${n} ${n === 1 ? 'person' : 'people'}` : ''}
                </Text>
                <Text style={styles.since}>Since {month(m.created_at)}</Text>
              </Animated.View>
            );
          })}
        </View>
      )}

      <View style={styles.columns}>
        <View style={styles.main}>
          {admin ? (
            <AccessLog team={team.data ?? []} />
          ) : (
            <View style={styles.section}>
              <Text style={styles.h2}>Access log</Text>
              <Text style={styles.text}>
                Every time someone opens a person’s page or the reports, Hilo writes it down. Only coordinators can see
                the log.
              </Text>
            </View>
          )}
        </View>

        <View style={styles.side}>
          {admin ? (
            <View style={styles.section}>
              <DevicesSection me={me} />
            </View>
          ) : null}
          <View style={styles.section}>
            <Text style={styles.h2}>Adding someone</Text>
            <Text style={styles.text}>
              To add someone, remove someone or change a role, write to Hilo at lopezsellesarnau@gmail.com. Everyone
              signs in with their work email and a second step.
            </Text>
          </View>
          <View style={styles.section}>
            <Text style={styles.h2}>Roles</Text>
            <Role name="Coordinator" text="Sees everything, the access log, and lets browsers open documents." />
            <Role name="Carer" text="Sees the people, adds and follows them up." />
            <Role name="Clinician" text="Also sees the clinical timeline." />
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

function Role({ name, text }: { name: string; text: string }) {
  return (
    <Text style={[styles.text, { marginBottom: 4 }]}>
      <Text style={{ fontWeight: '600', color: staffColors.ink }}>{name}</Text>
      {`  ${text}`}
    </Text>
  );
}

function AccessLog({ team }: { team: TeamMember[] }) {
  const me = useStaff();
  const people = useStaffPeople();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const [who, setWho] = useState<string | null>(null);
  const log = useAccessLog(me.orgId, days, true);

  const staffName = (id: string | null) => (id && team.find((m) => m.user_id === id)?.display_name) || 'Former staff';
  const opened = (e: AccessEntry) =>
    e.what === 'report'
      ? 'Reports'
      : ((people.data ?? []).find((p) => p.id === e.person_id)?.display_name ?? 'A person');

  const shown = (log.data ?? []).filter((e) => !who || e.user_id === who);
  // Day by day, newest first
  const days_: { title: string; rows: AccessEntry[] }[] = [];
  for (const e of shown) {
    const title = dayTitle(e.at);
    if (days_[days_.length - 1]?.title !== title) days_.push({ title, rows: [] });
    days_[days_.length - 1].rows.push(e);
  }

  return (
    <View style={styles.section}>
      <View style={styles.logHead}>
        <Text style={styles.h2}>
          Access log<Text style={styles.note}>{'  who opened what · written by the database, nobody can edit it'}</Text>
        </Text>
        {shown.length ? (
          <Pressable
            onPress={() => downloadCsv(shown, days, me.orgName, staffName, opened)}
            style={styles.chip}
            accessibilityRole="button">
            <Text style={styles.chipText}>CSV</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.filters}>
        {PERIODS.map((d) => (
          <Chip key={d} label={`${d} days`} on={days === d} onPress={() => setDays(d)} />
        ))}
        <View style={styles.divider} />
        <Chip label="Everyone" on={!who} onPress={() => setWho(null)} />
        {team.map((m) => (
          <Chip
            key={m.user_id}
            label={
              (m.display_name ?? '').split(/\s+/).filter((w) => !/^(dr|mr|mrs|ms|nurse)\.?$/i.test(w))[0] || 'Someone'
            }
            on={who === m.user_id}
            onPress={() => setWho(m.user_id)}
          />
        ))}
      </View>

      {log.error ? (
        <Failed onRetry={log.reload} />
      ) : !log.data ? null : !shown.length ? (
        <Text style={styles.quiet}>Nothing opened in this period.</Text>
      ) : (
        <View>
          {days_.map((d, i) => (
            <Animated.View key={d.title} entering={FadeIn.delay(Math.min(i, 6) * 60).duration(300)}>
              <Text style={styles.day}>{d.title}</Text>
              {d.rows.map((e) => (
                <View key={e.id} style={styles.logRow}>
                  <Text style={styles.time}>{clock(e.at)}</Text>
                  <View style={[styles.dot, e.what === 'report' && styles.dotRing]} />
                  <Text style={styles.text} numberOfLines={1}>
                    <Text style={[styles.strong, !e.user_id && { color: staffColors.muted }]}>
                      {staffName(e.user_id)}
                    </Text>
                    <Text style={{ color: staffColors.muted }}> opened </Text>
                    <Text style={styles.strong}>{opened(e)}</Text>
                  </Text>
                </View>
              ))}
            </Animated.View>
          ))}
          {log.data.length === 1000 ? (
            <Text style={styles.quiet}>Showing the latest 1,000. Choose a shorter period.</Text>
          ) : null}
        </View>
      )}
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}>
      <Text style={[styles.chipText, on && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
      <Text style={styles.text}>{"This didn't load. Check the connection."}</Text>
      <Pressable onPress={onRetry} style={styles.chip} accessibilityRole="button">
        <Text style={styles.chipText}>Try again</Text>
      </Pressable>
    </View>
  );
}

/** What's on screen as a CSV file, one line per access (web only), for the organisation's own records. */
function downloadCsv(
  rows: AccessEntry[],
  days: number,
  org: string,
  staffName: (id: string | null) => string,
  opened: (e: AccessEntry) => string,
) {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [['when', 'who', 'opened'], ...rows.map((e) => [e.at, staffName(e.user_id), opened(e)])];
  const csv = lines.map((l) => l.map(cell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `hilo-access-log-${org.replace(/\W+/g, '-').toLowerCase()}-${days}d.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: staffColors.page },
  column: { width: '100%', maxWidth: 1180, paddingTop: 32, paddingHorizontal: 44, paddingBottom: 72 },
  head: { gap: 4, paddingBottom: 22 },
  h1: { fontFamily: display, fontSize: 24, fontWeight: '600', letterSpacing: -0.6, color: staffColors.ink },
  sub: { fontFamily: staffFont, fontSize: 13, color: staffColors.muted },
  h2: { fontFamily: staffFont, fontSize: 13, fontWeight: '600', color: staffColors.ink, marginBottom: 4 },
  note: { fontWeight: '400', fontSize: 12, color: faint },
  text: { flexShrink: 1, fontFamily: staffFont, fontSize: 13, lineHeight: 19, color: staffColors.soft },
  strong: { fontWeight: '600', color: staffColors.ink },
  quiet: { fontFamily: staffFont, fontSize: 13, color: faint, paddingVertical: 8 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 28 },
  tile: { width: 168, padding: 14, borderRadius: 16, backgroundColor: '#f4f4f2', gap: 3 },
  tileMe: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#ecebe8' },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  avatarAdmin: { backgroundColor: staffColors.ink },
  avatarText: { fontFamily: staffFont, fontSize: 12, fontWeight: '700', color: staffColors.ink },
  name: { fontFamily: staffFont, fontSize: 13, fontWeight: '600', color: staffColors.ink },
  you: { fontWeight: '400', fontSize: 11, color: faint },
  meta: { fontFamily: staffFont, fontSize: 12, color: staffColors.muted },
  since: { fontFamily: staffFont, fontSize: 11, color: faint },

  columns: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 56, alignItems: 'flex-start' },
  main: { flexGrow: 3, flexShrink: 1, flexBasis: 460, minWidth: 0 },
  side: { flexGrow: 2, flexShrink: 1, flexBasis: 300, minWidth: 0, maxWidth: 420 },
  section: { borderTopWidth: 1, borderTopColor: '#ecebe8', paddingVertical: 20, gap: 8 },

  logHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingBottom: 6 },
  divider: { width: 1, height: 18, marginHorizontal: 4, backgroundColor: '#ecebe8' },
  chip: { height: 28, paddingHorizontal: 12, borderRadius: 14, backgroundColor: '#f4f4f2', justifyContent: 'center' },
  chipOn: { backgroundColor: staffColors.ink },
  chipText: { fontFamily: staffFont, fontSize: 12, color: staffColors.ink },
  day: { fontFamily: staffFont, fontSize: 11, fontWeight: '600', color: faint, paddingTop: 14, paddingBottom: 4 },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  time: { width: 38, fontFamily: staffFont, fontSize: 11, color: faint, fontVariant: ['tabular-nums'] },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: staffColors.ink },
  dotRing: { backgroundColor: '#fff', borderWidth: 1.5, borderColor: staffColors.ink },
});
