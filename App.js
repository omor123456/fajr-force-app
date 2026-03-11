import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, TextInput, Modal,
  StyleSheet, Dimensions, Animated, Platform, Vibration, Alert,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Accelerometer } from 'expo-sensors';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';

const { width: SW } = Dimensions.get('window');

// ============================================================
// PRAYER TIME CALCULATION (ISNA)
// ============================================================
const toRad = d => (d * Math.PI) / 180;
const toDeg = r => (r * 180) / Math.PI;

function calcPrayerTimes(date, lat, lng) {
  const y = date.getFullYear(), m = date.getMonth() + 1, d = date.getDate();
  const jd = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d - 1524.5;
  const D = jd - 2451545.0;
  const g = (357.529 + 0.98560028 * D) % 360;
  const q = (280.459 + 0.98564736 * D) % 360;
  const L = (q + 1.915 * Math.sin(toRad(g)) + 0.020 * Math.sin(toRad(2 * g))) % 360;
  const e = 23.439 - 0.00000036 * D;
  const RA = toDeg(Math.atan2(Math.cos(toRad(e)) * Math.sin(toRad(L)), Math.cos(toRad(L)))) / 15;
  const decl = toDeg(Math.asin(Math.sin(toRad(e)) * Math.sin(toRad(L))));
  const EqT = q / 15 - (((RA % 24) + 24) % 24);
  const noon = 12 - lng / 15 - (((EqT % 24) + 24) % 24);
  const cosHA = (Math.sin(toRad(-0.833)) - Math.sin(toRad(lat)) * Math.sin(toRad(decl))) /
    (Math.cos(toRad(lat)) * Math.cos(toRad(decl)));
  const HA = toDeg(Math.acos(Math.min(1, Math.max(-1, cosHA)))) / 15;
  const sunAngle = (angle) => {
    const c = (Math.sin(toRad(-angle)) - Math.sin(toRad(lat)) * Math.sin(toRad(decl))) /
      (Math.cos(toRad(lat)) * Math.cos(toRad(decl)));
    return toDeg(Math.acos(Math.min(1, Math.max(-1, c)))) / 15;
  };
  const asrA = toDeg(Math.atan(1 / (1 + Math.tan(toRad(Math.abs(lat - decl))))));
  const asrHA = sunAngle(-asrA + 90);
  const tz = -date.getTimezoneOffset() / 60;
  const toTime = h => {
    const hrs = ((h % 24) + 24) % 24;
    return { hours: Math.floor(hrs), minutes: Math.floor((hrs - Math.floor(hrs)) * 60), decimal: hrs };
  };
  return {
    fajr: toTime(noon - sunAngle(15) + tz),
    sunrise: toTime(noon - HA + tz),
    dhuhr: toTime(noon + 0.0167 + tz),
    asr: toTime(noon + asrHA + tz),
    maghrib: toTime(noon + HA + tz),
    isha: toTime(noon + sunAngle(15) + tz),
  };
}

const fmtTime = t => `${t.hours % 12 || 12}:${String(t.minutes).padStart(2, '0')} ${t.hours < 12 ? 'AM' : 'PM'}`;
const fmtTime24 = t => `${String(t.hours).padStart(2, '0')}:${String(t.minutes).padStart(2, '0')}`;
const PNAMES = { fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };
const PICONS = { fajr: '🌙', sunrise: '🌅', dhuhr: '☀️', asr: '🌤', maghrib: '🌇', isha: '🌃' };

function getNextPrayer(prayers) {
  const now = new Date();
  const nd = now.getHours() + now.getMinutes() / 60;
  for (const n of ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha']) {
    if (prayers[n].decimal > nd) return { name: n, time: prayers[n] };
  }
  return { name: 'fajr', time: prayers.fajr, tomorrow: true };
}

// ============================================================
// STORAGE
// ============================================================
const STORE = {
  async get(key, fallback) {
    try { const v = await AsyncStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  async set(key, val) {
    try { await AsyncStorage.setItem(key, JSON.stringify(val)); } catch (e) { console.warn(e); }
  }
};

// ============================================================
// RATE LIMITER
// ============================================================
const rateLog = [];
const rateOk = () => {
  const now = Date.now();
  while (rateLog.length && now - rateLog[0] > 60000) rateLog.shift();
  if (rateLog.length >= 120) return false;
  rateLog.push(now); return true;
};

// ============================================================
// COLORS
// ============================================================
const C = {
  bg: '#06080f', card: '#0f1320', cardB: '#1a2035', accent: '#00e59b',
  accentDim: 'rgba(0,229,155,0.12)', gold: '#ffb020', danger: '#ff4057',
  dangerDim: 'rgba(255,64,87,0.12)', t1: '#eef2ff', t2: '#8892b0', t3: '#4a5578',
};

// ============================================================
// DEFAULT TASK TEMPLATES
// ============================================================
const DEFAULT_TASKS = [
  { id: 'pushups', name: 'Pushups', icon: '💪', detection: 'both', defaultCount: 10 },
  { id: 'squats', name: 'Squats', icon: '🦵', detection: 'both', defaultCount: 15 },
  { id: 'jumping_jacks', name: 'Jumping Jacks', icon: '⭐', detection: 'both', defaultCount: 20 },
  { id: 'cold_water', name: 'Splash Cold Water', icon: '🚿', detection: 'confirm', defaultCount: 1 },
  { id: 'walk_steps', name: 'Walk Steps', icon: '🚶', detection: 'manual', defaultCount: 50 },
  { id: 'drink_water', name: 'Drink Water', icon: '💧', detection: 'confirm', defaultCount: 1 },
  { id: 'recite_ayah', name: 'Recite Ayah', icon: '📖', detection: 'confirm', defaultCount: 1 },
  { id: 'make_bed', name: 'Make Bed', icon: '🛏️', detection: 'confirm', defaultCount: 1 },
];

const BUILTIN_IDS = DEFAULT_TASKS.map(t => t.id);
const EMOJI_OPTIONS = ['✅','📖','🧊','🏃','🧘','💪','🚿','🤲','📿','🧠','🎯','⚡','🌊','🔥','☕','🥗'];

// ============================================================
// MAIN APP
// ============================================================
export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState('alarm');

  // Tasks
  const [taskTemplates, setTaskTemplates] = useState(DEFAULT_TASKS);
  const [showAddTask, setShowAddTask] = useState(false);
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskIcon, setNewTaskIcon] = useState('✅');
  const [newTaskType, setNewTaskType] = useState('manual');
  const [newTaskDefault, setNewTaskDefault] = useState(10);

  // Alarms
  const [alarms, setAlarms] = useState([
    { id: 1, time: '05:00', label: 'Fajr Wake Up', tasks: [{ templateId: 'pushups', count: 10 }], enabled: true }
  ]);
  const [showAlarmModal, setShowAlarmModal] = useState(false);
  const [editAlarmId, setEditAlarmId] = useState(null);
  const [alarmFormTime, setAlarmFormTime] = useState('06:00');
  const [alarmFormLabel, setAlarmFormLabel] = useState('');
  const [alarmFormTasks, setAlarmFormTasks] = useState([]);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [pickerHour, setPickerHour] = useState(6);
  const [pickerMin, setPickerMin] = useState(0);

  // Active alarm
  const [activeAlarm, setActiveAlarm] = useState(null);
  const [activeTaskIdx, setActiveTaskIdx] = useState(0);
  const [taskProgress, setTaskProgress] = useState(0);
  const [detectionMode, setDetectionMode] = useState('manual');
  const [confirmed, setConfirmed] = useState(false);

  // Prayer
  const [loc, setLoc] = useState({ lat: 47.6062, lng: -122.3321 });
  const [prayers, setPrayers] = useState(null);
  const [prayerLog, setPrayerLog] = useState({});
  const [streak, setStreak] = useState(0);
  const [countdown, setCountdown] = useState('');
  const todayKey = new Date().toISOString().slice(0, 10);

  // Focus
  const [blockedApps, setBlockedApps] = useState([
    { name: 'Instagram', icon: '📸', blocked: true },
    { name: 'TikTok', icon: '🎵', blocked: true },
    { name: 'Twitter/X', icon: '🐦', blocked: true },
    { name: 'YouTube', icon: '📺', blocked: false },
    { name: 'Snapchat', icon: '👻', blocked: true },
    { name: 'Reddit', icon: '🔴', blocked: false },
  ]);
  const [appBlockActive, setAppBlockActive] = useState(false);

  // Timer
  const [timerMin, setTimerMin] = useState('5');
  const [timerActive, setTimerActive] = useState(false);
  const [timerLeft, setTimerLeft] = useState(0);

  // Animations
  const pulseAnim = useRef(new Animated.Value(1)).current;

  // ---- ALARM SOUND ----
  const playAlarm = useCallback(async () => {
    try {
      Vibration.vibrate([0, 500, 200, 500], true);
      // Use oscillating vibration as primary alarm since we don't bundle audio files
      // This works reliably on iOS
    } catch (e) { console.warn('Alarm error:', e); }
  }, []);

  const stopAlarm = useCallback(() => {
    Vibration.cancel();
    if (alarmIntervalRef.current) clearInterval(alarmIntervalRef.current);
  }, []);

  // ---- LOAD DATA ----
  useEffect(() => {
    (async () => {
      const [sa, sp, sb, st] = await Promise.all([
        STORE.get('ff-alarms', null),
        STORE.get('ff-prayerLog', {}),
        STORE.get('ff-blockedApps', null),
        STORE.get('ff-taskTemplates', null),
      ]);
      if (sa) setAlarms(sa);
      if (sp && Object.keys(sp).length) setPrayerLog(sp);
      if (sb) setBlockedApps(sb);
      if (st) setTaskTemplates(st);
      setLoaded(true);
    })();
  }, []);

  // ---- SAVE DATA ----
  useEffect(() => { if (loaded) STORE.set('ff-alarms', alarms); }, [alarms, loaded]);
  useEffect(() => { if (loaded) STORE.set('ff-prayerLog', prayerLog); }, [prayerLog, loaded]);
  useEffect(() => { if (loaded) STORE.set('ff-blockedApps', blockedApps); }, [blockedApps, loaded]);
  useEffect(() => { if (loaded) STORE.set('ff-taskTemplates', taskTemplates); }, [taskTemplates, loaded]);

  // ---- LOCATION ----
  useEffect(() => {
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        const l = await Location.getCurrentPositionAsync({});
        setLoc({ lat: l.coords.latitude, lng: l.coords.longitude });
      }
    })();
  }, []);

  // ---- PRAYER CALC ----
  useEffect(() => { setPrayers(calcPrayerTimes(new Date(), loc.lat, loc.lng)); }, [loc]);

  // ---- COUNTDOWN ----
  useEffect(() => {
    if (!prayers) return;
    const tick = () => {
      const n = getNextPrayer(prayers), now = new Date();
      let t = new Date(now); t.setHours(n.time.hours, n.time.minutes, 0, 0);
      if (n.tomorrow) t.setDate(t.getDate() + 1);
      const d = t - now; if (d < 0) return;
      setCountdown(`${Math.floor(d / 3600000)}h ${Math.floor((d % 3600000) / 60000)}m ${Math.floor((d % 60000) / 1000)}s`);
    };
    tick(); const i = setInterval(tick, 1000);
    return () => clearInterval(i);
  }, [prayers]);

  // ---- ALARM CHECKER ----
  useEffect(() => {
    if (activeAlarm) return;
    const check = () => {
      const now = new Date();
      const nowStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      for (const a of alarms) {
        if (a.enabled && a.time === nowStr) { triggerAlarm(a); break; }
      }
    };
    const i = setInterval(check, 5000);
    return () => clearInterval(i);
  }, [alarms, activeAlarm]);

  // ---- TIMER ----
  useEffect(() => {
    if (!timerActive || timerLeft <= 0) return;
    const i = setInterval(() => {
      setTimerLeft(p => {
        if (p <= 1) { setTimerActive(false); playAlarm(); return 0; }
        return p - 1;
      });
    }, 1000);
    return () => clearInterval(i);
  }, [timerActive, timerLeft]);

  // ---- STREAK ----
  useEffect(() => {
    let s = 0; const d = new Date();
    for (let i = 0; i < 365; i++) {
      const k = d.toISOString().slice(0, 10);
      const l = prayerLog[k];
      if (l && Object.values(l).filter(Boolean).length >= 5) { s++; d.setDate(d.getDate() - 1); }
      else if (i > 0) break;
    }
    setStreak(s);
  }, [prayerLog]);

  // ---- APP BLOCK ----
  useEffect(() => {
    if (!prayers) return;
    const tl = prayerLog[todayKey] || {};
    const missed = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].some(p => {
      const now = new Date();
      return (now.getHours() + now.getMinutes() / 60) > prayers[p].decimal + 0.5 && !tl[p];
    });
    setAppBlockActive(missed);
  }, [prayerLog, prayers, todayKey]);

  // ---- MOTION DETECTION ----
  const lastZRef = useRef(null);
  const phaseRef = useRef('up');
  const motionCdRef = useRef(false);

  useEffect(() => {
    if (!activeAlarm || detectionMode !== 'motion') {
      lastZRef.current = null;
      phaseRef.current = 'up';
      return;
    }
    const sub = Accelerometer.addListener(({ z }) => {
      if (!rateOk()) return;
      if (lastZRef.current === null) { lastZRef.current = z; return; }
      const delta = z - lastZRef.current;
      lastZRef.current = z;
      if (phaseRef.current === 'up' && delta < -0.4) {
        phaseRef.current = 'down';
      } else if (phaseRef.current === 'down' && delta > 0.4 && !motionCdRef.current) {
        phaseRef.current = 'up';
        motionCdRef.current = true;
        setTaskProgress(p => {
          const next = p + 1;
          const task = activeAlarm.tasks[activeTaskIdx];
          if (next >= (task?.count || 1)) advanceTask();
          return next;
        });
        Vibration.vibrate(50);
        setTimeout(() => { motionCdRef.current = false; }, 400);
      }
    });
    Accelerometer.setUpdateInterval(100);
    return () => sub.remove();
  }, [activeAlarm, activeTaskIdx, detectionMode]);

  // ---- PULSE ANIMATION ----
  useEffect(() => {
    if (!activeAlarm) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.15, duration: 400, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 400, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [activeAlarm]);

  // ---- FUNCTIONS ----
  const triggerAlarm = (a) => {
    setActiveAlarm(a); setActiveTaskIdx(0); setTaskProgress(0); setConfirmed(false);
    playAlarm();
  };

  const advanceTask = () => {
    if (!activeAlarm) return;
    const nextIdx = activeTaskIdx + 1;
    if (nextIdx >= activeAlarm.tasks.length) {
      stopAlarm(); setActiveAlarm(null); setActiveTaskIdx(0); setTaskProgress(0);
      Vibration.vibrate([0, 100, 100, 100, 100, 100]);
    } else {
      setActiveTaskIdx(nextIdx); setTaskProgress(0); setConfirmed(false);
      Vibration.vibrate(200);
    }
  };

  const manualTap = () => {
    const task = activeAlarm?.tasks[activeTaskIdx];
    if (!task) return;
    const tpl = taskTemplates.find(t => t.id === task.templateId);
    Vibration.vibrate(30);
    if (tpl?.detection === 'confirm') {
      setConfirmed(true); setTimeout(advanceTask, 600); return;
    }
    const next = taskProgress + 1;
    setTaskProgress(next);
    if (next >= task.count) setTimeout(advanceTask, 300);
  };

  const confirmPrayer = (name) => {
    setPrayerLog(prev => ({ ...prev, [todayKey]: { ...(prev[todayKey] || {}), [name]: true } }));
    Vibration.vibrate(100);
  };

  const openAlarmForm = (a = null) => {
    if (a) {
      setEditAlarmId(a.id);
      setAlarmFormTime(a.time);
      setAlarmFormLabel(a.label);
      setAlarmFormTasks([...a.tasks]);
      const [h, m] = a.time.split(':').map(Number);
      setPickerHour(h); setPickerMin(m);
    } else {
      setEditAlarmId(null);
      setAlarmFormTime('06:00');
      setAlarmFormLabel('');
      setAlarmFormTasks([]);
      setPickerHour(6); setPickerMin(0);
    }
    setShowAlarmModal(true);
  };

  const saveAlarm = () => {
    if (!alarmFormTasks.length) return;
    const time = `${String(pickerHour).padStart(2, '0')}:${String(pickerMin).padStart(2, '0')}`;
    if (editAlarmId) {
      setAlarms(p => p.map(a => a.id === editAlarmId
        ? { ...a, time, label: alarmFormLabel || 'Alarm', tasks: alarmFormTasks } : a
      ));
    } else {
      setAlarms(p => [...p, { id: Date.now(), time, label: alarmFormLabel || 'Alarm', tasks: alarmFormTasks, enabled: true }]);
    }
    setShowAlarmModal(false);
  };

  const addTaskTemplate = () => {
    if (!newTaskName.trim()) return;
    const id = newTaskName.toLowerCase().replace(/\s+/g, '_') + '_' + Date.now();
    setTaskTemplates(p => [...p, { id, name: newTaskName.trim(), icon: newTaskIcon, detection: newTaskType, defaultCount: newTaskDefault }]);
    setNewTaskName(''); setNewTaskIcon('✅'); setNewTaskType('manual'); setNewTaskDefault(10);
    setShowAddTask(false);
  };

  // ==============================================================
  // RENDER: ACTIVE ALARM
  // ==============================================================
  if (activeAlarm) {
    const task = activeAlarm.tasks[activeTaskIdx];
    const tpl = taskTemplates.find(t => t.id === task?.templateId) || { name: 'Task', icon: '✅', detection: 'manual' };
    const isConfirm = tpl.detection === 'confirm';
    const target = task?.count || 1;
    const pct = isConfirm ? (confirmed ? 1 : 0) : Math.min(taskProgress / target, 1);
    const remaining = activeAlarm.tasks.length - activeTaskIdx;
    const circumference = 2 * Math.PI * 88;

    return (
      <View style={[s.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <StatusBar style="light" />
        <Animated.Text style={[s.alarmBell, { transform: [{ scale: pulseAnim }] }]}>🔔</Animated.Text>
        <Text style={s.alarmTitle}>ALARM RINGING</Text>
        <Text style={s.alarmSubtitle}>{activeAlarm.label} — Task {activeTaskIdx + 1}/{activeAlarm.tasks.length}</Text>

        {/* Progress Ring */}
        <View style={s.ringContainer}>
          <View style={s.ringCenter}>
            <Text style={{ fontSize: 44 }}>{tpl.icon}</Text>
            {isConfirm ? (
              <Text style={{ fontSize: 14, color: confirmed ? C.accent : C.t2, marginTop: 4 }}>
                {confirmed ? 'DONE ✓' : 'CONFIRM'}
              </Text>
            ) : (
              <>
                <Text style={s.ringCount}>{taskProgress}</Text>
                <Text style={s.ringTarget}>/ {target}</Text>
              </>
            )}
          </View>
        </View>

        <Text style={s.taskName}>{tpl.name}</Text>
        <Text style={s.taskRemaining}>
          {remaining > 1 ? `${remaining - 1} more task${remaining > 2 ? 's' : ''} after this` : 'Last task!'}
        </Text>

        {/* Detection toggle */}
        {tpl.detection === 'both' && (
          <View style={s.modeRow}>
            {['manual', 'motion'].map(m => (
              <TouchableOpacity key={m} onPress={() => setDetectionMode(m)}
                style={[s.modeBtn, detectionMode === m && s.modeBtnActive]}>
                <Text style={[s.modeBtnText, detectionMode === m && s.modeBtnTextActive]}>
                  {m.toUpperCase()}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Tap button */}
        {(tpl.detection === 'confirm' || tpl.detection === 'manual' || (tpl.detection === 'both' && detectionMode === 'manual')) && (
          <TouchableOpacity onPress={manualTap} activeOpacity={0.8}
            style={[s.tapBtn, isConfirm && { backgroundColor: C.gold }]}>
            <Text style={s.tapBtnText}>{isConfirm ? 'YES\nI DID IT' : 'TAP'}</Text>
          </TouchableOpacity>
        )}

        {tpl.detection === 'both' && detectionMode === 'motion' && (
          <View style={s.motionCard}>
            <Text style={{ color: C.accent, fontSize: 14, fontWeight: '700' }}>📱 MOTION ACTIVE</Text>
            <Text style={{ color: C.t3, fontSize: 12, marginTop: 6, textAlign: 'center' }}>
              Place phone face-down.{'\n'}Your movement is being tracked.
            </Text>
          </View>
        )}

        <Text style={s.noSnooze}>CAN'T SNOOZE 😤</Text>
      </View>
    );
  }

  // ==============================================================
  // RENDER: TABS
  // ==============================================================
  const renderAlarms = () => (
    <ScrollView showsVerticalScrollIndicator={false}>
      {/* Timer */}
      <View style={s.card}>
        <Text style={s.sectionLabel}>⏱  QUICK TIMER</Text>
        {timerActive ? (
          <View style={{ alignItems: 'center' }}>
            <Text style={s.timerDisplay}>
              {Math.floor(timerLeft / 60)}:{String(timerLeft % 60).padStart(2, '0')}
            </Text>
            <TouchableOpacity onPress={() => { stopAlarm(); setTimerActive(false); setTimerLeft(0); }}
              style={[s.btn, { backgroundColor: C.danger, paddingHorizontal: 40 }]}>
              <Text style={s.btnTextDark}>STOP</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={s.timerRow}>
            <TextInput value={timerMin} onChangeText={setTimerMin}
              keyboardType="number-pad" style={[s.input, { flex: 1, textAlign: 'center', fontSize: 20 }]}/>
            <Text style={{ color: C.t3, fontSize: 14 }}>min</Text>
            <TouchableOpacity onPress={() => { setTimerLeft(parseInt(timerMin || '0') * 60); setTimerActive(true); }}
              style={[s.btn, { backgroundColor: C.accent }]}>
              <Text style={s.btnTextDark}>START</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Alarms header */}
      <View style={s.sectionRow}>
        <Text style={s.sectionLabel}>🔔  MY ALARMS</Text>
        <TouchableOpacity onPress={() => openAlarmForm()} style={[s.btn, { backgroundColor: C.accent }]}>
          <Text style={s.btnTextDark}>+ NEW</Text>
        </TouchableOpacity>
      </View>

      {alarms.map(a => {
        const taskDesc = a.tasks.map(t => {
          const tpl = taskTemplates.find(x => x.id === t.templateId);
          return `${tpl?.icon || '✅'} ${t.count}× ${tpl?.name || t.templateId}`;
        }).join('  ');
        return (
          <TouchableOpacity key={a.id} onPress={() => openAlarmForm(a)} activeOpacity={0.7}
            style={[s.card, a.enabled && { borderColor: C.accent + '33' }]}>
            <View style={s.alarmRow}>
              <View style={{ flex: 1 }}>
                <Text style={[s.alarmTime, !a.enabled && { color: C.t3 }]}>{a.time}</Text>
                <Text style={s.alarmLabel}>{a.label}</Text>
                <Text style={s.alarmTasks} numberOfLines={2}>{taskDesc}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TouchableOpacity onPress={() => setAlarms(p => p.map(x => x.id === a.id ? { ...x, enabled: !x.enabled } : x))}
                  style={[s.toggle, a.enabled && s.toggleActive]}>
                  <View style={[s.toggleThumb, a.enabled && s.toggleThumbActive]}/>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setAlarms(p => p.filter(x => x.id !== a.id))}>
                  <Text style={{ color: C.danger, fontSize: 22 }}>×</Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableOpacity>
        );
      })}

      {/* Test button */}
      <TouchableOpacity onPress={() => {
        const test = alarms[0] || { id: 0, label: 'Test', tasks: [{ templateId: 'pushups', count: 3 }] };
        triggerAlarm({ ...test, label: test.label + ' (TEST)' });
      }} style={s.testBtn}>
        <Text style={{ color: C.t3, fontSize: 13 }}>🧪 Test Alarm (try it now)</Text>
      </TouchableOpacity>

      <View style={{ height: 100 }}/>
    </ScrollView>
  );

  const renderTasks = () => (
    <ScrollView showsVerticalScrollIndicator={false}>
      <View style={s.sectionRow}>
        <Text style={s.sectionLabel}>📋  TASK LIBRARY</Text>
        <TouchableOpacity onPress={() => setShowAddTask(true)} style={[s.btn, { backgroundColor: C.accent }]}>
          <Text style={s.btnTextDark}>+ CREATE</Text>
        </TouchableOpacity>
      </View>
      <Text style={s.helpText}>Create any custom task and assign it to your alarms.</Text>

      {taskTemplates.map(tpl => (
        <View key={tpl.id} style={s.card}>
          <View style={s.alarmRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              <Text style={{ fontSize: 28 }}>{tpl.icon}</Text>
              <View>
                <Text style={{ color: C.t1, fontWeight: '700', fontSize: 15 }}>{tpl.name}</Text>
                <Text style={{ color: C.t3, fontSize: 11, marginTop: 2 }}>
                  {tpl.detection === 'confirm' ? 'Confirm' : tpl.detection === 'both' ? 'Motion + Manual' : 'Manual'} — Default: {tpl.defaultCount}
                </Text>
              </View>
            </View>
            {!BUILTIN_IDS.includes(tpl.id) && (
              <TouchableOpacity onPress={() => setTaskTemplates(p => p.filter(t => t.id !== tpl.id))}
                style={[s.btn, { backgroundColor: C.dangerDim }]}>
                <Text style={{ color: C.danger, fontSize: 12, fontWeight: '700' }}>Delete</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ))}
      <View style={{ height: 100 }}/>
    </ScrollView>
  );

  const renderPrayer = () => {
    if (!prayers) return <View style={s.center}><Text style={{ color: C.t3 }}>Calculating...</Text></View>;
    const next = getNextPrayer(prayers);
    const tl = prayerLog[todayKey] || {};
    const done = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].filter(p => tl[p]).length;
    return (
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={s.nextPrayerCard}>
          <Text style={s.npLabel}>NEXT PRAYER {next.tomorrow ? '(TOMORROW)' : ''}</Text>
          <Text style={s.npName}>{PICONS[next.name]} {PNAMES[next.name]}</Text>
          <Text style={s.npTime}>{fmtTime(next.time)}</Text>
          <Text style={s.npCountdown}>⏱ {countdown}</Text>
        </View>

        <View style={s.statsRow}>
          <View style={[s.card, s.statCard]}>
            <Text style={[s.statNum, { color: C.gold }]}>🔥 {streak}</Text>
            <Text style={s.statLabel}>DAY STREAK</Text>
          </View>
          <View style={[s.card, s.statCard]}>
            <Text style={[s.statNum, { color: C.accent }]}>{done}/5</Text>
            <Text style={s.statLabel}>TODAY</Text>
          </View>
        </View>

        {['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map(n => {
          const d = tl[n]; const pt = prayers[n];
          const isPast = (new Date().getHours() + new Date().getMinutes() / 60) > pt.decimal + 0.5;
          return (
            <View key={n} style={[s.card, d && { borderColor: C.accent + '33' }, isPast && !d && { borderColor: C.danger + '33' }]}>
              <View style={s.alarmRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Text style={{ fontSize: 26 }}>{PICONS[n]}</Text>
                  <View>
                    <Text style={{ fontWeight: '700', color: d ? C.accent : C.t1 }}>{PNAMES[n]}</Text>
                    <Text style={{ fontSize: 12, color: C.t3 }}>{fmtTime(pt)}</Text>
                  </View>
                </View>
                {d ? (
                  <View style={s.checkCircle}><Text style={{ color: C.accent, fontSize: 16 }}>✓</Text></View>
                ) : (
                  <TouchableOpacity onPress={() => confirmPrayer(n)}
                    style={[s.btn, { backgroundColor: isPast ? C.danger : C.accent }]}>
                    <Text style={[s.btnTextDark, isPast && { color: '#fff' }]}>I PRAYED</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}
        <Text style={s.isnaLabel}>ISNA — {loc.lat.toFixed(2)}°N {Math.abs(loc.lng).toFixed(2)}°W</Text>
        <View style={{ height: 100 }}/>
      </ScrollView>
    );
  };

  const renderFocus = () => {
    const tl = prayerLog[todayKey] || {};
    const done = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].filter(p => tl[p]).length;
    const allDone = done >= 5;
    return (
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={[s.nextPrayerCard, appBlockActive && { backgroundColor: '#3b0a0a' }]}>
          <Text style={{ fontSize: 42, marginBottom: 8 }}>{appBlockActive ? '🚫' : allDone ? '✅' : '⏳'}</Text>
          <Text style={{ fontSize: 18, fontWeight: '900', color: C.t1 }}>
            {appBlockActive ? 'APPS SHOULD BE BLOCKED' : allDone ? 'ALL PRAYERS DONE' : 'PRAYERS PENDING'}
          </Text>
          <Text style={{ fontSize: 12, color: appBlockActive ? '#fca5a5' : '#a7f3d0', marginTop: 4 }}>
            {appBlockActive ? 'Complete missed prayers to unblock' : allDone ? 'Great job!' : `${done}/5 confirmed`}
          </Text>
        </View>

        <View style={s.card}>
          <Text style={[s.sectionLabel, { marginBottom: 12 }]}>🔒  iOS SETUP GUIDE</Text>
          {[
            { n: '1', t: 'Settings → Screen Time → App Limits', c: C.accent },
            { n: '2', t: 'Add limits for apps below (1 min/day)', c: C.accent },
            { n: '3', t: 'Have a trusted friend set Screen Time passcode', c: C.gold },
            { n: '4', t: 'They share passcode only after all prayers confirmed', c: C.gold },
          ].map(x => (
            <View key={x.n} style={s.stepRow}>
              <View style={[s.stepCircle, { backgroundColor: x.c + '22' }]}>
                <Text style={[s.stepNum, { color: x.c }]}>{x.n}</Text>
              </View>
              <Text style={s.stepText}>{x.t}</Text>
            </View>
          ))}
        </View>

        <Text style={[s.sectionLabel, { marginTop: 14, marginBottom: 8 }]}>TRACKED APPS</Text>
        {blockedApps.map((app, i) => (
          <View key={i} style={[s.card, app.blocked && { borderColor: C.danger + '22' }]}>
            <View style={s.alarmRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Text style={{ fontSize: 24 }}>{app.icon}</Text>
                <Text style={{ fontWeight: '600', color: C.t1 }}>{app.name}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setBlockedApps(p => p.map((a, j) => j === i ? { ...a, blocked: !a.blocked } : a))}
                style={[s.toggle, app.blocked && { backgroundColor: C.danger }]}>
                <View style={[s.toggleThumb, app.blocked && s.toggleThumbActive]}/>
              </TouchableOpacity>
            </View>
          </View>
        ))}
        <View style={{ height: 100 }}/>
      </ScrollView>
    );
  };

  // ==============================================================
  // MODALS
  // ==============================================================
  const alarmModal = (
    <Modal visible={showAlarmModal} animationType="slide" transparent>
      <View style={s.modalOverlay}>
        <View style={s.modalSheet}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{editAlarmId ? 'EDIT ALARM' : 'NEW ALARM'}</Text>
              <TouchableOpacity onPress={() => setShowAlarmModal(false)}>
                <Text style={{ color: C.t3, fontSize: 28 }}>×</Text>
              </TouchableOpacity>
            </View>

            {/* Time picker */}
            <Text style={[s.sectionLabel, { marginBottom: 8 }]}>TIME</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16 }}>
              <TouchableOpacity onPress={() => setPickerHour(h => (h + 23) % 24)} style={s.pickerArrow}>
                <Text style={s.pickerArrowText}>▲</Text>
              </TouchableOpacity>
              <View style={s.pickerDisplay}>
                <Text style={s.pickerNum}>{String(pickerHour).padStart(2, '0')}</Text>
              </View>
              <TouchableOpacity onPress={() => setPickerHour(h => (h + 1) % 24)} style={s.pickerArrow}>
                <Text style={s.pickerArrowText}>▼</Text>
              </TouchableOpacity>

              <Text style={{ color: C.t1, fontSize: 28, fontWeight: '900' }}>:</Text>

              <TouchableOpacity onPress={() => setPickerMin(m => (m + 55) % 60)} style={s.pickerArrow}>
                <Text style={s.pickerArrowText}>▲</Text>
              </TouchableOpacity>
              <View style={s.pickerDisplay}>
                <Text style={s.pickerNum}>{String(pickerMin).padStart(2, '0')}</Text>
              </View>
              <TouchableOpacity onPress={() => setPickerMin(m => (m + 5) % 60)} style={s.pickerArrow}>
                <Text style={s.pickerArrowText}>▼</Text>
              </TouchableOpacity>
            </View>

            <TextInput placeholder="Label (e.g. Fajr Wake Up)" placeholderTextColor={C.t3}
              value={alarmFormLabel} onChangeText={setAlarmFormLabel} style={[s.input, { marginBottom: 16 }]}/>

            <Text style={[s.sectionLabel, { marginBottom: 8 }]}>TASKS TO COMPLETE ({alarmFormTasks.length})</Text>
            {alarmFormTasks.map((t, i) => {
              const tpl = taskTemplates.find(x => x.id === t.templateId);
              return (
                <View key={i} style={s.taskRow}>
                  <Text style={{ fontSize: 22 }}>{tpl?.icon || '✅'}</Text>
                  <Text style={{ flex: 1, color: C.t1, fontWeight: '600' }}>{tpl?.name || t.templateId}</Text>
                  {tpl?.detection !== 'confirm' && (
                    <TextInput value={String(t.count)} keyboardType="number-pad"
                      onChangeText={v => {
                        const n = parseInt(v) || 1;
                        setAlarmFormTasks(p => p.map((x, j) => j === i ? { ...x, count: n } : x));
                      }}
                      style={[s.input, { width: 55, textAlign: 'center', padding: 6 }]}/>
                  )}
                  <TouchableOpacity onPress={() => setAlarmFormTasks(p => p.filter((_, j) => j !== i))}>
                    <Text style={{ color: C.danger, fontSize: 20 }}>×</Text>
                  </TouchableOpacity>
                </View>
              );
            })}

            <Text style={[s.sectionLabel, { marginTop: 16, marginBottom: 8 }]}>ADD A TASK</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {taskTemplates.map(tpl => (
                <TouchableOpacity key={tpl.id}
                  onPress={() => setAlarmFormTasks(p => [...p, { templateId: tpl.id, count: tpl.defaultCount }])}
                  style={s.taskChip}>
                  <Text style={{ fontSize: 14 }}>{tpl.icon}</Text>
                  <Text style={{ color: C.t1, fontSize: 12 }}>{tpl.name}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity onPress={saveAlarm} disabled={!alarmFormTasks.length}
              style={[s.btn, {
                backgroundColor: alarmFormTasks.length ? C.accent : C.cardB,
                width: '100%', paddingVertical: 16, marginTop: 24, alignItems: 'center',
              }]}>
              <Text style={[s.btnTextDark, !alarmFormTasks.length && { color: C.t3 }]}>
                {alarmFormTasks.length ? (editAlarmId ? 'UPDATE ALARM' : 'CREATE ALARM') : 'Add at least 1 task'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  const taskModal = (
    <Modal visible={showAddTask} animationType="slide" transparent>
      <View style={s.modalOverlay}>
        <View style={s.modalSheet}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={s.modalHeader}>
              <Text style={[s.modalTitle, { color: C.gold }]}>CREATE CUSTOM TASK</Text>
              <TouchableOpacity onPress={() => setShowAddTask(false)}>
                <Text style={{ color: C.t3, fontSize: 28 }}>×</Text>
              </TouchableOpacity>
            </View>

            <Text style={[s.sectionLabel, { marginBottom: 6 }]}>TASK NAME</Text>
            <TextInput placeholder="e.g. Read Quran, Cold Shower..." placeholderTextColor={C.t3}
              value={newTaskName} onChangeText={setNewTaskName} style={[s.input, { marginBottom: 14 }]}/>

            <Text style={[s.sectionLabel, { marginBottom: 6 }]}>EMOJI ICON</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
              {EMOJI_OPTIONS.map(em => (
                <TouchableOpacity key={em} onPress={() => setNewTaskIcon(em)}
                  style={[s.emojiBtn, newTaskIcon === em && { borderColor: C.accent, backgroundColor: C.accentDim }]}>
                  <Text style={{ fontSize: 20 }}>{em}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[s.sectionLabel, { marginBottom: 6 }]}>DETECTION TYPE</Text>
            {[
              { v: 'confirm', l: 'Confirm (Yes/No)', d: 'Tap to confirm you did it' },
              { v: 'manual', l: 'Manual Count', d: 'Tap to count each rep' },
              { v: 'both', l: 'Motion + Manual', d: 'Accelerometer or tap' },
            ].map(o => (
              <TouchableOpacity key={o.v} onPress={() => setNewTaskType(o.v)}
                style={[s.detectionBtn, newTaskType === o.v && { borderColor: C.accent, backgroundColor: C.accentDim }]}>
                <Text style={[s.detectionLabel, newTaskType === o.v && { color: C.accent }]}>{o.l}</Text>
                <Text style={{ color: C.t3, fontSize: 11, marginTop: 2 }}>{o.d}</Text>
              </TouchableOpacity>
            ))}

            {newTaskType !== 'confirm' && (
              <>
                <Text style={[s.sectionLabel, { marginTop: 14, marginBottom: 6 }]}>DEFAULT COUNT</Text>
                <TextInput value={String(newTaskDefault)} keyboardType="number-pad"
                  onChangeText={v => setNewTaskDefault(parseInt(v) || 1)}
                  style={[s.input, { width: 100, marginBottom: 14 }]}/>
              </>
            )}

            <TouchableOpacity onPress={addTaskTemplate} disabled={!newTaskName.trim()}
              style={[s.btn, {
                backgroundColor: newTaskName.trim() ? C.gold : C.cardB,
                width: '100%', paddingVertical: 16, marginTop: 12, alignItems: 'center',
              }]}>
              <Text style={[s.btnTextDark, !newTaskName.trim() && { color: C.t3 }]}>CREATE TASK</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  // ==============================================================
  // MAIN LAYOUT
  // ==============================================================
  const tabs = [
    { id: 'alarm', icon: '🔔', label: 'Alarms' },
    { id: 'tasks', icon: '📋', label: 'Tasks' },
    { id: 'prayer', icon: '🕌', label: 'Salah' },
    { id: 'block', icon: '🛡️', label: 'Focus' },
  ];

  return (
    <View style={s.container}>
      <StatusBar style="light" />

      {/* Header */}
      <View style={s.header}>
        <View>
          <Text style={s.logo}>FAJR FORCE</Text>
          <Text style={s.tagline}>WAKE UP · PRAY UP · LEVEL UP</Text>
        </View>
        <View style={s.streakBadge}>
          <Text style={{ fontSize: 14 }}>🔥</Text>
          <Text style={s.streakNum}>{streak}</Text>
        </View>
      </View>

      {/* Content */}
      <View style={{ flex: 1, paddingHorizontal: 20 }}>
        {tab === 'alarm' && renderAlarms()}
        {tab === 'tasks' && renderTasks()}
        {tab === 'prayer' && renderPrayer()}
        {tab === 'block' && renderFocus()}
      </View>

      {/* Bottom Nav */}
      <View style={s.nav}>
        {tabs.map(t => (
          <TouchableOpacity key={t.id} onPress={() => setTab(t.id)} style={s.navItem}>
            <Text style={{ fontSize: 20, opacity: tab === t.id ? 1 : 0.4 }}>{t.icon}</Text>
            <Text style={[s.navLabel, tab === t.id && { color: C.accent, fontWeight: '800' }]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {alarmModal}
      {taskModal}
    </View>
  );
}

// ==============================================================
// STYLES
// ==============================================================
const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === 'ios' ? 50 : 30 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  // Header
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 8 },
  logo: { fontSize: 20, fontWeight: '900', letterSpacing: 4, color: C.accent },
  tagline: { fontSize: 9, color: C.t3, letterSpacing: 3, marginTop: 2 },
  streakBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.card, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 5, borderWidth: 1, borderColor: C.gold + '22' },
  streakNum: { fontSize: 16, fontWeight: '900', color: C.gold },

  // Cards
  card: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.cardB, padding: 16, marginBottom: 10 },
  sectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 2, color: C.t3, textTransform: 'uppercase' },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, marginBottom: 10 },
  helpText: { fontSize: 12, color: C.t3, marginBottom: 16, lineHeight: 18 },

  // Buttons
  btn: { borderRadius: 12, paddingHorizontal: 18, paddingVertical: 8 },
  btnTextDark: { color: C.bg, fontSize: 13, fontWeight: '700' },

  // Inputs
  input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.cardB, borderRadius: 10, padding: 12, color: C.t1, fontSize: 15 },

  // Alarm items
  alarmRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  alarmTime: { fontSize: 30, fontWeight: '900', color: C.t1 },
  alarmLabel: { fontSize: 12, color: C.t3, marginTop: 2 },
  alarmTasks: { fontSize: 11, color: C.t2, marginTop: 4, lineHeight: 16 },

  // Toggle
  toggle: { width: 48, height: 28, borderRadius: 14, backgroundColor: C.t3, justifyContent: 'center' },
  toggleActive: { backgroundColor: C.accent },
  toggleThumb: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', marginLeft: 3 },
  toggleThumbActive: { marginLeft: 23 },

  // Timer
  timerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  timerDisplay: { fontSize: 48, fontWeight: '900', color: C.accent, marginVertical: 8, fontVariant: ['tabular-nums'] },

  // Test btn
  testBtn: { borderWidth: 1, borderStyle: 'dashed', borderColor: C.cardB, borderRadius: 12, padding: 12, alignItems: 'center', marginTop: 12 },

  // Prayer
  nextPrayerCard: { backgroundColor: '#005a47', borderRadius: 20, padding: 24, marginBottom: 14, alignItems: 'center' },
  npLabel: { fontSize: 10, letterSpacing: 3, color: '#6ee7b7', textTransform: 'uppercase', marginBottom: 6 },
  npName: { fontSize: 34, fontWeight: '900', color: C.t1, marginBottom: 2 },
  npTime: { fontSize: 22, fontWeight: '600', color: '#a7f3d0' },
  npCountdown: { fontSize: 13, color: '#6ee7b7', marginTop: 8 },
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  statCard: { flex: 1, alignItems: 'center' },
  statNum: { fontSize: 28, fontWeight: '900' },
  statLabel: { fontSize: 10, color: C.t3, letterSpacing: 1, marginTop: 2 },
  checkCircle: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.accentDim, justifyContent: 'center', alignItems: 'center' },
  isnaLabel: { fontSize: 10, color: C.t3, textAlign: 'center', marginTop: 10, letterSpacing: 1 },

  // Focus
  stepRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginBottom: 10 },
  stepCircle: { width: 26, height: 26, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  stepNum: { fontSize: 12, fontWeight: '800' },
  stepText: { fontSize: 13, color: C.t2, flex: 1, lineHeight: 20 },

  // Nav
  nav: { flexDirection: 'row', backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.cardB, paddingTop: 8, paddingBottom: Platform.OS === 'ios' ? 28 : 12 },
  navItem: { flex: 1, alignItems: 'center', gap: 3 },
  navLabel: { fontSize: 9, letterSpacing: 1, color: C.t3 },

  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: C.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 16, fontWeight: '800', color: C.accent, letterSpacing: 1 },

  // Alarm form
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, backgroundColor: C.bg, borderRadius: 12, marginBottom: 6, borderWidth: 1, borderColor: C.cardB },
  taskChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.bg, borderRadius: 10, borderWidth: 1, borderColor: C.cardB },

  // Task creation
  emojiBtn: { width: 42, height: 42, borderRadius: 10, justifyContent: 'center', alignItems: 'center', backgroundColor: C.bg, borderWidth: 2, borderColor: C.cardB },
  detectionBtn: { padding: 12, backgroundColor: C.bg, borderRadius: 12, borderWidth: 1, borderColor: C.cardB, marginBottom: 8 },
  detectionLabel: { fontWeight: '700', color: C.t2, fontSize: 13 },

  // Active alarm
  alarmBell: { fontSize: 56, marginBottom: 12 },
  alarmTitle: { fontSize: 13, letterSpacing: 4, color: C.danger, fontWeight: '800', marginBottom: 4 },
  alarmSubtitle: { color: C.t3, fontSize: 13, marginBottom: 32 },
  ringContainer: { width: 200, height: 200, justifyContent: 'center', alignItems: 'center', marginBottom: 20, borderRadius: 100, borderWidth: 6, borderColor: C.accent + '44' },
  ringCenter: { alignItems: 'center' },
  ringCount: { fontSize: 36, fontWeight: '900', color: C.accent },
  ringTarget: { fontSize: 12, color: C.t3 },
  taskName: { fontSize: 16, fontWeight: '700', color: C.t1, marginBottom: 6 },
  taskRemaining: { fontSize: 12, color: C.t3, marginBottom: 24 },
  modeRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  modeBtn: { paddingHorizontal: 22, paddingVertical: 8, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.cardB },
  modeBtnActive: { backgroundColor: C.accent, borderColor: C.accent },
  modeBtnText: { fontSize: 12, fontWeight: '700', color: C.t2, letterSpacing: 1 },
  modeBtnTextActive: { color: C.bg },
  tapBtn: { width: 160, height: 160, borderRadius: 80, backgroundColor: C.accent, justifyContent: 'center', alignItems: 'center', shadowColor: C.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 20 },
  tapBtnText: { color: C.bg, fontSize: 16, fontWeight: '900', textAlign: 'center', letterSpacing: 1 },
  motionCard: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.cardB, padding: 20, alignItems: 'center', marginTop: 8 },
  noSnooze: { color: C.t3, fontSize: 11, marginTop: 32, letterSpacing: 1, borderWidth: 1, borderColor: C.cardB, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 8 },

  // Time picker
  pickerArrow: { padding: 8 },
  pickerArrowText: { color: C.accent, fontSize: 16 },
  pickerDisplay: { backgroundColor: C.bg, borderRadius: 12, borderWidth: 1, borderColor: C.cardB, paddingHorizontal: 16, paddingVertical: 10 },
  pickerNum: { fontSize: 28, fontWeight: '900', color: C.t1, fontVariant: ['tabular-nums'] },
});
