// YTMDesktop phone remote (Expo). Login screen with IP/port, then a player screen.
// The app talks directly to the companion server on the PC. No proxy needed.
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, FlatList, StyleSheet, SafeAreaView, StatusBar } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const APP_ID = 'phone-remote';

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
        await req(root + '/metadata'); // any HTTP answer means the server is reachable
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

  if (screen === 'loading') return <SafeAreaView style={st.root} />;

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
      <StatusBar barStyle="light-content" />
      <Text style={st.h1}>YTM Remote</Text>
      <Text style={st.label}>PC local IP</Text>
      <TextInput
        style={st.input}
        value={ip}
        onChangeText={setIp}
        placeholder="192.168.1.10"
        placeholderTextColor="#666"
        keyboardType="numbers-and-punctuation"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Text style={st.label}>Port</Text>
      <TextInput style={st.input} value={port} onChangeText={setPort} keyboardType="number-pad" />
      <Btn label={busy ? 'Working...' : 'Connect'} onPress={busy ? undefined : connect} wide />
      {!!token && <Btn label="Forget pairing" onPress={forget} wide />}
      {!!msg && <Text style={st.msg}>{msg}</Text>}
    </SafeAreaView>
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

  // Self-scheduling poll: no overlapping requests, backs off on 429.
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

  return (
    <SafeAreaView style={st.root}>
      <StatusBar barStyle="light-content" />
      <Text style={st.title}>{(s && s.video && s.video.title) || 'Nothing playing'}</Text>
      <Text style={st.sub}>{(s && s.video && s.video.author) || ''}</Text>
      {!!msg && <Text style={st.msg}>{msg}</Text>}
      <View style={st.row}>
        <Btn label="⏮" onPress={() => cmd('previous')} />
        <Btn label="⏯" onPress={() => cmd('playPause')} />
        <Btn label="⏭" onPress={() => cmd('next')} />
      </View>
      <View style={st.row}>
        <Btn label="Vol -" onPress={() => cmd('volumeDown')} />
        <Btn label="Vol +" onPress={() => cmd('volumeUp')} />
        <Btn label="Settings" onPress={onSettings} />
      </View>
      <FlatList
        data={items}
        keyExtractor={(_, i) => String(i)}
        renderItem={({ item, index }) => (
          // Fallback if playQueueIndex is the wrong command name:
          // cmd('changeVideo', { videoId: item.videoId })
          <Pressable onPress={() => cmd('playQueueIndex', index)}>
            <Text style={[st.item, index === cur && st.sel]}>{item.title + ' - ' + item.author}</Text>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const Btn = ({ label, onPress, wide }) => (
  <Pressable style={[st.btn, wide && st.wide]} onPress={onPress}>
    <Text style={st.btnText}>{label}</Text>
  </Pressable>
);

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#111', padding: 16, paddingTop: 56 },
  h1: { color: '#eee', fontSize: 28, fontWeight: 'bold', marginBottom: 24 },
  label: { color: '#999', marginBottom: 4 },
  input: { backgroundColor: '#222', color: '#eee', padding: 12, borderRadius: 8, marginBottom: 16, fontSize: 18 },
  msg: { color: '#fa5', marginVertical: 12 },
  title: { color: '#eee', fontSize: 20, fontWeight: 'bold' },
  sub: { color: '#999', marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'center', marginVertical: 4 },
  btn: { backgroundColor: '#333', paddingVertical: 12, paddingHorizontal: 18, margin: 4, borderRadius: 12 },
  wide: { alignItems: 'center' },
  btnText: { color: '#eee', fontSize: 20 },
  item: { color: '#ddd', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#222' },
  sel: { color: '#ff5a5a', fontWeight: 'bold' },
});
