import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import Constants from 'expo-constants';
import MapView, { Marker } from 'react-native-maps';
import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Text, TextInput, TouchableOpacity } from 'react-native';

// Paste your Supabase project URL and anon (public) key here
const db = createClient('YOUR_SUPABASE_URL', 'YOUR_ANON_KEY', {
  auth: { storage: AsyncStorage, persistSession: true, detectSessionInUrl: false },
});
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});
TaskManager.defineTask('track', async ({ data, error }) => {
  const job = await AsyncStorage.getItem('trackJob');
  if (error || !job) return;
  const { coords } = data.locations[data.locations.length - 1];
  await db.rpc('track', { job: Number(job), my_lat: coords.latitude, my_lng: coords.longitude });
});
async function stopTracking() {
  await AsyncStorage.removeItem('trackJob');
  if (await Location.hasStartedLocationUpdatesAsync('track')) await Location.stopLocationUpdatesAsync('track');
}
async function registerPush() {
  try {
    await Notifications.setNotificationChannelAsync('default', { name: 'Jobs', importance: Notifications.AndroidImportance.MAX });
    const { granted } = await Notifications.requestPermissionsAsync();
    if (!granted) return;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId: Constants.expoConfig.extra.eas.projectId });
    check(await db.from('push_tokens').upsert({ token: data }));
  } catch (e) { Alert.alert('Notifications not set up', e.message); }
}
const PROBLEMS = ['Tyre / puncture', 'Engine', 'Electrical / battery', 'Brake', 'Towing'];

const Button = ({ title, onPress, on = true }) => (
  <TouchableOpacity onPress={onPress} style={{ backgroundColor: on ? '#ffc400' : '#ddd', padding: 14, borderRadius: 8, marginVertical: 5 }}>
    <Text style={{ fontWeight: 'bold', textAlign: 'center' }}>{title}</Text>
  </TouchableOpacity>
);
const Input = (props) => (
  <TextInput {...props} placeholderTextColor="#777" style={{ borderWidth: 1, borderColor: '#999', borderRadius: 8, padding: 12, marginVertical: 5, color: '#111' }} />
);
// Straight-line distance, assuming about 30 km/h
const eta = (j) => {
  const r = Math.PI / 180;
  const x = (j.mech_lng - j.lng) * r * Math.cos(j.lat * r), y = (j.mech_lat - j.lat) * r;
  const km = 6371 * Math.hypot(x, y);
  return `${km.toFixed(1)} km away, about ${Math.ceil(km * 2)} min`;
};
const check = ({ error }) => { if (error) Alert.alert('Problem', error.message); return !error; };

export default function App() {
  const [user, setUser] = useState(null);
  const [me, setMe] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [f, setF] = useState({ role: 'driver' });
  const set = (k) => (v) => setF((old) => ({ ...old, [k]: v }));

  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((_, s) => setUser(s?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  async function load() {
    if (!user) return;
    const p = await db.from('profiles').select().eq('id', user.id).maybeSingle();
    setMe(p.data);
    const j = await db.from('jobs')
      .select('*, driver:profiles!jobs_driver_id_fkey(name,phone), mechanic:profiles!jobs_mechanic_id_fkey(name,phone,upi_id)')
      .in('status', ['waiting', 'accepted', 'done']).order('created_at', { ascending: false });
    if (j.data) setJobs(j.data.filter((x) => x.status !== 'done' || (x.driver_id === user.id ? x.rating == null : !x.paid)));
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [user]);

  const trackId = me?.role === 'mechanic' ? jobs.find((j) => j.status === 'accepted')?.id : undefined;
  useEffect(() => { if (user) registerPush(); }, [user]);
  useEffect(() => {
    if (!me) return;
    (async () => {
      if (!trackId) return stopTracking();
      const fg = await Location.requestForegroundPermissionsAsync();
      const bg = fg.granted && await Location.requestBackgroundPermissionsAsync();
      if (!bg?.granted) return Alert.alert('Set location permission to "Allow all the time"');
      await AsyncStorage.setItem('trackJob', String(trackId));
      await Location.startLocationUpdatesAsync('track', {
        accuracy: Location.Accuracy.High, timeInterval: 10000, distanceInterval: 20,
        foregroundService: { notificationTitle: 'Truck Help', notificationBody: 'Sharing your location with the driver' },
      });
    })().catch((e) => Alert.alert('Tracking problem', e.message));
  }, [trackId, me?.id]);

  async function getGps() {
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (granted) return (await Location.getCurrentPositionAsync({})).coords;
    } catch {}
    Alert.alert('Turn on location and allow permission');
    return null;
  }
  async function find() {
    if (!f.problem || !f.place) return Alert.alert('Choose the problem and type the location');
    const c = await getGps();
    if (!c) return;
    const r = await db.rpc('nearby_mechanics', { my_lat: c.latitude, my_lng: c.longitude });
    if (!check(r)) return;
    if (!r.data.length) Alert.alert('No verified mechanic found');
    setF((old) => ({ ...old, gps: { lat: c.latitude, lng: c.longitude }, list: r.data }));
  }
  async function book(mechanic_id) {
    const job = { mechanic_id, problem: f.problem, place: f.place, ...f.gps };
    if (check(await db.from('jobs').insert(job))) { set('list')(null); load(); }
  }
  async function saveShop() {
    const c = await getGps();
    if (!c) return;
    const changes = { lat: c.latitude, lng: c.longitude };
    if (f.upi) changes.upi_id = f.upi.trim();
    if (f.charge) changes.visit_charge = Number(f.charge);
    if (check(await db.from('profiles').update(changes).eq('id', user.id))) { Alert.alert('Saved'); load(); }
  }
  const move = async (job, action) => { check(await db.rpc('move_job', { job, action })); load(); };

  let body;
  const phone = '+91' + (f.mobile || '').trim();
  if (!user) body = (<>
    <Input placeholder="10-digit mobile number" keyboardType="number-pad" maxLength={10} onChangeText={set('mobile')} />
    <Button title="Send OTP" onPress={async () => { if (check(await db.auth.signInWithOtp({ phone }))) set('sent')(true); }} />
    {f.sent && (<>
      <Input placeholder="Enter OTP" keyboardType="number-pad" onChangeText={set('otp')} />
      <Button title="Log in" onPress={async () => check(await db.auth.verifyOtp({ phone, token: f.otp, type: 'sms' }))} />
    </>)}
  </>);
  else if (!me) body = (<>
    <Button title="I am a driver" on={f.role === 'driver'} onPress={() => set('role')('driver')} />
    <Button title="I am a mechanic" on={f.role === 'mechanic'} onPress={() => set('role')('mechanic')} />
    <Input placeholder="Name" onChangeText={set('name')} />
    <Input placeholder="Phone" keyboardType="phone-pad" onChangeText={set('phone')} />
    <Button title="Save" onPress={async () => {
      if (check(await db.from('profiles').insert({ id: user.id, role: f.role, name: f.name, phone: f.phone }))) load();
    }} />
  </>);
  else body = (<>
    <Text>{me.name} ({me.role})</Text>
    {me.role === 'mechanic' && !me.verified && <Text>Waiting for admin to verify you.</Text>}
    {me.role === 'mechanic' && (<>
      <Input placeholder={`Visit charge ₹${me.visit_charge}`} keyboardType="number-pad" onChangeText={set('charge')} />
      <Input placeholder={me.upi_id || 'Your UPI ID'} autoCapitalize="none" onChangeText={set('upi')} />
      <Button title="Save my charge and current location" on={false} onPress={saveShop} />
    </>)}
    {me.role === 'driver' && jobs.length === 0 && (<>
      {PROBLEMS.map((p) => <Button key={p} title={p} on={f.problem === p} onPress={() => set('problem')(p)} />)}
      <Input placeholder="Highway, km stone or dhaba" onChangeText={set('place')} />
      <Button title="Find nearby mechanics" onPress={find} />
      {f.list?.map((m) => <Button key={m.id} on={false} title={`Book ${m.name}: ${m.km} km, visit ₹${m.visit_charge}, ${m.stars ? m.stars + '★' : 'new'}`} onPress={() => book(m.id)} />)}
    </>)}
    {jobs.map((j) => {
      const other = me.role === 'driver' ? j.mechanic : j.driver;
      return (<ScrollView key={j.id} scrollEnabled={false} style={{ borderWidth: 1, borderRadius: 8, padding: 12, marginVertical: 8 }}>
        <Text style={{ fontSize: 18, fontWeight: 'bold' }}>{j.problem}</Text>
        <Text>{j.place} ({j.status})</Text>
        <Text>Visit charge ₹{j.visit_charge}. Repair cost extra.</Text>
        {other && <Button title={`Call ${other.name}`} onPress={() => Linking.openURL(`tel:${other.phone}`)} />}
        {me.role === 'mechanic' && j.lat != null && <Button title="Open map" on={false} onPress={() => Linking.openURL(`https://maps.google.com/?q=${j.lat},${j.lng}`)} />}
        {me.role === 'mechanic' && j.status === 'waiting' && <Button title="Accept job" onPress={() => move(j.id, 'accept')} />}
        {me.role === 'mechanic' && j.status === 'accepted' && (<>
          <Input placeholder="Total bill in ₹" keyboardType="number-pad" onChangeText={set('bill' + j.id)} />
          <Button title="Repair done" onPress={async () => {
            const bill = Number(f['bill' + j.id]);
            if (!Number.isInteger(bill) || bill < 1) return Alert.alert('Enter the bill amount');
            check(await db.rpc('finish', { job: j.id, bill })); load();
          }} />
        </>)}
        {me.role === 'driver' && j.status !== 'done' && <Button title="Cancel request" on={false} onPress={() => move(j.id, 'cancel')} />}
        {j.status === 'accepted' && j.lat != null && j.mech_lat != null && (<>
          <Text style={{ fontWeight: 'bold', marginVertical: 6 }}>{eta(j)}</Text>
          <MapView style={{ height: 220 }} initialRegion={{ latitude: j.lat, longitude: j.lng,
            latitudeDelta: Math.abs(j.mech_lat - j.lat) * 2.5 + 0.02, longitudeDelta: Math.abs(j.mech_lng - j.lng) * 2.5 + 0.02 }}>
            <Marker coordinate={{ latitude: j.lat, longitude: j.lng }} title="Truck" />
            <Marker coordinate={{ latitude: j.mech_lat, longitude: j.mech_lng }} title="Mechanic" pinColor="blue" />
          </MapView>
        </>)}
        {j.status === 'done' && (<>
          <Text style={{ fontSize: 18 }}>Bill ₹{j.amount} {j.paid ? '(paid)' : ''}</Text>
          {me.role === 'mechanic' ? <Button title="I received the payment" onPress={async () => { check(await db.rpc('confirm_paid', { job: j.id })); load(); }} />
          : (<>
          {!j.paid && j.mechanic?.upi_id && <Button title="Pay by UPI" onPress={() => Linking.openURL(
            `upi://pay?pa=${encodeURIComponent(j.mechanic.upi_id)}&pn=${encodeURIComponent(j.mechanic.name)}&am=${j.amount}&cu=INR`)
            .catch(() => Alert.alert('No UPI app found'))} />}
          <Text>Pay first (UPI or cash), then rate</Text>
          {[5, 4, 3, 2, 1].map((n) => <Button key={n} title={'★'.repeat(n)} on={false}
            onPress={async () => { check(await db.rpc('rate', { job: j.id, stars: n })); load(); }} />)}
          </>)}
        </>)}
      </ScrollView>);
    })}
    <Button title="Log out" on={false} onPress={async () => { await stopTracking(); await db.from('push_tokens').delete().eq('user_id', user.id); db.auth.signOut(); setMe(null); setJobs([]); }} />
  </>);

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingTop: 60 }} style={{ backgroundColor: '#fff' }}>
      <Text style={{ fontSize: 30, fontWeight: 'bold', marginBottom: 12 }}>Truck Help</Text>
      {body}
    </ScrollView>
  );
}
