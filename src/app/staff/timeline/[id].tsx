import { Link, useLocalSearchParams, type Href } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Circle, Polyline, Rect } from 'react-native-svg';

import { toast } from '@/components/toast';
import { addClinicalNote, undoClinicalNote, useTimeline, type Timeline, type TimelineDay } from '@/staff/data';
import { seesTimeline, useStaff } from '@/staff/session';
import { staffColors, staffFont, staffText } from '@/staff/theme';
import { changes, feed, localDay, sources, type Change, type FeedItem, type Source } from '@/staff/timeline';

const display = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';
const RANGES = [30, 90] as const;
const FEELING = { 1: 'Good', 2: 'So-so', 3: 'Bad' } as const;

// "2026-12-08" is her local day: read it at noon so no timezone moves it
const dayName = (day: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', o);

/**
 * Clinical timeline: one person, every source, day by day. For the organisation's clinicians and coordinators.
 * Pulls together what today is split between her phone, her family, the carers and the clinic, and says where
 * each fact came from. It doesn't interpret: "moved" is a fixed rule written next to the numbers.
 */
export default function TimelinePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useStaff();
  const [range, setRange] = useState<(typeof RANGES)[number]>(30);
  const page = useTimeline(id, range);

  if (!seesTimeline(me.role)) {
    return (
      <Shell id={id}>
        <Text style={staffText.body}>The clinical timeline is for the organisation’s clinicians and coordinators.</Text>
      </Shell>
    );
  }
  if (page.error || !page.data) {
    return (
      <Shell id={id}>
        {page.error ? (
          <>
            <Text style={staffText.body}>{"This page didn't load. Try again."}</Text>
            <Pressable onPress={page.reload} style={styles.ghost} accessibilityRole="button">
              <Text style={styles.ghostText}>Try again</Text>
            </Pressable>
          </>
        ) : (
          <Text style={staffText.note}>Loading…</Text>
        )}
      </Shell>
    );
  }

  return <Loaded id={id} t={page.data} range={range} setRange={setRange} reload={page.reload} />;
}

function Shell({ id, children }: { id: string; children: ReactNode }) {
  return (
    <View style={styles.page}>
      <View style={styles.content}>
        <Back id={id} />
        {children}
      </View>
    </View>
  );
}

function Back({ id }: { id: string }) {
  return (
    <Link href={`/staff/person/${id}` as Href} style={styles.back}>
      ← Back to her page
    </Link>
  );
}

function Loaded({
  id,
  t,
  range,
  setRange,
  reload,
}: {
  id: string;
  t: Timeline;
  range: number;
  setRange: (r: (typeof RANGES)[number]) => void;
  reload: () => void;
}) {
  const moved = useMemo(() => changes(t), [t]);
  const items = useMemo(() => feed(t), [t]);
  const [only, setOnly] = useState<Source | null>(null);
  const shown = only ? items.filter((i) => i.source === only) : items;
  const movedN = moved.filter((c) => c.moved);
  const movedSources = Array.from(new Set(movedN.flatMap((c) => c.source)));
  const ahead = t.appointments.filter((a) => localDay(a.at, t.person.timezone) > t.today);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.topBar}>
        <Back id={id} />
        <View style={styles.row}>
          {RANGES.map((r) => (
            <Pressable
              key={r}
              onPress={() => setRange(r)}
              style={[styles.seg, r === range && styles.segOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: r === range }}>
              <Text style={[styles.segText, r === range && styles.segTextOn]}>{r} days</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.head}>
        <View style={styles.headText}>
          <Text style={staffText.label}>Clinical timeline</Text>
          <Text style={styles.name}>{t.person.name}</Text>
          <Text style={styles.sub}>
            One picture from four places that don’t talk to each other. Each line says where it came from.
          </Text>
        </View>
        <View style={styles.legend}>
          {(Object.keys(sources) as Source[]).map((s) => (
            <View key={s} style={styles.legendRow}>
              <Dot source={s} />
              <View style={styles.flex}>
                <Text style={styles.legendLabel}>{sources[s].label}</Text>
                <Text style={styles.legendFrom}>{sources[s].from}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* What moved: the moment the four sources line up */}
      {moved.length ? (
        <View style={styles.wrap}>
          <View style={styles.dark}>
            <Text style={[staffText.label, styles.darkLabel]}>Last 14 days vs the 14 before</Text>
            <Text style={styles.darkBig}>
              {movedN.length === 0
                ? 'Nothing moved.'
                : movedN.length === 1
                  ? 'One thing moved.'
                  : `${WORDS[movedN.length] ?? movedN.length} things moved at the same time.`}
            </Text>
            {movedN.length ? (
              <View style={styles.darkSources}>
                {movedSources.map((s) => (
                  <View key={s} style={styles.darkChip}>
                    <Dot source={s} light />
                    <Text style={styles.darkChipText}>{sources[s].label}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            <Text style={styles.darkFoot}>
              Recorded facts, compared with fixed rules. Hilo doesn’t interpret them or diagnose: that is the
              clinician’s job.
            </Text>
          </View>
          <View style={styles.changes}>
            {moved.map((c) => (
              <ChangeCard key={c.key} c={c} />
            ))}
          </View>
        </View>
      ) : null}

      <DayChart t={t} />

      <View style={styles.wrap}>
        <View style={styles.feed}>
          <View style={styles.feedHead}>
            <Text style={styles.h2}>Everything, newest first</Text>
            <View style={styles.row}>
              <Filter on={only === null} onPress={() => setOnly(null)} label="All" />
              {(Object.keys(sources) as Source[]).map((s) => (
                <Filter
                  key={s}
                  on={only === s}
                  onPress={() => setOnly(only === s ? null : s)}
                  label={sources[s].label}
                  source={s}
                />
              ))}
            </View>
          </View>
          <Feed items={shown} today={t.today} onUndo={reload} />
        </View>

        <View style={styles.side}>
          <NoteForm personId={id} onSaved={reload} />
          <View style={styles.grey}>
            <Text style={staffText.label}>Coming up</Text>
            {ahead.length ? (
              ahead.map((a) => (
                <View key={a.at} style={styles.sideRow}>
                  <Dot source="family" />
                  <View style={styles.flex}>
                    <Text style={styles.big}>{a.title}</Text>
                    <Text style={styles.detail}>
                      {dayName(localDay(a.at, t.person.timezone), { weekday: 'long', day: 'numeric', month: 'long' })}
                      {a.place ? ` · ${a.place}` : ''}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.detail}>No appointments in the next 90 days.</Text>
            )}
          </View>
          <View style={styles.grey}>
            <Text style={staffText.label}>What she takes, as her family wrote it</Text>
            {t.medications.length ? (
              t.medications.map((m) => (
                <View key={m.name + m.since} style={styles.sideRow}>
                  <Dot source="family" />
                  <View style={styles.flex}>
                    <Text style={styles.big}>{m.name}</Text>
                    <Text style={styles.detail}>
                      {m.times.join(', ')}
                      {m.weekdays.length < 7 ? ' · some days' : ''} · since{' '}
                      {new Date(m.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.detail}>No pills set up.</Text>
            )}
          </View>
          <View style={styles.privacy}>
            <Text style={staffText.label}>About this page</Text>
            <Text style={styles.privacyText}>
              Only clinicians and coordinators see it, after the second sign-in step. Opening it is written to the
              access log.
            </Text>
            <Text style={[styles.privacyText, styles.bold]}>
              Never what she says to Hilo word for word, her book or her family’s documents.
            </Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const WORDS: Record<number, string> = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven' };

function Dot({ source, light, size = 10 }: { source: Source; light?: boolean; size?: number }) {
  const c = source === 'her' && light ? '#fff' : sources[source].color;
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c }} />;
}

function ChangeCard({ c }: { c: Change }) {
  return (
    <View
      style={[styles.change, c.moved && styles.changeMoved]}
      accessibilityLabel={`${c.label}: ${c.before} to ${c.after}`}>
      <View style={styles.changeHead}>
        <View style={styles.row}>
          {c.source.map((s) => (
            <Dot key={s} source={s} />
          ))}
        </View>
        {c.moved ? (
          <View style={styles.movedChip}>
            <Text style={styles.movedText}>Moved</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.changeLabel}>{c.label}</Text>
      <View style={styles.changeValues}>
        <Text style={styles.changeBefore}>{c.before}</Text>
        <Text style={styles.changeArrow}>→</Text>
        <Text style={styles.changeAfter}>{c.after}</Text>
      </View>
      {c.extra ? <Text style={styles.changeExtra}>{c.extra}</Text> : null}
      <Text style={styles.changeRule}>Rule: {c.rule}</Text>
    </View>
  );
}

function Filter({ on, onPress, label, source }: { on: boolean; onPress: () => void; label: string; source?: Source }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.filter, on && styles.filterOn]}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}>
      {source ? <Dot source={source} light={on} size={8} /> : null}
      <Text style={[styles.filterText, on && styles.filterTextOn]}>{label}</Text>
    </Pressable>
  );
}

// ── Day by day ────────────────────────────────────────────────────────────

const LABEL_W = 150;

/** One column per day, one lane per kind of fact; hover a day to read it. */
function DayChart({ t }: { t: Timeline }) {
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const tz = t.person.timezone;
  const n = t.days.length;
  const laneW = Math.max(0, width - LABEL_W);
  const colW = n ? laneW / n : 0;
  const index = new Map(t.days.map((d, i) => [d.day, i]));
  const maxMin = Math.max(10, ...t.days.map((d) => d.minutes));

  const inRange = <T extends { at: string }>(xs: T[]) =>
    xs
      .map((x) => ({ ...x, i: index.get(localDay(x.at, tz)) }))
      .filter((x): x is T & { i: number } => x.i !== undefined);
  const weights = inRange(t.weights);
  const bp = inRange(t.clinical.filter((c) => c.systolic && c.diastolic));
  const notes = inRange([
    ...t.carer_notes.map((x) => ({ at: x.at, s: 'team' as Source })),
    ...t.loneliness.map((x) => ({ at: x.at, s: 'team' as Source })),
    ...t.clinical.map((x) => ({ at: x.at, s: 'clinic' as Source })),
  ]);
  const kgs = weights.map((w) => w.kg);
  const kgMin = Math.min(...kgs) - 1;
  const kgMax = Math.max(...kgs) + 1;
  const W_H = 56;
  const BP_H = 64;
  const y = (v: number, lo: number, hi: number, h: number) => h - ((v - lo) / (hi - lo)) * (h - 8) - 4;

  const hovered = hover ? t.days[index.get(hover)!] : null;

  return (
    <View style={styles.chart} onLayout={(e) => setWidth(e.nativeEvent.layout.width - 56)}>
      <View style={styles.chartHead}>
        <Text style={styles.h2}>Day by day</Text>
        <Text style={styles.hoverLine}>{hovered ? dayLine(hovered, t) : 'Point at a day to read it.'}</Text>
      </View>
      {width ? (
        <View>
          <Lane label="Pills confirmed" source="her">
            {t.days.map((d) => (
              <Col key={d.day} w={colW} on={hover === d.day} onHover={() => setHover(d.day)}>
                {d.due ? (
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          height: `${(100 * d.taken) / d.due}%`,
                          backgroundColor: d.taken < d.due ? '#55534d' : staffColors.ink,
                        },
                      ]}
                    />
                  </View>
                ) : null}
              </Col>
            ))}
          </Lane>
          <Lane label="How she feels" source="her">
            {t.days.map((d) => (
              <Col key={d.day} w={colW} on={hover === d.day} onHover={() => setHover(d.day)}>
                <View
                  style={[
                    styles.feel,
                    { width: Math.min(14, colW - 2), height: Math.min(14, colW - 2) },
                    d.feeling === 1 && styles.feelGood,
                    d.feeling === 2 && styles.feelSoso,
                    d.feeling === 3 && styles.feelBad,
                  ]}
                />
              </Col>
            ))}
          </Lane>
          <Lane label="Talk with Hilo · min" source="her">
            {t.days.map((d) => (
              <Col key={d.day} w={colW} on={hover === d.day} onHover={() => setHover(d.day)}>
                <View style={styles.barTrackClear}>
                  <View
                    style={[
                      styles.barFill,
                      { height: `${(100 * d.minutes) / maxMin}%`, backgroundColor: staffColors.ink },
                    ]}
                  />
                </View>
              </Col>
            ))}
          </Lane>
          <Lane label="Family calls" source="family">
            {t.days.map((d) => (
              <Col key={d.day} w={colW} on={hover === d.day} onHover={() => setHover(d.day)}>
                {d.calls ? <Dot source="family" size={Math.min(12, colW - 2)} /> : null}
              </Col>
            ))}
          </Lane>
          <Lane label="Weight · kg" source="family" height={W_H}>
            {weights.length ? (
              <Svg width={laneW} height={W_H} style={styles.svg} pointerEvents="none">
                <Polyline
                  points={weights.map((w) => `${(w.i + 0.5) * colW},${y(w.kg, kgMin, kgMax, W_H)}`).join(' ')}
                  fill="none"
                  stroke={sources.family.color}
                  strokeWidth={2}
                />
                {weights.map((w) => (
                  <Circle
                    key={w.at}
                    cx={(w.i + 0.5) * colW}
                    cy={y(w.kg, kgMin, kgMax, W_H)}
                    r={4}
                    fill={w.source === 'clinic' ? sources.clinic.color : '#fff'}
                    stroke={w.source === 'clinic' ? sources.clinic.color : sources.family.color}
                    strokeWidth={2}
                  />
                ))}
              </Svg>
            ) : null}
            <HoverCols days={t.days} w={colW} hover={hover} setHover={setHover} />
          </Lane>
          <Lane label="Blood pressure" source="clinic" height={BP_H}>
            {bp.length ? (
              <Svg width={laneW} height={BP_H} style={styles.svg} pointerEvents="none">
                {bp.map((b) => {
                  const top = y(b.systolic!, 60, 180, BP_H);
                  const bottom = y(b.diastolic!, 60, 180, BP_H);
                  return (
                    <Rect
                      key={b.id}
                      x={(b.i + 0.5) * colW - 3}
                      y={top}
                      width={6}
                      height={Math.max(4, bottom - top)}
                      rx={3}
                      fill={sources.clinic.color}
                    />
                  );
                })}
              </Svg>
            ) : null}
            <HoverCols days={t.days} w={colW} hover={hover} setHover={setHover} />
          </Lane>
          <Lane label="Notes" source="team" last>
            {t.days.map((d, i) => {
              const here = notes.filter((x) => x.i === i);
              return (
                <Col key={d.day} w={colW} on={hover === d.day} onHover={() => setHover(d.day)}>
                  {here.map((x, k) => (
                    <Dot key={k} source={x.s} size={Math.min(10, colW - 2)} />
                  ))}
                </Col>
              );
            })}
          </Lane>
          <View style={[styles.lane, { marginTop: 6 }]}>
            <View style={{ width: LABEL_W }} />
            {t.days.map((d, i) => (
              <View key={d.day} style={{ width: colW, height: 16 }}>
                {(i % (n > 45 ? 14 : 7) === 0 && i < n - 4) || i === n - 1 ? (
                  <Text style={[styles.axis, { left: colW / 2 - 40 }]}>
                    {i === n - 1 ? 'Today' : dayName(d.day, { day: 'numeric', month: 'short' })}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function dayLine(d: TimelineDay, t: Timeline) {
  const tz = t.person.timezone;
  const parts = [
    dayName(d.day),
    d.due ? `Pills ${d.taken} of ${d.due}` : null,
    d.feeling ? `Said “${FEELING[d.feeling]}”` : 'No answer to “How are you?”',
    d.talks ? `Talked ${d.minutes} min` : 'No talk',
    d.calls ? `${d.calls} family ${d.calls === 1 ? 'call' : 'calls'}` : null,
    ...t.weights.filter((w) => localDay(w.at, tz) === d.day).map((w) => `${w.kg} kg`),
    ...t.clinical
      .filter((c) => localDay(c.at, tz) === d.day && c.systolic)
      .map((c) => `BP ${c.systolic}/${c.diastolic}`),
  ];
  return parts.filter(Boolean).join(' · ');
}

function Lane({
  label,
  source,
  height = 40,
  last,
  children,
}: {
  label: string;
  source: Source;
  height?: number;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <View style={[styles.lane, !last && styles.laneLine]}>
      <View style={[styles.laneLabel, { height }]}>
        <Dot source={source} size={8} />
        <Text style={styles.laneText}>{label}</Text>
      </View>
      <View style={[styles.laneBody, { height }]}>{children}</View>
    </View>
  );
}

function Col({ w, on, onHover, children }: { w: number; on: boolean; onHover: () => void; children?: ReactNode }) {
  return (
    <Pressable onHoverIn={onHover} style={[styles.col, { width: w }, on && styles.colOn]}>
      {children}
    </Pressable>
  );
}

/** Invisible columns over an SVG lane, so hovering works there too */
function HoverCols({
  days,
  w,
  hover,
  setHover,
}: {
  days: TimelineDay[];
  w: number;
  hover: string | null;
  setHover: (d: string) => void;
}) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={styles.rowFill}>
        {days.map((d) => (
          <Col key={d.day} w={w} on={hover === d.day} onHover={() => setHover(d.day)} />
        ))}
      </View>
    </View>
  );
}

// ── Feed ──────────────────────────────────────────────────────────────────

function Feed({ items, today, onUndo }: { items: FeedItem[]; today: string; onUndo: () => void }) {
  if (!items.length) return <Text style={styles.detail}>Nothing recorded in this period.</Text>;
  const days: { day: string; items: FeedItem[] }[] = [];
  for (const i of items) {
    if (days[days.length - 1]?.day !== i.day) days.push({ day: i.day, items: [] });
    days[days.length - 1].items.push(i);
  }
  return (
    <View style={styles.feedList}>
      {days.map((d) => (
        <View key={d.day} style={styles.feedDay}>
          <Text style={styles.feedDate}>{d.day === today ? 'Today' : dayName(d.day)}</Text>
          <View style={styles.feedItems}>
            {d.items.map((i) => (
              <View key={i.key} style={styles.item}>
                <View style={styles.itemDot}>
                  <Dot source={i.source} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.itemTitle}>{i.title}</Text>
                  {i.detail ? <Text style={styles.itemDetail}>{i.detail}</Text> : null}
                  <Text style={styles.itemMeta}>
                    {[sources[i.source].label, i.who && i.who !== sources[i.source].label ? i.who : null, i.time]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                {i.undoId ? (
                  <Pressable
                    onPress={() =>
                      undoClinicalNote(i.undoId!).then((ok) => {
                        if (ok) onUndo();
                        else toast.error("Couldn't undo it");
                      })
                    }
                    accessibilityRole="button">
                    <Text style={styles.undo}>Undo</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

// ── The clinician writes ──────────────────────────────────────────────────

const num = (s: string) => {
  const v = Number(s.replace(',', '.'));
  return s.trim() && Number.isFinite(v) ? v : undefined;
};

function NoteForm({ personId, onSaved }: { personId: string; onSaved: () => void }) {
  const [sys, setSys] = useState('');
  const [dia, setDia] = useState('');
  const [pulse, setPulse] = useState('');
  const [kg, setKg] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async () => {
    const n = {
      systolic: num(sys),
      diastolic: num(dia),
      pulse: num(pulse),
      kg: num(kg),
      note: note.trim() || undefined,
    };
    if ((n.systolic === undefined) !== (n.diastolic === undefined))
      return setProblem('Blood pressure needs both numbers.');
    if (Object.values(n).every((v) => v === undefined)) return setProblem('Write a note or a reading.');
    setProblem(null);
    setBusy(true);
    const id = await addClinicalNote(personId, n);
    setBusy(false);
    if (!id) return setProblem("Couldn't save. Check the numbers (e.g. 130/80, pulse 72, 64.5 kg).");
    setSys('');
    setDia('');
    setPulse('');
    setKg('');
    setNote('');
    toast(n.kg !== undefined ? 'Saved. Her family sees the weight too.' : 'Saved');
    onSaved();
  };

  return (
    <View style={styles.form}>
      <Text style={[staffText.label, styles.darkLabel]}>Add from the visit</Text>
      <View style={styles.formRow}>
        <Box label="BP" flex={2}>
          <View style={styles.row}>
            <TextInput
              value={sys}
              onChangeText={setSys}
              placeholder="130"
              inputMode="numeric"
              style={styles.input}
              placeholderTextColor="#77756f"
            />
            <Text style={styles.slash}>/</Text>
            <TextInput
              value={dia}
              onChangeText={setDia}
              placeholder="80"
              inputMode="numeric"
              style={styles.input}
              placeholderTextColor="#77756f"
            />
          </View>
        </Box>
        <Box label="Pulse" flex={1}>
          <TextInput
            value={pulse}
            onChangeText={setPulse}
            placeholder="72"
            inputMode="numeric"
            style={styles.input}
            placeholderTextColor="#77756f"
          />
        </Box>
        <Box label="Kg" flex={1}>
          <TextInput
            value={kg}
            onChangeText={setKg}
            placeholder="64.5"
            inputMode="decimal"
            style={styles.input}
            placeholderTextColor="#77756f"
          />
        </Box>
      </View>
      <Box label="Note">
        <TextInput
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={1000}
          placeholder="What you saw, what you agreed"
          placeholderTextColor="#77756f"
          style={[styles.input, styles.noteInput]}
        />
      </Box>
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      <Pressable
        onPress={save}
        disabled={busy}
        style={[styles.save, busy && { opacity: 0.6 }]}
        accessibilityRole="button">
        <Text style={styles.saveText}>{busy ? 'Saving…' : 'Save to the timeline'}</Text>
      </Pressable>
    </View>
  );
}

function Box({ label, flex, children }: { label: string; flex?: number; children: ReactNode }) {
  return (
    <View style={[styles.box, flex !== undefined && { flexGrow: flex, flexBasis: 0 }]}>
      <Text style={styles.boxLabel}>{label}</Text>
      {children}
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────

const basis = (grow: number, b: number): ViewStyle => ({ flexGrow: grow, flexShrink: 1, flexBasis: b, minWidth: 0 });

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: staffColors.page },
  content: { paddingTop: 40, paddingHorizontal: 56, paddingBottom: 64, gap: 28, maxWidth: 1320 },
  topBar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 16 },
  back: { fontFamily: staffFont, fontSize: 15, color: staffColors.muted, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  rowFill: { flexDirection: 'row', flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 24, alignItems: 'stretch' },
  ghost: {
    alignSelf: 'flex-start',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: staffColors.line,
  },
  ghostText: { fontFamily: staffFont, fontSize: 15, color: staffColors.ink },

  seg: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 99, backgroundColor: staffColors.block },
  segOn: { backgroundColor: staffColors.ink },
  segText: { fontFamily: staffFont, fontSize: 14, color: staffColors.ink },
  segTextOn: { color: '#fff' },

  head: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 24, alignItems: 'flex-end' },
  headText: { ...basis(1, 420), gap: 8 },
  name: {
    fontFamily: display,
    fontSize: 52,
    lineHeight: 56,
    fontWeight: '700',
    letterSpacing: -2.2,
    color: staffColors.ink,
  },
  sub: { fontFamily: staffFont, fontSize: 17, lineHeight: 24, color: staffColors.muted, maxWidth: 520 },
  legend: { ...basis(1, 420), flexDirection: 'row', flexWrap: 'wrap', gap: 14, maxWidth: 620 },
  legendRow: { ...basis(1, 260), flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingTop: 4 },
  legendLabel: { fontFamily: staffFont, fontSize: 14, fontWeight: '600', color: staffColors.ink },
  legendFrom: { fontFamily: staffFont, fontSize: 13, lineHeight: 18, color: staffColors.muted },

  dark: { ...basis(1, 320), maxWidth: 420, backgroundColor: staffColors.ink, borderRadius: 28, padding: 28, gap: 16 },
  darkLabel: { color: 'rgba(255,255,255,0.6)' },
  darkBig: { fontFamily: display, fontSize: 34, lineHeight: 38, fontWeight: '700', letterSpacing: -1.2, color: '#fff' },
  darkSources: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  darkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  darkChipText: { fontFamily: staffFont, fontSize: 14, color: '#fff' },
  darkFoot: { fontFamily: staffFont, fontSize: 13, lineHeight: 19, color: 'rgba(255,255,255,0.55)', marginTop: 'auto' },

  changes: { ...basis(2, 560), flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  change: {
    ...basis(1, 170),
    backgroundColor: staffColors.block,
    borderRadius: 22,
    padding: 18,
    gap: 6,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  changeMoved: { borderColor: staffColors.ink, backgroundColor: '#fff' },
  changeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 24 },
  movedChip: { paddingVertical: 3, paddingHorizontal: 9, borderRadius: 99, backgroundColor: staffColors.ink },
  movedText: { fontFamily: staffFont, fontSize: 12, fontWeight: '600', color: '#fff' },
  changeLabel: { fontFamily: staffFont, fontSize: 14, color: staffColors.muted },
  changeValues: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
  changeBefore: { fontFamily: display, fontSize: 17, color: staffColors.muted, fontVariant: ['tabular-nums'] },
  changeArrow: { fontFamily: staffFont, fontSize: 15, color: staffColors.muted },
  changeAfter: {
    fontFamily: display,
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: staffColors.ink,
    fontVariant: ['tabular-nums'],
  },
  changeExtra: { fontFamily: staffFont, fontSize: 13, color: staffColors.soft },
  changeRule: { fontFamily: staffFont, fontSize: 12, color: '#8a8a86' },

  chart: { backgroundColor: staffColors.block, borderRadius: 28, paddingVertical: 24, paddingHorizontal: 28, gap: 16 },
  chartHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 12,
  },
  h2: { fontFamily: display, fontSize: 24, fontWeight: '700', letterSpacing: -0.8, color: staffColors.ink },
  hoverLine: { fontFamily: staffFont, fontSize: 14, color: staffColors.soft, fontVariant: ['tabular-nums'] },
  lane: { flexDirection: 'row', alignItems: 'stretch' },
  laneLine: { borderBottomWidth: 1, borderBottomColor: staffColors.line },
  laneLabel: { width: LABEL_W, flexDirection: 'row', alignItems: 'center', gap: 8 },
  laneText: { fontFamily: staffFont, fontSize: 13, color: staffColors.soft },
  laneBody: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  svg: { position: 'absolute', left: 0, top: 0 },
  col: { height: '100%', alignItems: 'center', justifyContent: 'center', paddingVertical: 5, gap: 2 },
  colOn: { backgroundColor: 'rgba(20, 19, 16, 0.07)' },
  barTrack: {
    width: '62%',
    maxWidth: 12,
    height: '100%',
    borderRadius: 3,
    backgroundColor: 'rgba(20, 19, 16, 0.09)',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barTrackClear: { width: '62%', maxWidth: 12, height: '100%', justifyContent: 'flex-end' },
  barFill: { width: '100%', borderRadius: 3 },
  feel: { borderRadius: 4, borderWidth: 1, borderColor: 'rgba(20, 19, 16, 0.15)' },
  feelGood: { backgroundColor: 'rgba(20, 19, 16, 0.12)', borderColor: 'transparent' },
  feelSoso: { backgroundColor: 'rgba(20, 19, 16, 0.45)', borderColor: 'transparent' },
  feelBad: { backgroundColor: staffColors.ink, borderColor: 'transparent' },
  axis: {
    position: 'absolute',
    top: 0,
    width: 80,
    fontFamily: staffFont,
    fontSize: 11,
    color: staffColors.muted,
    textAlign: 'center',
  },

  feed: { ...basis(2, 560), gap: 18 },
  feedHead: { gap: 12 },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 99,
    backgroundColor: staffColors.block,
  },
  filterOn: { backgroundColor: staffColors.ink },
  filterText: { fontFamily: staffFont, fontSize: 13, color: staffColors.ink },
  filterTextOn: { color: '#fff' },
  feedList: { gap: 4 },
  feedDay: { flexDirection: 'row', gap: 20, paddingVertical: 14, borderTopWidth: 1, borderTopColor: staffColors.line },
  feedDate: {
    width: 110,
    fontFamily: staffFont,
    fontSize: 14,
    fontWeight: '600',
    color: staffColors.ink,
    paddingTop: 1,
  },
  feedItems: { flex: 1, gap: 14 },
  item: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  itemDot: { paddingTop: 5 },
  itemTitle: { fontFamily: staffFont, fontSize: 15, lineHeight: 21, color: staffColors.ink },
  itemDetail: { fontFamily: staffFont, fontSize: 14, lineHeight: 20, color: staffColors.soft, marginTop: 2 },
  itemMeta: { fontFamily: staffFont, fontSize: 12, color: staffColors.muted, marginTop: 3 },
  undo: { fontFamily: staffFont, fontSize: 13, color: staffColors.ink, textDecorationLine: 'underline' },

  side: { ...basis(1, 340), maxWidth: 440, gap: 16 },
  grey: { backgroundColor: staffColors.block, borderRadius: 24, padding: 22, gap: 12 },
  sideRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  big: { fontFamily: staffFont, fontSize: 15, fontWeight: '600', color: staffColors.ink },
  detail: { fontFamily: staffFont, fontSize: 13, lineHeight: 19, color: staffColors.muted },
  privacy: { borderRadius: 24, borderWidth: 1, borderColor: staffColors.line, padding: 22, gap: 8 },
  privacyText: { fontFamily: staffFont, fontSize: 14, lineHeight: 20, color: staffColors.soft },
  bold: { fontWeight: '600', color: staffColors.ink },

  form: { backgroundColor: staffColors.ink, borderRadius: 24, padding: 22, gap: 10 },
  formRow: { flexDirection: 'row', gap: 8 },
  box: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 12,
    gap: 2,
    minWidth: 0,
  },
  boxLabel: {
    fontFamily: staffFont,
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.55)',
  },
  input: {
    fontFamily: staffFont,
    fontSize: 17,
    color: '#fff',
    paddingVertical: 2,
    minWidth: 0,
    flex: 1,
    outlineWidth: 0,
  } as TextStyle,
  slash: { fontFamily: staffFont, fontSize: 17, color: 'rgba(255,255,255,0.5)' },
  noteInput: { minHeight: 64, fontSize: 15, lineHeight: 21, textAlignVertical: 'top' } as TextStyle,
  problem: { fontFamily: staffFont, fontSize: 13, color: '#ff8a80' },
  save: {
    alignSelf: 'flex-start',
    paddingVertical: 11,
    paddingHorizontal: 20,
    borderRadius: 99,
    backgroundColor: '#fff',
    marginTop: 4,
  },
  saveText: { fontFamily: staffFont, fontSize: 15, fontWeight: '600', color: staffColors.ink },
});
