// YTMDesktop phone remote (Expo). Connects directly to the companion server on the PC.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  DeviceEventEmitter,
  Image,
  LayoutAnimation,
  Linking,
  NativeModules,
  PanResponder,
  Platform,
  PermissionsAndroid,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

const APP_ID = 'phone-remote';
const COLORS = {
  background: '#0B0B0D',
  surface: '#171719',
  muted: '#77777D',
  text: '#F6F4F4',
  red: '#FF3347',
};
const EMPTY_STATE = {
  player: {
    trackState: -1,
    videoProgress: 0,
    queue: {
      items: [],
      automixItems: [],
      selectedItemIndex: -1,
      repeatMode: 0,
      shuffleEnabled: false,
    },
  },
  video: null,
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

function durationInSeconds(duration) {
  const parts = String(duration || '').split(':').map(Number);
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function thumbnailUrls(thumbnails, videoId) {
  const urls = Array.isArray(thumbnails)
    ? thumbnails
      .filter((thumbnail) => typeof thumbnail?.url === 'string' && thumbnail.url)
      .map((thumbnail) => ({
        url: thumbnail.url,
        area: (Number(thumbnail.width) || 0) * (Number(thumbnail.height) || 0),
      }))
      .sort((first, second) => second.area - first.area)
      .map((thumbnail) => thumbnail.url)
    : [];
  if (videoId) urls.push(`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`);
  return [...new Set(urls)];
}

function reorderPreview(items, preview) {
  if (!preview) return items;
  const result = [...items];
  const sourceIndex = result.findIndex(({ index }) => index === preview.fromIndex);
  const targetIndex = result.findIndex(({ index }) => index === preview.toIndex);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return result;
  const [movedItem] = result.splice(sourceIndex, 1);
  result.splice(targetIndex, 0, movedItem);
  return result;
}

function SvgIcon({ name, size = 20, color = COLORS.text, style }) {
  const line = {
    fill: 'none',
    stroke: color,
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  };
  let shape;

  switch (name) {
    case 'arrowRight':
      shape = <><Path {...line} d="M5 12h14" /><Path {...line} d="m13 6 6 6-6 6" /></>;
      break;
    case 'arrowUp':
      shape = <><Path {...line} d="M12 19V5" /><Path {...line} d="m5 12 7-7 7 7" /></>;
      break;
    case 'arrowDown':
      shape = <><Path {...line} d="M12 5v14" /><Path {...line} d="m19 12-7 7-7-7" /></>;
      break;
    case 'close':
      shape = <Path {...line} d="m6 6 12 12M18 6 6 18" />;
      break;
    case 'lock':
      shape = <><Rect {...line} x="4" y="10" width="16" height="11" rx="2" /><Path {...line} d="M8 10V7a4 4 0 1 1 8 0v3" /></>;
      break;
    case 'music':
      shape = <><Path {...line} d="M9 18V5l12-2v13" /><Circle {...line} cx="6" cy="18" r="3" /><Circle {...line} cx="18" cy="16" r="3" /></>;
      break;
    case 'drag':
      shape = <><Circle cx="8" cy="6" r="1.5" fill={color} /><Circle cx="16" cy="6" r="1.5" fill={color} /><Circle cx="8" cy="12" r="1.5" fill={color} /><Circle cx="16" cy="12" r="1.5" fill={color} /><Circle cx="8" cy="18" r="1.5" fill={color} /><Circle cx="16" cy="18" r="1.5" fill={color} /></>;
      break;
    case 'next':
      shape = <><Path {...line} d="M18 5v14" /><Path d="m6 5 10 7-10 7z" fill={color} /></>;
      break;
    case 'pause':
      shape = <Path d="M7 5h4v14H7zM15 5h4v14h-4z" fill={color} />;
      break;
    case 'play':
      shape = <Path d="m7 4 14 8-14 8z" fill={color} />;
      break;
    case 'previous':
      shape = <><Path {...line} d="M6 5v14" /><Path d="m18 5-10 7 10 7z" fill={color} /></>;
      break;
    case 'repeat':
      shape = <><Path {...line} d="m17 2 4 4-4 4" /><Path {...line} d="M3 11V9a3 3 0 0 1 3-3h15" /><Path {...line} d="m7 22-4-4 4-4" /><Path {...line} d="M21 13v2a3 3 0 0 1-3 3H3" /></>;
      break;
    case 'settings':
      shape = <><Path {...line} d="M4 6h16M4 12h16M4 18h16" /><Circle {...line} cx="8" cy="6" r="2" fill={COLORS.surface} /><Circle {...line} cx="16" cy="12" r="2" fill={COLORS.surface} /><Circle {...line} cx="10" cy="18" r="2" fill={COLORS.surface} /></>;
      break;
    case 'shuffle':
      shape = <><Path {...line} d="M16 3h5v5" /><Path {...line} d="M4 20 20 4" /><Path {...line} d="M21 16v5h-5" /><Path {...line} d="m4 4 5 5m4 4 8 8" /></>;
      break;
    case 'thumbDown':
      shape = <Path fill={color} d="M15 3H6c-.83 0-1.54.5-1.84 1.22L1.14 11.27c-.09.23-.14.48-.14.73v2c0 1.1.9 2 2 2h6.31l-.95 4.57-.03.32c0 .41.17.79.44 1.06L9.83 23l6.58-6.59c.37-.36.59-.86.59-1.41V5c0-1.1-.9-2-2-2zm4 0v12h4V3h-4z" />;
      break;
    case 'thumbUp':
      shape = <Path fill={color} d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.48.14-.73v-2z" />;
      break;
    case 'wifi':
      shape = <><Path {...line} d="M3 9a14 14 0 0 1 18 0" /><Path {...line} d="M6.5 12.5a8.5 8.5 0 0 1 11 0" /><Path {...line} d="M10 16a3.5 3.5 0 0 1 4 0" /><Circle cx="12" cy="19" r="1" fill={color} /></>;
      break;
    default:
      shape = null;
  }

  return <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>{shape}</Svg>;
}

function optimisticState(state, command, data) {
  if (!state?.player) return state;
  const player = state.player;
  const queue = player.queue;
  const withPlayer = (changes) => ({ ...state, player: { ...player, ...changes } });
  const withQueue = (changes) => queue
    ? withPlayer({ queue: { ...queue, ...changes } })
    : state;
  const chooseQueueItem = (index, nextQueue = queue) => {
    if (!nextQueue) return state;
    const allItems = [...(nextQueue.items || []), ...(nextQueue.automixItems || [])];
    if (!Number.isInteger(index) || index < 0 || index >= allItems.length) return state;
    const item = allItems[index];
    return {
      ...state,
      player: { ...player, queue: { ...nextQueue, selectedItemIndex: index }, videoProgress: 0, trackState: 1 },
      video: item ? {
        ...(state.video || {}),
        id: item.videoId,
        title: item.title || 'Loading…',
        author: item.author || '',
        durationSeconds: durationInSeconds(item.duration),
        likeStatus: 1,
      } : state.video,
    };
  };

  switch (command) {
    case 'play':
      return withPlayer({ trackState: 1 });
    case 'pause':
      return withPlayer({ trackState: 0 });
    case 'volumeUp':
      return withPlayer({ volume: Math.min(100, (Number(player.volume) || 0) + 10) });
    case 'volumeDown':
      return withPlayer({ volume: Math.max(0, (Number(player.volume) || 0) - 10) });
    case 'setVolume':
      return withPlayer({ volume: Math.max(0, Math.min(100, Number(data) || 0)) });
    case 'mute':
      return withPlayer({ muted: true });
    case 'unmute':
      return withPlayer({ muted: false });
    case 'seekTo':
      return withPlayer({ videoProgress: Math.max(0, Number(data) || 0) });
    case 'repeatMode':
      return withQueue({ repeatMode: data });
    case 'shuffle':
      return withQueue({ shuffleEnabled: !queue.shuffleEnabled });
    case 'toggleLike':
    case 'toggleDislike': {
      if (!state.video) return state;
      const current = state.video.likeStatus;
      const likeStatus = command === 'toggleLike'
        ? current === 2 ? 1 : 2
        : current === 0 ? 1 : 0;
      return { ...state, video: { ...state.video, likeStatus } };
    }
    case 'playQueueIndex':
      return chooseQueueItem(data);
    case 'next':
    case 'previous': {
      if (!queue) return withPlayer({ trackState: 2, videoProgress: 0 });
      const total = (queue.items || []).length + (queue.automixItems || []).length;
      if (!total) return withPlayer({ trackState: 2, videoProgress: 0 });
      const current = queue.selectedItemIndex ?? 0;
      let next = current + (command === 'next' ? 1 : -1);
      if (queue.repeatMode === 1) next = (next + total) % total;
      else next = Math.max(0, Math.min(total - 1, next));
      return chooseQueueItem(next);
    }
    case 'changeVideo':
      return {
        ...state,
        player: { ...player, videoProgress: 0, trackState: 1 },
        video: {
          ...(state.video || {}),
          id: data.videoId,
          title: 'Loading…',
          author: '',
          durationSeconds: 0,
          likeStatus: 1,
        },
      };
    case 'queueAdd': {
      if (!queue) return state;
      const items = [...(queue.items || [])];
      const index = Math.max(0, Math.min(items.length, Number(data.index) || 0));
      items.splice(index, 0, {
        videoId: data.videoId,
        title: 'Loading…',
        author: '',
        duration: '',
        selected: false,
        thumbnails: [],
        counterparts: null,
      });
      const selectedItemIndex = queue.selectedItemIndex >= index
        ? queue.selectedItemIndex + 1
        : queue.selectedItemIndex;
      return withQueue({ items, selectedItemIndex });
    }
    case 'queueRemove': {
      if (!queue) return state;
      const items = [...(queue.items || [])];
      if (!Number.isInteger(data) || data < 0 || data >= items.length) return state;
      items.splice(data, 1);
      const selectedItemIndex = queue.selectedItemIndex > data
        ? queue.selectedItemIndex - 1
        : Math.min(queue.selectedItemIndex, Math.max(0, items.length - 1));
      return withQueue({ items, selectedItemIndex });
    }
    case 'queueMove': {
      if (!queue) return state;
      const { fromIndex, toIndex } = data;
      const items = [...(queue.items || [])];
      if (
        !Number.isInteger(fromIndex) || !Number.isInteger(toIndex) ||
        fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length
      ) return state;
      const [item] = items.splice(fromIndex, 1);
      items.splice(toIndex, 0, item);
      let selectedItemIndex = queue.selectedItemIndex;
      if (selectedItemIndex === fromIndex) selectedItemIndex = toIndex;
      else if (fromIndex < selectedItemIndex && toIndex >= selectedItemIndex) selectedItemIndex -= 1;
      else if (fromIndex > selectedItemIndex && toIndex <= selectedItemIndex) selectedItemIndex += 1;
      return withQueue({ items, selectedItemIndex });
    }
    default:
      return state;
  }
}

function matchesOptimisticCommand(state, action) {
  const player = state?.player;
  const expectedPlayer = action.expectedState?.player;
  if (!player || !expectedPlayer) return false;

  const closeNumber = (actual, expected) =>
    Number.isFinite(Number(actual)) &&
    Number.isFinite(Number(expected)) &&
    Math.abs(Number(actual) - Number(expected)) <= 1;
  const queueMatches = () => {
    const actualQueue = player.queue;
    const expectedQueue = expectedPlayer.queue;
    if (!actualQueue || !expectedQueue) return false;
    const actualIds = (actualQueue.items || []).map((item) => item?.videoId);
    const expectedIds = (expectedQueue.items || []).map((item) => item?.videoId);
    return actualQueue.selectedItemIndex === expectedQueue.selectedItemIndex &&
      actualIds.length === expectedIds.length &&
      actualIds.every((id, index) => id === expectedIds[index]);
  };

  switch (action.command) {
    case 'play':
    case 'pause':
      return player.trackState === expectedPlayer.trackState;
    case 'volumeUp':
    case 'volumeDown':
    case 'setVolume':
      return closeNumber(player.volume, expectedPlayer.volume);
    case 'mute':
    case 'unmute':
      return player.muted === expectedPlayer.muted;
    case 'seekTo':
      return closeNumber(player.videoProgress, expectedPlayer.videoProgress);
    case 'repeatMode':
      return player.queue?.repeatMode === expectedPlayer.queue?.repeatMode;
    case 'shuffle':
      return player.queue?.shuffleEnabled === expectedPlayer.queue?.shuffleEnabled;
    case 'toggleLike':
    case 'toggleDislike':
      return state.video?.id === action.videoId &&
        state.video?.likeStatus === action.expectedState?.video?.likeStatus;
    case 'next':
    case 'previous':
    case 'playQueueIndex':
      return queueMatches() && state.video?.id === action.expectedState?.video?.id;
    case 'changeVideo':
      return state.video?.id === action.data.videoId &&
        (action.previousVideoId !== action.data.videoId || closeNumber(player.videoProgress, 0));
    case 'queueAdd':
    case 'queueRemove':
    case 'queueMove':
      return queueMatches();
    default:
      return false;
  }
}

function optimisticCommandDomain(action) {
  switch (action.command) {
    case 'play':
    case 'pause':
      return 'playback';
    case 'volumeUp':
    case 'volumeDown':
    case 'setVolume':
      return 'volume';
    case 'mute':
    case 'unmute':
      return 'mute';
    case 'repeatMode':
      return 'repeat';
    case 'shuffle':
      return 'shuffle';
    case 'toggleLike':
    case 'toggleDislike':
      return 'rating';
    case 'next':
    case 'previous':
    case 'playQueueIndex':
    case 'changeVideo':
    case 'seekTo':
      return 'track';
    case 'queueAdd':
    case 'queueRemove':
    case 'queueMove':
      return 'queue';
    default:
      return action.command;
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  );
}

function AppContent() {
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
        const codeResponse = await req(api + '/auth/requestcode', jsonPost(body));
        const codeData = await codeResponse.json();
        if (!codeResponse.ok) {
          throw new Error('Pairing code request failed: ' + JSON.stringify(codeData));
        }
        const code = String(codeData?.code ?? '').trim();
        if (!/^[0-9]{4}$/.test(code)) {
          throw new Error('Invalid pairing code returned by desktop; expected exactly four digits');
        }
        setMsg('Approve code ' + code + ' in YTMDesktop (companion authorization must be on)');
        const tokenResponse = await req(api + '/auth/request', jsonPost({ appId: APP_ID, code }), 60000);
        const d = await tokenResponse.json();
        if (!tokenResponse.ok) {
          throw new Error('Pairing request failed: ' + JSON.stringify(d));
        }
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

  const handleUnauthorized = useCallback(async () => {
    await AsyncStorage.removeItem('token');
    setToken('');
    setMsg('Not authorized, connect again');
    setScreen('login');
  }, []);

  if (screen === 'loading') {
    return <SafeAreaView style={st.root} />;
  }

  if (screen === 'player') {
    return (
      <Player
        api={api}
        root={root}
        token={token}
        onSettings={() => setScreen('login')}
        onUnauthorized={handleUnauthorized}
      />
    );
  }

  return (
    <SafeAreaView style={st.root}>
      <StatusBar hidden />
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
              <SvgIcon name="wifi" size={23} color="#FF5969" />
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
            icon="arrowRight"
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

        <View style={st.privacyNote}>
          <SvgIcon name="lock" size={13} color={COLORS.muted} />
          <Text style={st.privacyText}>Your connection stays on your local network</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Brand() {
  return (
    <View style={st.brand}>
      <View style={st.brandMark}>
        <SvgIcon name="music" size={21} color="#FFFFFF" />
      </View>
      <Text style={st.brandName}>MUSIC REMOTE</Text>
    </View>
  );
}

function VolumeBar({ value, onChange }) {
  const numericValue = Number(value);
  const initialVolume = Number.isFinite(numericValue)
    ? Math.max(0, Math.min(100, numericValue))
    : 0;
  const [volume, setVolume] = useState(initialVolume);
  const trackWidth = useRef(0);
  const volumeRef = useRef(initialVolume);
  const dragging = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!dragging.current && value !== null && value !== undefined && Number.isFinite(Number(value))) {
      const nextVolume = Math.max(0, Math.min(100, Number(value)));
      if (volumeRef.current !== nextVolume) {
        volumeRef.current = nextVolume;
        setVolume(nextVolume);
      }
    }
  }, [value]);

  const updateFromTouch = (event) => {
    const width = trackWidth.current;
    if (!width) return;
    const nextVolume = Math.round(Math.max(0, Math.min(1, event.nativeEvent.locationX / width)) * 100);
    if (volumeRef.current !== nextVolume) setVolume(nextVolume);
    volumeRef.current = nextVolume;
  };
  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (event) => {
      dragging.current = true;
      updateFromTouch(event);
    },
    onPanResponderMove: updateFromTouch,
    onPanResponderRelease: () => {
      dragging.current = false;
      onChangeRef.current(volumeRef.current);
    },
    onPanResponderTerminate: () => {
      dragging.current = false;
      onChangeRef.current(volumeRef.current);
    },
  }), []);

  return (
    <View style={st.volumeControls}>
      <View style={st.volumeHeading}>
        <Text style={st.volumeText}>VOLUME</Text>
        <Text style={st.volumeValue}>{Math.round(volume)}%</Text>
      </View>
      <View
        style={st.volumeTrackTouch}
        onLayout={({ nativeEvent }) => {
          trackWidth.current = nativeEvent.layout.width;
        }}
        accessibilityLabel="Desktop volume"
        accessibilityRole="adjustable"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(volume) }}
        {...panResponder.panHandlers}
      >
        <View style={st.volumeTrack} pointerEvents="none">
          <View style={[st.volumeFill, { width: volume + '%' }]} />
        </View>
        <View style={[st.volumeThumb, { left: volume + '%' }]} pointerEvents="none" />
      </View>
    </View>
  );
}

function SongProgressBar({ progress, duration, playing, trackId, onSeek, livePositionRef }) {
  const initialPosition = Math.max(0, Math.min(Number(progress) || 0, duration || 0));
  const [position, setPosition] = useState(initialPosition);
  const trackWidth = useRef(0);
  const positionRef = useRef(initialPosition);
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;

  useEffect(() => {
    const nextPosition = Math.max(0, Math.min(Number(progress) || 0, duration || 0));
    livePositionRef.current = nextPosition;
    if (positionRef.current !== nextPosition) {
      positionRef.current = nextPosition;
      setPosition(nextPosition);
    }
  }, [trackId, progress, duration]);

  useEffect(() => {
    if (!playing || duration <= 0) return undefined;
    let lastTick = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const nextPosition = Math.min(duration, positionRef.current + (now - lastTick) / 1000);
      lastTick = now;
      if (nextPosition !== positionRef.current) {
        positionRef.current = nextPosition;
        livePositionRef.current = nextPosition;
        setPosition(nextPosition);
      }
    }, 100);
    return () => clearInterval(timer);
  }, [duration, playing, trackId]);

  const seekFromTouch = (event) => {
    if (!trackWidth.current || duration <= 0) return;
    const ratio = Math.max(0, Math.min(1, event.nativeEvent.locationX / trackWidth.current));
    const nextPosition = Math.round(ratio * duration);
    positionRef.current = nextPosition;
    livePositionRef.current = nextPosition;
    setPosition(nextPosition);
    onSeekRef.current(nextPosition);
  };

  return (
    <View style={st.progressBar}>
      <Pressable
        style={st.progressTouch}
        onLayout={({ nativeEvent }) => {
          trackWidth.current = nativeEvent.layout.width;
        }}
        onPress={seekFromTouch}
        disabled={duration <= 0}
        accessibilityLabel="Song progress"
        accessibilityRole="adjustable"
        accessibilityValue={{ min: 0, max: duration, now: Math.floor(position) }}
      >
        <View style={st.progressTrack} pointerEvents="none">
          <View
            style={[
              st.progressFill,
              { width: `${duration > 0 ? Math.min(100, (position / duration) * 100) : 0}%` },
            ]}
          />
        </View>
        <View
          style={[
            st.progressThumb,
            { left: `${duration > 0 ? Math.min(100, (position / duration) * 100) : 0}%` },
          ]}
          pointerEvents="none"
        />
      </Pressable>
      <View style={st.progressTimes}>
        <Text style={st.progressTime}>{formatTime(position)}</Text>
        <Text style={st.progressTime}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
}

function Player({ api, root, token, onSettings, onUnauthorized }) {
  const [s, setS] = useState(EMPTY_STATE);
  const [msg, setMsg] = useState('');
  const [volumeKeysError, setVolumeKeysError] = useState('');
  const [mediaNotificationError, setMediaNotificationError] = useState('');
  const [mediaNotificationsAllowed, setMediaNotificationsAllowed] = useState(
    Platform.OS !== 'android' || Number(Platform.Version) < 33,
  );
  const [notificationPermissionRequired, setNotificationPermissionRequired] = useState(
    Platform.OS === 'android' && Number(Platform.Version) >= 33,
  );
  const [queueDragPreview, setQueueDragPreview] = useState(null);
  const queueDragPreviewRef = useRef(null);
  const liveProgressRef = useRef(0);
  const serverStateRef = useRef(EMPTY_STATE);
  const commandQueue = useRef(Promise.resolve());
  const pendingCommands = useRef([]);
  const commandId = useRef(0);

  const call = (path, method = 'GET', body) =>
    req(api + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: token },
      body: body ? JSON.stringify(body) : undefined,
    });

  const refreshNotificationPermission = useCallback(async () => {
    try {
      const allowed = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      setMediaNotificationsAllowed(allowed);
      setNotificationPermissionRequired(!allowed);
      setMediaNotificationError(
        allowed ? '' : 'Tap here to allow playback notifications',
      );
    } catch (error) {
      setMediaNotificationsAllowed(false);
      setNotificationPermissionRequired(true);
      setMediaNotificationError(
        error instanceof Error ? error.message : String(error),
      );
    }
  }, []);

  const requestMediaNotificationPermission = useCallback(async () => {
    try {
      const permission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      const allowed = permission === PermissionsAndroid.RESULTS.GRANTED;
      setMediaNotificationsAllowed(allowed);
      setNotificationPermissionRequired(!allowed);
      setMediaNotificationError(
        allowed ? '' : 'Tap here to allow playback notifications',
      );
      if (permission === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        await Linking.openSettings();
      }
    } catch (error) {
      setMediaNotificationsAllowed(false);
      setNotificationPermissionRequired(true);
      setMediaNotificationError(
        error instanceof Error ? error.message : String(error),
      );
    }
  }, []);

  const reapplyPendingCommands = (baseState) => {
    let currentState = baseState;
    pendingCommands.current.forEach((action) => {
      action.previousVideoId = currentState?.video?.id;
      action.expectedState = optimisticState(currentState, action.command, action.data);
      currentState = action.expectedState;
    });
    return currentState;
  };

  const setServerState = (serverSnapshot) => {
    serverStateRef.current = serverSnapshot;
    const confirmedThrough = new Map();
    pendingCommands.current.forEach((action, index) => {
      if (action.status !== 'queued' && matchesOptimisticCommand(serverSnapshot, action)) {
        confirmedThrough.set(optimisticCommandDomain(action), index);
      }
    });
    pendingCommands.current = pendingCommands.current.filter((action, index) => {
      if (
        (action.command === 'toggleLike' || action.command === 'toggleDislike') &&
        action.videoId !== serverSnapshot.video?.id
      ) return false;
      const lastConfirmed = confirmedThrough.get(optimisticCommandDomain(action));
      return lastConfirmed === undefined || index > lastConfirmed;
    });
    setS(reapplyPendingCommands(serverSnapshot));
  };

  const cmd = (command, data) => {
    const currentState = reapplyPendingCommands(serverStateRef.current);
    const action = {
      id: ++commandId.current,
      command,
      data,
      expectedState: optimisticState(currentState, command, data),
      previousVideoId: currentState?.video?.id,
      videoId: currentState?.video?.id,
      status: 'queued',
    };
    pendingCommands.current.push(action);
    setMsg('');
    setS(action.expectedState);

    const refreshAfterFailure = async () => {
      const revision = commandId.current;
      try {
        const response = await call('/state');
        if (response.status === 401) return onUnauthorized();
        if (response.status === 429) {
          if (revision === commandId.current) setMsg('');
          return;
        }
        if (!response.ok) throw new Error(`State refresh failed (HTTP ${response.status})`);
        if (revision === commandId.current) setServerState(await response.json());
      } catch (refreshError) {
        if (revision === commandId.current) {
          setMsg(refreshError instanceof Error ? refreshError.message : String(refreshError));
        }
      }
    };

    const send = async () => {
      action.status = 'sending';
      const response = await call(
        '/command',
        'POST',
        data === undefined ? { command } : { command, data },
      );
      if (!response.ok) {
        const error = new Error(`Command ${command} failed (HTTP ${response.status})`);
        error.status = response.status;
        throw error;
      }
      action.status = 'succeeded';
    };
    const queued = commandQueue.current.then(send);
    commandQueue.current = queued.then(
      () => {
        if (matchesOptimisticCommand(serverStateRef.current, action)) {
          pendingCommands.current = pendingCommands.current.filter(({ id }) => id !== action.id);
          setS(reapplyPendingCommands(serverStateRef.current));
        }
      },
      (error) => {
        pendingCommands.current = pendingCommands.current.filter(({ id }) => id !== action.id);
        setS(reapplyPendingCommands(serverStateRef.current));
        if (error?.status === 401) {
          onUnauthorized().catch((unauthorizedError) => {
            setMsg(unauthorizedError instanceof Error ? unauthorizedError.message : String(unauthorizedError));
          });
          return;
        }
        if (error?.status === 429) setMsg('');
        else setMsg(error instanceof Error ? error.message : String(error));
        void refreshAfterFailure();
      },
    );
  };

  useEffect(() => {
    let stopped = false;
    let connected = false;
    let socket;
    let reconnectTimer;
    let stateTimer;
    let reconnectDelay = 1000;
    let pollDelay = 3000;
    let realtimeRevision = 0;

    const refreshState = async () => {
      const revision = realtimeRevision;
      const commandRevision = commandId.current;
      try {
        const response = await call('/state');
        if (response.status === 401) return onUnauthorized();
        if (response.status === 429) {
          pollDelay = (parseInt(response.headers.get('retry-after'), 10) || 10) * 1000;
          if (revision === realtimeRevision && commandRevision === commandId.current) setMsg('');
          return;
        }
        if (!response.ok) throw new Error(`State request failed (HTTP ${response.status})`);
        pollDelay = 3000;
        const nextState = await response.json();
        if (
          !stopped &&
          revision === realtimeRevision &&
          commandRevision === commandId.current
        ) {
          setServerState(nextState);
          setMsg('');
        }
      } catch (error) {
        if (
          !stopped &&
          revision === realtimeRevision &&
          commandRevision === commandId.current
        ) {
          setMsg('Offline: ' + (error instanceof Error ? error.message : String(error)));
        }
      }
    };

    const pollState = async () => {
      if (stopped) return;
      if (!connected) await refreshState();
      if (!stopped) stateTimer = setTimeout(pollState, pollDelay);
    };

    const scheduleReconnect = () => {
      if (stopped || reconnectTimer) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectRealtime();
      }, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 30000);
    };

    const connectRealtime = () => {
      if (stopped) return;
      try {
        const socketRoot = root.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
        const currentSocket = new WebSocket(
          socketRoot + '/socket.io/?EIO=4&transport=websocket',
        );
        socket = currentSocket;
        currentSocket.onmessage = ({ data }) => {
          const packet = String(data);
          if (packet.startsWith('0')) {
            currentSocket.send(`40/api/v1/realtime,${JSON.stringify({ token })}`);
            return;
          }
          if (packet.startsWith('2')) {
            currentSocket.send('3' + packet.slice(1));
            return;
          }
          if (packet.startsWith('40/api/v1/realtime,')) {
            connected = true;
            reconnectDelay = 1000;
            setMsg('');
            return;
          }
          if (packet.startsWith('41/api/v1/realtime')) {
            connected = false;
            currentSocket.close();
            return;
          }
          const eventPrefix = '42/api/v1/realtime,';
          if (packet.startsWith(eventPrefix)) {
            try {
              const [eventName, serverState] = JSON.parse(packet.slice(eventPrefix.length));
              if (eventName === 'state-update' && serverState) {
                realtimeRevision += 1;
                setServerState(serverState);
                setMsg('');
              }
            } catch (error) {
              setMsg('Invalid realtime state update: ' + (error instanceof Error ? error.message : String(error)));
            }
            return;
          }
          if (packet.startsWith('44/api/v1/realtime,')) {
            setMsg('Realtime authorization failed');
            currentSocket.close();
          }
        };
        currentSocket.onerror = () => {
          connected = false;
          currentSocket.close();
        };
        currentSocket.onclose = () => {
          connected = false;
          scheduleReconnect();
        };
      } catch (error) {
        setMsg('Realtime connection failed: ' + (error instanceof Error ? error.message : String(error)));
        scheduleReconnect();
      }
    };

    pollState();
    connectRealtime();
    return () => {
      stopped = true;
      clearTimeout(stateTimer);
      clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [api, root, token, onUnauthorized]);

  useEffect(() => {
    if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return undefined;
    void refreshNotificationPermission();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshNotificationPermission();
    });
    return () => {
      subscription.remove();
    };
  }, [refreshNotificationPermission]);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const mediaControls = NativeModules.DesktopVolumeKeys;
    if (!mediaControls) return undefined;
    const subscription = DeviceEventEmitter.addListener('MediaControlAction', (command) => {
      if (['play', 'pause', 'next', 'previous'].includes(command)) cmd(command);
    });
    return () => subscription.remove();
  }, [api, token]);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const volumeKeys = NativeModules.DesktopVolumeKeys;
    if (!volumeKeys) {
      setVolumeKeysError('Rebuild the Android app to enable phone volume buttons');
      return undefined;
    }
    setVolumeKeysError('');

    const subscription = DeviceEventEmitter.addListener('DesktopVolumeKey', (direction) => {
      if (direction === 'up') cmd('volumeUp');
      if (direction === 'down') cmd('volumeDown');
    });
    volumeKeys.setEnabled(true);
    return () => {
      subscription.remove();
      volumeKeys.setEnabled(false);
    };
  }, [api, token]);

  const player = s?.player;
  const queue = player?.queue;
  const playbackIsActive = player?.trackState === 1 || player?.trackState === 2;
  const isPlaying = player?.trackState === 1;
  const items = queue?.items || [];
  const automixItems = queue?.automixItems || [];
  const allQueueItems = [...items, ...automixItems];
  const selectedIndex = queue?.selectedItemIndex ?? -1;
  const cur = selectedIndex >= 0
    ? selectedIndex
    : allQueueItems.findIndex((item) => item?.selected);
  const previousStart = Math.max(0, cur - 10);
  const previousItems = cur > 0
    ? allQueueItems.slice(previousStart, cur).map((item, index) => ({
      item,
      index: previousStart + index,
    }))
    : [];
  const upcomingItems = cur >= 0
    ? allQueueItems.slice(cur + 1, cur + 21).map((item, index) => ({
      item,
      index: cur + 1 + index,
    }))
    : allQueueItems.slice(0, 20).map((item, index) => ({ item, index }));
  const displayedPreviousItems = reorderPreview(previousItems, queueDragPreview);
  const displayedUpcomingItems = reorderPreview(upcomingItems, queueDragPreview);
  const updateQueueDragPreview = (nextPreview) => {
    const previous = queueDragPreviewRef.current;
    if (
      previous?.fromIndex === nextPreview?.fromIndex &&
      previous?.toIndex === nextPreview?.toIndex
    ) return;
    queueDragPreviewRef.current = nextPreview;
    LayoutAnimation.configureNext({
      duration: 140,
      update: { type: LayoutAnimation.Types.spring, springDamping: 0.72 },
    });
    setQueueDragPreview(nextPreview);
  };
  const commitQueueMove = (fromIndex, toIndex) => {
    updateQueueDragPreview(null);
    if (fromIndex !== toIndex) cmd('queueMove', { fromIndex, toIndex });
  };
  const previewQueueMove = (fromIndex, toIndex) => {
    updateQueueDragPreview({ fromIndex, toIndex });
  };
  const cancelQueueMove = () => updateQueueDragPreview(null);
  const selectedQueueTrack = cur >= 0 ? allQueueItems[cur] : null;
  const currentTrack = s?.video || selectedQueueTrack;
  const artworkThumbnails = s?.video?.thumbnails?.length
    ? s.video.thumbnails
    : selectedQueueTrack?.thumbnails;
  const title = s?.video?.title || selectedQueueTrack?.title || 'Nothing playing';
  const author = s?.video?.author || selectedQueueTrack?.author || 'Choose a track on your desktop';
  const videoDuration = s?.video?.durationSeconds || durationInSeconds(selectedQueueTrack?.duration);
  const videoProgress = player?.videoProgress || 0;
  const videoId = s?.video?.id || selectedQueueTrack?.videoId;
  const artworkUrl = thumbnailUrls(artworkThumbnails, videoId)[0] || '';
  const repeatMode = queue?.repeatMode ?? 0;
  const nextRepeatMode = repeatMode === 0 ? 1 : repeatMode === 1 ? 2 : 0;
  const seek = (offset) => {
    if (!videoDuration) return;
    const position = Math.round(liveProgressRef.current + offset);
    liveProgressRef.current = Math.max(0, Math.min(videoDuration, position));
    cmd('seekTo', Math.max(0, Math.min(videoDuration, position)));
  };
  const mediaControlsActive = Boolean(s?.video?.id || selectedQueueTrack?.videoId);
  const permissionWarningVisible = notificationPermissionRequired && !msg && !volumeKeysError;
  const playerMessage = msg || volumeKeysError || mediaNotificationError;

  useEffect(() => {
    if (Platform.OS !== 'android' || !mediaNotificationsAllowed) return;
    const mediaControls = NativeModules.DesktopVolumeKeys;
    if (!mediaControls?.updateMediaControls) {
      setMediaNotificationError('Rebuild the Android app to enable notification playback controls');
      return;
    }
    try {
      if (mediaControlsActive) {
        mediaControls.updateMediaControls(
          title,
          author,
          isPlaying,
          true,
          videoProgress,
          videoDuration,
          artworkUrl,
        );
      } else {
        mediaControls.clearMediaControls();
      }
    } catch (error) {
      setMediaNotificationError(
        error instanceof Error ? error.message : String(error),
      );
    }
  }, [
    author,
    artworkUrl,
    videoDuration,
    videoProgress,
    isPlaying,
    mediaControlsActive,
    mediaNotificationsAllowed,
    title,
  ]);

  useEffect(() => () => {
    if (Platform.OS === 'android') {
      NativeModules.DesktopVolumeKeys?.clearMediaControls?.();
    }
  }, []);

  return (
    <SafeAreaView style={st.root}>
      <StatusBar hidden />
      <ScrollView contentContainerStyle={st.playerPage}>
        <View style={st.playerHeader}>
          <Brand />
          <Pressable style={st.settingsButton} onPress={onSettings} accessibilityLabel="Connection settings">
            <SvgIcon name="settings" size={20} color="#D5D2D6" />
          </Pressable>
        </View>

        <View style={st.liveStatus}>
          <View style={st.liveDot} />
          <Text style={st.liveText}>CONNECTED TO DESKTOP</Text>
        </View>

        <Text style={st.nowPlayingLabel}>NOW PLAYING</Text>
        <Artwork
          thumbnails={artworkThumbnails}
          videoId={s?.video?.id || selectedQueueTrack?.videoId}
          onSeek={seek}
        />

        <View style={st.trackInfo}>
          <View style={st.trackCopy}>
            <Text style={st.trackTitle} numberOfLines={2}>{title}</Text>
            <Text style={st.trackArtist} numberOfLines={1}>{author}</Text>
            <View style={st.trackReactions}>
              <IconActionButton
                icon="thumbUp"
                accessibilityLabel="Like"
                selected={s?.video?.likeStatus === 2}
                onPress={() => cmd('toggleLike')}
              />
              <IconActionButton
                icon="thumbDown"
                accessibilityLabel="Dislike"
                selected={s?.video?.likeStatus === 0}
                onPress={() => cmd('toggleDislike')}
              />
            </View>
          </View>
        </View>

        <SongProgressBar
          progress={videoProgress}
          duration={videoDuration}
          playing={isPlaying}
          trackId={s?.video?.id || selectedQueueTrack?.videoId}
          livePositionRef={liveProgressRef}
          onSeek={(position) => cmd('seekTo', position)}
        />

        {!!playerMessage && (
          <Pressable
            style={st.playerMessage}
            onPress={permissionWarningVisible ? requestMediaNotificationPermission : undefined}
            disabled={!permissionWarningVisible}
            accessibilityRole={permissionWarningVisible ? 'button' : undefined}
            accessibilityLabel={permissionWarningVisible
              ? 'Request notification permission'
              : undefined}
          >
            <View style={st.messageDot} />
            <Text style={st.messageText}>{playerMessage}</Text>
          </Pressable>
        )}

        <View style={st.controls}>
          <View style={[st.controlSide, st.controlSideLeft]}>
            <ModeButton
              icon="repeat"
              compact
              status={repeatMode === 1 ? 'ALL' : repeatMode === 2 ? 'ONE' : 'OFF'}
              selected={repeatMode > 0}
              accessibilityLabel={repeatMode === 0 ? 'Repeat off' : repeatMode === 1 ? 'Repeat all' : 'Repeat one'}
              onPress={() => cmd('repeatMode', nextRepeatMode)}
            />
            <ControlButton icon="previous" accessibilityLabel="Previous track" onPress={() => cmd('previous')} />
          </View>
          <Pressable
            style={({ pressed }) => [st.playButton, pressed && st.pressed]}
            onPress={() => cmd(playbackIsActive ? 'pause' : 'play')}
            accessibilityLabel={playbackIsActive ? 'Pause playback' : 'Play playback'}
          >
            <SvgIcon name={playbackIsActive ? 'pause' : 'play'} size={29} color="#FFFFFF" />
          </Pressable>
          <View style={[st.controlSide, st.controlSideRight]}>
            <ControlButton icon="next" accessibilityLabel="Next track" onPress={() => cmd('next')} />
            <ModeButton
              icon="shuffle"
              compact
              status={queue?.shuffleEnabled ? 'ON' : 'OFF'}
              selected={!!queue?.shuffleEnabled}
              accessibilityLabel={queue?.shuffleEnabled ? 'Shuffle on' : 'Shuffle off'}
              onPress={() => cmd('shuffle')}
            />
          </View>
        </View>
        <VolumeBar value={s?.player?.volume} onChange={(value) => cmd('setVolume', value)} />

        <View style={st.queueHeading}>
          <View>
            <Text style={st.queueTitle}>Queue</Text>
            <Text style={st.queueSubtitle}>Drag to reorder · swipe left to remove</Text>
          </View>
        </View>

        <QueueSection title="1  SONGS ALREADY PLAYED" count={previousItems.length}>
          {displayedPreviousItems.length
            ? displayedPreviousItems.map(({ item, index }) => (
              <QueueTrackRow
                key={`${item?.videoId || 'track'}-${index}`}
                item={item}
                index={index}
                editable={index < items.length}
                onPlay={() => cmd('playQueueIndex', index)}
                onRemove={() => cmd('queueRemove', index)}
                onDragPreview={previewQueueMove}
                onDrop={commitQueueMove}
                onDragCancel={cancelQueueMove}
                minMoveIndex={previousItems[0]?.index ?? 0}
                maxMoveIndex={previousItems[previousItems.length - 1]?.index ?? -1}
              />
            ))
            : <QueueEmpty text="No recently played songs" />}
        </QueueSection>

        <View style={st.queueSeparator} />

        <QueueSection title="2  PLAYING RIGHT NOW">
          {currentTrack
            ? (
              <QueueTrackRow
                item={currentTrack}
                selected
              />
            )
            : <QueueEmpty text="Nothing is playing" />}
        </QueueSection>

        <View style={st.queueSeparator} />

        <QueueSection title="3  SONGS IN THE QUEUE" count={upcomingItems.length}>
          {displayedUpcomingItems.length
            ? displayedUpcomingItems.map(({ item, index }) => (
              <QueueTrackRow
                key={`${item?.videoId || 'track'}-${index}`}
                item={item}
                index={index}
                editable={index < items.length}
                onPlay={() => cmd('playQueueIndex', index)}
                onRemove={() => cmd('queueRemove', index)}
                onDragPreview={previewQueueMove}
                onDrop={commitQueueMove}
                onDragCancel={cancelQueueMove}
                minMoveIndex={cur >= 0 ? cur + 1 : 0}
                maxMoveIndex={Math.min(items.length - 1, upcomingItems[upcomingItems.length - 1]?.index ?? -1)}
              />
            ))
            : <QueueEmpty text="No songs are queued next" />}
        </QueueSection>
      </ScrollView>
    </SafeAreaView>
  );
}

function Artwork({ thumbnails, videoId, onSeek }) {
  const lastTap = useRef({ left: 0, right: 0 });
  const handleTap = (side) => {
    const now = Date.now();
    if (now - lastTap.current[side] <= 350) {
      lastTap.current[side] = 0;
      onSeek(side === 'left' ? -10 : 10);
    } else {
      lastTap.current[side] = now;
    }
  };

  return (
    <View style={st.artwork}>
      <ThumbnailImage
        thumbnails={thumbnails}
        videoId={videoId}
        style={st.artworkImage}
        fallback={(
          <>
            <View style={st.artGlow} />
            <View style={st.artRingOuter} />
            <View style={st.artRingInner} />
            <View style={st.artDisc}>
              <View style={st.artDiscCenter}>
                <SvgIcon name="music" size={34} color="#FF5969" />
              </View>
            </View>
            <View style={st.artEqualizer}>
              <View style={[st.equalizerBar, st.equalizerShort]} />
              <View style={[st.equalizerBar, st.equalizerTall]} />
              <View style={[st.equalizerBar, st.equalizerMedium]} />
              <View style={[st.equalizerBar, st.equalizerShort]} />
            </View>
            <Text style={st.artCaption}>PLAYING FROM YOUR DESKTOP</Text>
          </>
        )}
      />
      <Pressable
        style={[st.artworkTapZone, st.artworkTapLeft]}
        onPress={() => handleTap('left')}
        accessibilityLabel="Double tap left side to rewind 10 seconds"
      />
      <Pressable
        style={[st.artworkTapZone, st.artworkTapRight]}
        onPress={() => handleTap('right')}
        accessibilityLabel="Double tap right side to skip 10 seconds"
      />
    </View>
  );
}

function ThumbnailImage({ thumbnails, videoId, style, fallback }) {
  const urls = useMemo(
    () => thumbnailUrls(thumbnails, videoId),
    [thumbnails, videoId],
  );
  const sourceKey = urls.join('\n');
  const [failedUrls, setFailedUrls] = useState([]);

  useEffect(() => {
    setFailedUrls((previous) => previous.length ? [] : previous);
  }, [sourceKey]);

  const source = urls.find((url) => !failedUrls.includes(url));
  if (!source) return fallback || null;

  return (
    <Image
      source={{ uri: source }}
      style={style}
      resizeMode="cover"
      onError={() => setFailedUrls((previous) => (
        previous.includes(source) ? previous : [...previous, source]
      ))}
    />
  );
}

function ActionButton({ label, icon, onPress }) {
  return (
    <Pressable
      style={({ pressed }) => [st.actionButton, pressed && st.pressed]}
      onPress={onPress}
    >
      <Text style={st.actionButtonLabel}>{label}</Text>
      <SvgIcon name={icon} size={19} color="#FFFFFF" style={st.actionButtonIcon} />
    </Pressable>
  );
}

function ControlButton({ icon, accessibilityLabel, onPress }) {
  return (
    <Pressable
      style={({ pressed }) => [st.controlButton, pressed && st.pressed]}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
    >
      <SvgIcon name={icon} size={21} color="#E8E5E8" />
    </Pressable>
  );
}

function ModeButton({ icon, status, selected, accessibilityLabel, onPress, compact = false }) {
  return (
    <Pressable
      style={({ pressed }) => [
        compact ? st.compactModeButton : st.modeButton,
        selected && st.modeButtonSelected,
        pressed && st.pressed,
      ]}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
    >
      <SvgIcon name={icon} size={compact ? 14 : 17} color={selected ? '#FF8993' : '#D5D2D6'} />
      <Text style={[st.modeStatus, selected && st.modeTextSelected, compact && st.compactModeStatus]}>{status}</Text>
    </Pressable>
  );
}

function IconActionButton({ icon, onPress, selected = false, accessibilityLabel }) {
  return (
    <Pressable
      style={({ pressed }) => [
        st.iconActionButton,
        selected && st.iconActionButtonSelected,
        pressed && st.pressed,
      ]}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
    >
      <SvgIcon name={icon} size={18} color={selected ? '#FF8993' : '#D5D2D6'} />
    </Pressable>
  );
}

function QueueSection({ title, count, children }) {
  return (
    <View>
      <View style={st.queueSectionHeading}>
        <Text style={st.queueSectionTitle}>{title}</Text>
        {count !== undefined && (
          <Text style={st.queueSectionCount}>{count}</Text>
        )}
      </View>
      {children}
    </View>
  );
}

function QueueTrackRow({
  item,
  index,
  selected = false,
  editable = false,
  onPlay,
  onRemove,
  onDragPreview,
  onDrop,
  onDragCancel,
  minMoveIndex = 0,
  maxMoveIndex = -1,
}) {
  const translation = useRef(new Animated.ValueXY()).current;
  const dragScale = useRef(new Animated.Value(1)).current;
  const [dragging, setDragging] = useState(false);
  const dragTarget = useRef(index);
  const gestureConfig = useRef({});
  gestureConfig.current = {
    editable,
    index,
    minMoveIndex,
    maxMoveIndex,
    onRemove,
    onDragPreview,
    onDrop,
    onDragCancel,
  };
  const resetTranslation = () => {
    Animated.spring(translation, {
      toValue: { x: 0, y: 0 },
      useNativeDriver: true,
      speed: 30,
      bounciness: 4,
    }).start();
    Animated.spring(dragScale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 30,
      bounciness: 4,
    }).start();
  };
  const responders = useMemo(() => {
    const config = () => gestureConfig.current;
    const swipe = PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, gesture) =>
        config().editable &&
        Math.abs(gesture.dx) > 10 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.25,
      onPanResponderMove: (_, gesture) => {
        translation.setValue({ x: Math.min(0, gesture.dx), y: 0 });
      },
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx < -75 && Math.abs(gesture.dx) > Math.abs(gesture.dy)) {
          config().onRemove?.();
        }
        resetTranslation();
      },
      onPanResponderTerminate: resetTranslation,
    });
    const drag = PanResponder.create({
      onStartShouldSetPanResponder: () => config().editable,
      onPanResponderGrant: () => {
        dragTarget.current = config().index;
        setDragging(true);
        translation.setValue({ x: 0, y: 0 });
        Animated.spring(dragScale, {
          toValue: 1.035,
          useNativeDriver: true,
          speed: 30,
          bounciness: 4,
        }).start();
      },
      onPanResponderMove: (_, gesture) => {
        const current = config();
        const targetIndex = Math.max(
          current.minMoveIndex,
          Math.min(current.maxMoveIndex, current.index + Math.round(gesture.dy / 60)),
        );
        if (targetIndex !== dragTarget.current) {
          dragTarget.current = targetIndex;
          current.onDragPreview?.(current.index, targetIndex);
        }
      },
      onPanResponderRelease: () => {
        const current = config();
        if (dragTarget.current !== current.index) {
          current.onDrop?.(current.index, dragTarget.current);
        } else current.onDragCancel?.();
        setDragging(false);
        resetTranslation();
      },
      onPanResponderTerminate: () => {
        config().onDragCancel?.();
        setDragging(false);
        resetTranslation();
      },
    });
    return { swipe, drag };
  }, []);

  return (
    <Animated.View
      style={[
        st.queueItem,
        selected && st.queueItemSelected,
        dragging && st.queueItemDragging,
        { transform: [...translation.getTranslateTransform(), { scale: dragScale }] },
      ]}
      {...(editable ? responders.swipe.panHandlers : {})}
    >
      <Pressable
        style={st.queueMain}
        onPress={onPlay}
        disabled={!onPlay}
        accessibilityRole={onPlay ? 'button' : undefined}
      >
        <View style={st.queueThumbnail}>
          <ThumbnailImage
            thumbnails={item?.thumbnails}
            videoId={item?.videoId}
            style={st.queueThumbnailImage}
            fallback={<SvgIcon name="music" size={17} color={selected ? '#FF5969' : '#85838A'} />}
          />
        </View>
        <View style={st.queueCopy}>
          <Text style={[st.queueTrackTitle, selected && st.queueSelectedText]} numberOfLines={1}>
            {item?.title || 'Unknown track'}
          </Text>
          <Text style={st.queueArtist} numberOfLines={1}>{item?.author || 'Unknown artist'}</Text>
        </View>
      </Pressable>
      {editable && (
        <View
          style={[st.queueDragHandle, dragging && st.queueDragHandleActive]}
          accessibilityLabel="Drag to reorder; swipe left to remove"
          {...responders.drag.panHandlers}
        >
          <SvgIcon name="drag" size={18} color="#85838A" />
        </View>
      )}
    </Animated.View>
  );
}

function QueueEmpty({ text }) {
  return (
    <View style={st.emptyQueue}>
      <Text style={st.emptyQueueText}>{text}</Text>
    </View>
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
  actionButtonIcon: { marginLeft: 10 },
  pressed: { opacity: 0.78, transform: [{ scale: 0.98 }] },
  forgetButton: { alignItems: 'center', paddingTop: 16 },
  forgetText: { color: '#AAA8AE', fontSize: 13, fontWeight: '600' },
  messageBox: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 16 },
  messageDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FF6877', marginTop: 5, marginRight: 9 },
  messageText: { flex: 1, color: '#FF9AA4', fontSize: 12, lineHeight: 18 },
  privacyNote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  privacyText: { color: '#79777D', fontSize: 11, marginLeft: 7 },
  playerPage: { paddingHorizontal: 22, paddingTop: 28, paddingBottom: 36 },
  playerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingsButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#1C1C1F', alignItems: 'center', justifyContent: 'center' },
  liveStatus: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', backgroundColor: '#171719', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8, marginTop: 16, marginBottom: 14 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#63D69A', marginRight: 8 },
  liveText: { color: '#AAA8AE', fontSize: 9, fontWeight: '800', letterSpacing: 1.4 },
  nowPlayingLabel: { color: '#8E8B91', textAlign: 'center', fontSize: 10, fontWeight: '800', letterSpacing: 2.2, marginBottom: 10 },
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
  artworkImage: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  artGlow: { position: 'absolute', width: '85%', height: '85%', borderRadius: 300, backgroundColor: '#5E202C', opacity: 0.45 },
  artRingOuter: { position: 'absolute', width: '72%', aspectRatio: 1, borderRadius: 300, borderWidth: 1, borderColor: '#F64A5D', opacity: 0.35 },
  artRingInner: { position: 'absolute', width: '58%', aspectRatio: 1, borderRadius: 300, borderWidth: 1, borderColor: '#FF8B7E', opacity: 0.4 },
  artDisc: { width: '44%', aspectRatio: 1, borderRadius: 300, backgroundColor: '#FF4355', alignItems: 'center', justifyContent: 'center', shadowColor: '#FF3347', shadowOpacity: 0.45, shadowRadius: 28, elevation: 8 },
  artDiscCenter: { width: '52%', aspectRatio: 1, borderRadius: 100, backgroundColor: '#210E13', alignItems: 'center', justifyContent: 'center' },
  artEqualizer: { flexDirection: 'row', alignItems: 'center', position: 'absolute', bottom: 56 },
  equalizerBar: { width: 4, borderRadius: 3, backgroundColor: '#FF8993', marginHorizontal: 3 },
  equalizerShort: { height: 9, opacity: 0.65 },
  equalizerMedium: { height: 18, opacity: 0.8 },
  equalizerTall: { height: 26 },
  artCaption: { position: 'absolute', bottom: 27, color: '#F1AFB4', fontSize: 8, fontWeight: '800', letterSpacing: 1.8 },
  artworkTapZone: { position: 'absolute', top: 0, bottom: 0, width: '50%' },
  artworkTapLeft: { left: 0 },
  artworkTapRight: { right: 0 },
  trackInfo: { marginTop: 22 },
  trackCopy: { flex: 1 },
  trackTitle: { color: '#F7F5F5', fontSize: 23, lineHeight: 29, fontWeight: '800' },
  trackArtist: { color: '#AAA8AE', fontSize: 14, marginTop: 5 },
  trackReactions: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  iconActionButton: { width: 34, height: 32, borderRadius: 9, backgroundColor: '#222225', alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  iconActionButtonSelected: { backgroundColor: '#352024' },
  progressBar: { marginTop: 17 },
  progressTouch: { height: 24, justifyContent: 'center' },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: '#3A3538', overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#FF5969' },
  progressThumb: { position: 'absolute', width: 12, height: 12, borderRadius: 6, marginLeft: -6, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#FF5969' },
  progressTimes: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  progressTime: { color: '#8E8B91', fontSize: 10, fontVariant: ['tabular-nums'] },
  playerMessage: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#25171A', borderRadius: 11, padding: 11, marginTop: 16 },
  controls: { flexDirection: 'row', alignItems: 'center', marginTop: 22 },
  controlSide: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  controlSideLeft: { justifyContent: 'flex-end' },
  controlSideRight: { justifyContent: 'flex-start' },
  controlButton: { width: 34, height: 50, alignItems: 'center', justifyContent: 'center' },
  playButton: { width: 68, height: 68, borderRadius: 34, backgroundColor: '#FF3347', alignItems: 'center', justifyContent: 'center' },
  modeButton: { width: 48, height: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginHorizontal: 1 },
  compactModeButton: { width: 35, height: 50, alignItems: 'center', justifyContent: 'center' },
  modeButtonSelected: { backgroundColor: '#352024' },
  modeStatus: { color: '#8E8B91', fontSize: 7, fontWeight: '800', letterSpacing: 0.4, marginTop: 1 },
  compactModeStatus: { fontSize: 6, letterSpacing: 0 },
  modeTextSelected: { color: '#FF8993' },
  volumeControls: { backgroundColor: '#171719', borderRadius: 14, marginTop: 17, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  volumeHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  volumeText: { color: '#A9A7AC', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  volumeValue: { color: '#F7F5F5', fontSize: 11, fontWeight: '700' },
  volumeTrackTouch: { height: 30, justifyContent: 'center' },
  volumeTrack: { height: 4, borderRadius: 2, backgroundColor: '#3A3538', overflow: 'hidden' },
  volumeFill: { height: '100%', backgroundColor: '#FF5969' },
  volumeThumb: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#FF5969' },
  queueHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 32, marginBottom: 12 },
  queueTitle: { color: '#F7F5F5', fontSize: 20, fontWeight: '800' },
  queueSubtitle: { color: '#818087', fontSize: 12, marginTop: 4 },
  queueSectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 7 },
  queueSectionTitle: { color: '#A9A7AC', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  queueSectionCount: { color: '#85838A', fontSize: 11, fontWeight: '700' },
  queueSeparator: { height: 1, backgroundColor: '#302D31', marginVertical: 15 },
  queueItem: { height: 60, flexDirection: 'row', alignItems: 'center', paddingVertical: 0, borderBottomWidth: 1, borderBottomColor: '#202023' },
  queueItemSelected: { backgroundColor: '#181315', marginHorizontal: -10, paddingHorizontal: 10, borderRadius: 12, borderBottomColor: 'transparent' },
  queueItemDragging: { zIndex: 3, elevation: 4, backgroundColor: '#292126', borderRadius: 12 },
  queueMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', paddingVertical: 0 },
  queueThumbnail: { width: 44, height: 44, borderRadius: 8, backgroundColor: '#222225', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginRight: 11 },
  queueThumbnailImage: { width: '100%', height: '100%' },
  queueSelectedText: { color: '#FF5969' },
  queueCopy: { flex: 1 },
  queueTrackTitle: { color: '#EAE8EA', fontSize: 13, fontWeight: '700' },
  queueArtist: { color: '#85838A', fontSize: 11, marginTop: 4 },
  queueDragHandle: { width: 36, height: '100%', alignItems: 'center', justifyContent: 'center' },
  queueDragHandleActive: { backgroundColor: '#352024', borderRadius: 8 },
  emptyQueue: { borderWidth: 1, borderColor: '#262629', borderStyle: 'dashed', borderRadius: 14, padding: 18, alignItems: 'center' },
  emptyQueueText: { color: '#85838A', fontSize: 12 },
});
