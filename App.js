// YTMDesktop phone remote (Expo). Connects directly to the companion server on the PC.
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const APP_ID = 'phone-remote';
const COLORS = {
  background: '#0B0B0D',
  surface: '#171719',
  muted: '#77777D',
  text: '#F6F4F4',
  red: '#FF3347',
};

async function req(url, opts = {}, timeoutMs = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

const jsonPost = (o) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(o),
});

export default function App() {
  const [screen, setScreen] = useState('loading');
  const [ip, setIp] = useState('');
  const [port, setPort] = useState('9863');
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [i, p, t] = await Promise.all(['ip', 'port', 'token'].map((k) => AsyncStorage.getItem(k)));
      if (i) setIp(i);
      if (p) setPort(p);
      if (t) setToken(t);
      setScreen(i && t ? 'player' : 'login');
    })();
  }, []);

  const host = ip.trim();
  const pt = port.trim() || '9863';
  const root = 'http://' + host + ':' + pt;
  const api = root + '/api/v1';

  const connect = async () => {
    setBusy(true);
    setMsg('');
    try {
      if (!host) throw new Error('Enter the PC local IP');
      await AsyncStorage.multiSet([['ip', host], ['port', pt]]);
      try {
        await req(root + '/metadata');
      } catch (e) {
        throw new Error('Cannot reach ' + host + ':' + pt);
      }
      let tk = token;
      if (tk) {
        const r = await req(api + '/state', { headers: { Authorization: tk } });
        if (r.status === 401) tk = '';
      }
      if (!tk) {
        setMsg('Requesting pairing code...');
        const body = { appId: APP_ID, appName: 'Phone Remote', appVersion: '1.0.0' };
        const { code } = await (await req(api + '/auth/requestcode', jsonPost(body))).json();
        setMsg('Approve code ' + code + ' in YTMDesktop (companion authorization must be on)');
        const d = await (await req(api + '/auth/request', jsonPost({ appId: APP_ID, code }), 60000)).json();
        if (!d.token) throw new Error('Pairing failed: ' + JSON.stringify(d));
        tk = d.token;
        await AsyncStorage.setItem('token', tk);
        setToken(tk);
      }
      setMsg('');
      setScreen('player');
    } catch (e) {
      setMsg(e.name === 'AbortError' ? 'Timed out' : e.message);
    } finally {
      setBusy(false);
    }
  };

  const forget = async () => {
    await AsyncStorage.removeItem('token');
    setToken('');
    setMsg('Pairing removed');
  };

  if (screen === 'loading') {
    return <SafeAreaView style={st.root} />;
  }

  if (screen === 'player') {
    return (
      <Player
        api={api}
        token={token}
        onSettings={() => setScreen('login')}
        onUnauthorized={async () => {
          await AsyncStorage.removeItem('token');
          setToken('');
          setMsg('Not authorized, connect again');
          setScreen('login');
        }}
      />
    );
  }

  return (
    <SafeAreaView style={st.root}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.background} />
      <ScrollView contentContainerStyle={st.loginPage} keyboardShouldPersistTaps="handled">
        <Brand />
        <View style={st.loginIntro}>
          <Text style={st.kicker}>YOUR DESKTOP, IN YOUR POCKET</Text>
          <Text style={st.loginTitle}>Your music.{'\n'}Your way.</Text>
          <Text style={st.loginDescription}>
            Connect to YT Music Desktop and control what’s playing, from anywhere in your room.
          </Text>
        </View>

        <View style={st.connectCard}>
          <View style={st.cardHeading}>
            <View>
              <Text style={st.cardTitle}>Connect your desktop</Text>
              <Text style={st.cardSubtitle}>Both devices should be on the same Wi-Fi</Text>
            </View>
            <View style={st.wifiIcon}>
              <Text style={st.wifiIconText}>⌁</Text>
            </View>
          </View>

          <Text style={st.label}>PC LOCAL IP ADDRESS</Text>
          <TextInput
            style={st.input}
            value={ip}
            onChangeText={setIp}
            placeholder="192.168.1.10"
            placeholderTextColor={COLORS.muted}
            keyboardType="numbers-and-punctuation"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Text style={st.label}>PORT</Text>
          <TextInput
            style={st.input}
            value={port}
            onChangeText={setPort}
            placeholder="9863"
            placeholderTextColor={COLORS.muted}
            keyboardType="number-pad"
          />

          <ActionButton
            label={busy ? 'Connecting…' : 'Connect to desktop'}
            icon="→"
            onPress={busy ? undefined : connect}
          />
          {!!token && (
            <Pressable style={st.forgetButton} onPress={forget}>
              <Text style={st.forgetText}>Forget this device</Text>
            </Pressable>
          )}
          {!!msg && (
            <View style={st.messageBox}>
              <View style={st.messageDot} />
              <Text style={st.messageText}>{msg}</Text>
            </View>
          )}
        </View>

        <Text style={st.privacyNote}>🔒  Your connection stays on your local network</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Brand() {
  return (
    <View style={st.brand}>
      <View style={st.brandMark}>
        <Text style={st.brandNote}>♫</Text>
      </View>
      <Text style={st.brandName}>MUSIC REMOTE</Text>
    </View>
  );
}

function Player({ api, token, onSettings, onUnauthorized }) {
  const [s, setS] = useState(null);
  const [msg, setMsg] = useState('');

  const call = (path, method = 'GET', body) =>
    req(api + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: token },
      body: body ? JSON.stringify(body) : undefined,
    });

  const cmd = (command, data) =>
    call('/command', 'POST', data === undefined ? { command } : { command, data }).catch((e) => setMsg(e.message));

  useEffect(() => {
    let stop = false;
    let timer;
    const tick = async () => {
      let delay = 3000;
      try {
        const r = await call('/state');
        if (r.status === 401) return onUnauthorized();
        if (r.status === 429) {
          delay = (parseInt(r.headers.get('retry-after'), 10) || 10) * 1000;
          setMsg('Rate limited, retrying in ' + delay / 1000 + 's');
        } else {
          setS(await r.json());
          setMsg('');
        }
      } catch (e) {
        delay = 5000;
        setMsg('Offline: ' + e.message);
      }
      if (!stop) timer = setTimeout(tick, delay);
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [api, token]);

  const items = (s && s.player && s.player.queue && s.player.queue.items) || [];
  const cur = s && s.player && s.player.queue ? s.player.queue.selectedItemIndex : -1;
  const title = (s && s.video && s.video.title) || 'Nothing playing';
  const author = (s && s.video && s.video.author) || 'Choose a track on your desktop';

  return (
    <SafeAreaView style={st.root}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.background} />
      <ScrollView contentContainerStyle={st.playerPage}>
        <View style={st.playerHeader}>
          <Brand />
          <Pressable style={st.settingsButton} onPress={onSettings} accessibilityLabel="Connection settings">
            <Text style={st.settingsGlyph}>⚙</Text>
          </Pressable>
        </View>

        <View style={st.liveStatus}>
          <View style={st.liveDot} />
          <Text style={st.liveText}>CONNECTED TO DESKTOP</Text>
        </View>

        <Text style={st.nowPlayingLabel}>NOW PLAYING</Text>
        <Artwork />

        <View style={st.trackInfo}>
          <View style={st.trackCopy}>
            <Text style={st.trackTitle} numberOfLines={2}>{title}</Text>
            <Text style={st.trackArtist} numberOfLines={1}>{author}</Text>
          </View>
          <View style={st.trackBadge}>
            <Text style={st.trackBadgeText}>♫</Text>
          </View>
        </View>

        {!!msg && (
          <View style={st.playerMessage}>
            <View style={st.messageDot} />
            <Text style={st.messageText}>{msg}</Text>
          </View>
        )}

        <View style={st.controls}>
          <ControlButton label="⏮" onPress={() => cmd('previous')} />
          <Pressable
            style={({ pressed }) => [st.playButton, pressed && st.pressed]}
            onPress={() => cmd('playPause')}
            accessibilityLabel="Play or pause"
          >
            <Text style={st.playGlyph}>⏯</Text>
          </Pressable>
          <ControlButton label="⏭" onPress={() => cmd('next')} />
        </View>
        <View style={st.volumeControls}>
          <Pressable style={st.volumeButton} onPress={() => cmd('volumeDown')}>
            <Text style={st.volumeText}>−  VOLUME</Text>
          </Pressable>
          <View style={st.volumeDivider} />
          <Pressable style={st.volumeButton} onPress={() => cmd('volumeUp')}>
            <Text style={st.volumeText}>VOLUME  ＋</Text>
          </Pressable>
        </View>

        <View style={st.queueHeading}>
          <View>
            <Text style={st.queueTitle}>Up next</Text>
            <Text style={st.queueSubtitle}>From your desktop queue</Text>
          </View>
          <View style={st.queueCount}>
            <Text style={st.queueCountText}>{items.length}</Text>
          </View>
        </View>

        {items.length > 0 ? items.map((item, index) => {
          const selected = index === cur;
          return (
            <Pressable
              key={String(index)}
              style={[st.queueItem, selected && st.queueItemSelected]}
              onPress={() => cmd('playQueueIndex', index)}
            >
              <View style={[st.queueNumber, selected && st.queueNumberSelected]}>
                <Text style={[st.queueNumberText, selected && st.queueSelectedText]}>
                  {selected ? '♫' : String(index + 1).padStart(2, '0')}
                </Text>
              </View>
              <View style={st.queueCopy}>
                <Text style={[st.queueTrackTitle, selected && st.queueSelectedText]} numberOfLines={1}>
                  {item.title || 'Unknown track'}
                </Text>
                <Text style={st.queueArtist} numberOfLines={1}>{item.author || 'Unknown artist'}</Text>
              </View>
              <Text style={st.queueMore}>•••</Text>
            </Pressable>
          );
        }) : (
          <View style={st.emptyQueue}>
            <Text style={st.emptyQueueText}>Your queue will show up here</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Artwork() {
  return (
    <View style={st.artwork}>
      <View style={st.artGlow} />
      <View style={st.artRingOuter} />
      <View style={st.artRingInner} />
      <View style={st.artDisc}>
        <View style={st.artDiscCenter}>
          <Text style={st.artNote}>♫</Text>
        </View>
      </View>
      <View style={st.artEqualizer}>
        <View style={[st.equalizerBar, st.equalizerShort]} />
        <View style={[st.equalizerBar, st.equalizerTall]} />
        <View style={[st.equalizerBar, st.equalizerMedium]} />
        <View style={[st.equalizerBar, st.equalizerShort]} />
      </View>
      <Text style={st.artCaption}>PLAYING FROM YOUR DESKTOP</Text>
    </View>
  );
}

function ActionButton({ label, icon, onPress }) {
  return (
    <Pressable
      style={({ pressed }) => [st.actionButton, pressed && st.pressed]}
      onPress={onPress}
    >
      <Text style={st.actionButtonLabel}>{label}</Text>
      <Text style={st.actionButtonIcon}>{icon}</Text>
    </Pressable>
  );
}

function ControlButton({ label, onPress }) {
  return (
    <Pressable
      style={({ pressed }) => [st.controlButton, pressed && st.pressed]}
      onPress={onPress}
      accessibilityLabel={label === '⏮' ? 'Previous track' : 'Next track'}
    >
      <Text style={st.controlGlyph}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B0B0D' },
  loginPage: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 30 },
  brand: { flexDirection: 'row', alignItems: 'center' },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FF3347',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  brandNote: { color: '#FFFFFF', fontSize: 22, fontWeight: '700', marginTop: -2 },
  brandName: { color: '#F7F5F5', fontSize: 12, fontWeight: '800', letterSpacing: 1.6 },
  loginIntro: { marginTop: 52, marginBottom: 28 },
  kicker: { color: '#FF6674', fontSize: 10, fontWeight: '800', letterSpacing: 2 },
  loginTitle: { color: '#F7F5F5', fontSize: 42, lineHeight: 47, fontWeight: '800', marginTop: 12 },
  loginDescription: { color: '#9B999D', fontSize: 15, lineHeight: 23, marginTop: 14, maxWidth: 330 },
  connectCard: {
    backgroundColor: '#171719',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#28282C',
    padding: 20,
  },
  cardHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 },
  cardTitle: { color: '#F7F5F5', fontSize: 18, fontWeight: '700' },
  cardSubtitle: { color: '#85838A', fontSize: 12, marginTop: 5 },
  wifiIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#292126', alignItems: 'center', justifyContent: 'center' },
  wifiIconText: { color: '#FF5969', fontSize: 26, fontWeight: '700', marginTop: -5 },
  label: { color: '#A19FA4', fontSize: 10, fontWeight: '800', letterSpacing: 1.3, marginBottom: 9 },
  input: {
    backgroundColor: '#101012',
    borderColor: '#2A2A2E',
    borderWidth: 1,
    borderRadius: 12,
    color: '#F7F5F5',
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 18,
    fontSize: 15,
  },
  actionButton: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FF3347',
    borderRadius: 15,
    marginTop: 4,
  },
  actionButtonLabel: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  actionButtonIcon: { color: '#FFFFFF', fontSize: 22, fontWeight: '600', marginLeft: 10, marginTop: -2 },
  pressed: { opacity: 0.78, transform: [{ scale: 0.98 }] },
  forgetButton: { alignItems: 'center', paddingTop: 16 },
  forgetText: { color: '#AAA8AE', fontSize: 13, fontWeight: '600' },
  messageBox: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 16 },
  messageDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FF6877', marginTop: 5, marginRight: 9 },
  messageText: { flex: 1, color: '#FF9AA4', fontSize: 12, lineHeight: 18 },
  privacyNote: { color: '#79777D', textAlign: 'center', fontSize: 11, marginTop: 22 },
  playerPage: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 36 },
  playerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingsButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#1C1C1F', alignItems: 'center', justifyContent: 'center' },
  settingsGlyph: { color: '#D5D2D6', fontSize: 20 },
  liveStatus: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', backgroundColor: '#171719', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8, marginTop: 28, marginBottom: 24 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#63D69A', marginRight: 8 },
  liveText: { color: '#AAA8AE', fontSize: 9, fontWeight: '800', letterSpacing: 1.4 },
  nowPlayingLabel: { color: '#8E8B91', textAlign: 'center', fontSize: 10, fontWeight: '800', letterSpacing: 2.2, marginBottom: 14 },
  artwork: {
    width: '100%',
    aspectRatio: 1,
    maxHeight: 340,
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: 25,
    backgroundColor: '#211319',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#392027',
  },
  artGlow: { position: 'absolute', width: '85%', height: '85%', borderRadius: 300, backgroundColor: '#5E202C', opacity: 0.45 },
  artRingOuter: { position: 'absolute', width: '72%', aspectRatio: 1, borderRadius: 300, borderWidth: 1, borderColor: '#F64A5D', opacity: 0.35 },
  artRingInner: { position: 'absolute', width: '58%', aspectRatio: 1, borderRadius: 300, borderWidth: 1, borderColor: '#FF8B7E', opacity: 0.4 },
  artDisc: { width: '44%', aspectRatio: 1, borderRadius: 300, backgroundColor: '#FF4355', alignItems: 'center', justifyContent: 'center', shadowColor: '#FF3347', shadowOpacity: 0.45, shadowRadius: 28, elevation: 8 },
  artDiscCenter: { width: '52%', aspectRatio: 1, borderRadius: 100, backgroundColor: '#210E13', alignItems: 'center', justifyContent: 'center' },
  artNote: { color: '#FF5969', fontSize: 34, fontWeight: '700' },
  artEqualizer: { flexDirection: 'row', alignItems: 'center', position: 'absolute', bottom: 56 },
  equalizerBar: { width: 4, borderRadius: 3, backgroundColor: '#FF8993', marginHorizontal: 3 },
  equalizerShort: { height: 9, opacity: 0.65 },
  equalizerMedium: { height: 18, opacity: 0.8 },
  equalizerTall: { height: 26 },
  artCaption: { position: 'absolute', bottom: 27, color: '#F1AFB4', fontSize: 8, fontWeight: '800', letterSpacing: 1.8 },
  trackInfo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22 },
  trackCopy: { flex: 1, paddingRight: 12 },
  trackTitle: { color: '#F7F5F5', fontSize: 23, lineHeight: 29, fontWeight: '800' },
  trackArtist: { color: '#AAA8AE', fontSize: 14, marginTop: 5 },
  trackBadge: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#24181B', alignItems: 'center', justifyContent: 'center' },
  trackBadgeText: { color: '#FF5969', fontSize: 20, fontWeight: '700' },
  playerMessage: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#25171A', borderRadius: 11, padding: 11, marginTop: 16 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  controlButton: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', marginHorizontal: 13 },
  controlGlyph: { color: '#E8E5E8', fontSize: 27 },
  playButton: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#FF3347', alignItems: 'center', justifyContent: 'center', marginHorizontal: 12 },
  playGlyph: { color: '#FFFFFF', fontSize: 30, marginLeft: 2 },
  volumeControls: { height: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#171719', borderRadius: 14, marginTop: 17 },
  volumeButton: { flex: 1, alignItems: 'center', justifyContent: 'center', height: '100%' },
  volumeText: { color: '#A9A7AC', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  volumeDivider: { width: 1, height: 20, backgroundColor: '#343438' },
  queueHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 32, marginBottom: 12 },
  queueTitle: { color: '#F7F5F5', fontSize: 20, fontWeight: '800' },
  queueSubtitle: { color: '#818087', fontSize: 12, marginTop: 4 },
  queueCount: { minWidth: 30, height: 30, paddingHorizontal: 8, borderRadius: 15, backgroundColor: '#222225', alignItems: 'center', justifyContent: 'center' },
  queueCountText: { color: '#B6B3B8', fontSize: 12, fontWeight: '700' },
  queueItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#202023' },
  queueItemSelected: { backgroundColor: '#181315', marginHorizontal: -10, paddingHorizontal: 10, borderRadius: 12, borderBottomColor: 'transparent' },
  queueNumber: { width: 38, height: 38, borderRadius: 10, backgroundColor: '#1C1C1F', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  queueNumberSelected: { backgroundColor: '#352024' },
  queueNumberText: { color: '#86838A', fontSize: 11, fontWeight: '700' },
  queueSelectedText: { color: '#FF5969' },
  queueCopy: { flex: 1 },
  queueTrackTitle: { color: '#EAE8EA', fontSize: 13, fontWeight: '700' },
  queueArtist: { color: '#85838A', fontSize: 11, marginTop: 4 },
  queueMore: { color: '#77757B', fontSize: 14, letterSpacing: 2, paddingHorizontal: 4 },
  emptyQueue: { borderWidth: 1, borderColor: '#262629', borderStyle: 'dashed', borderRadius: 14, padding: 18, alignItems: 'center' },
  emptyQueueText: { color: '#85838A', fontSize: 12 },
});
