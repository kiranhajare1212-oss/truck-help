import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Text, TextInput, TouchableOpacity } from 'react-native';

// Paste your Supabase project URL and anon (public) key here
const db = createClient('YOUR_SUPABASE_URL', 'YOUR_ANON_KEY', {
  auth: { storage: AsyncStorage, persistSession: true, detectSessionInUrl: false },
});
const PROBLEMS = ['Tyre / puncture', 'Engine', 'Electrical / battery', 'Brake', 'Towing'];

const Button = ({ title, onPress, on = true }) => (
  <TouchableOpacity onPress={onPress} style={{ backgroundColor: on ? '#ffc400' : '#ddd', padding: 14, borderRadius: 8, marginVertical: 5 }}>
    <Text style={{ fontWeight: 'bold', textAlign: 'center' }}>{title}</Text>
  </TouchableOpacity>
);
const Input = (props) => (
  <TextInput {...props} placeholderTextColor="#777" style={{ borderWidth: 1, borderColor: '#999', borderRadius: 8, padding: 12, marginVertical: 5, color: '#111' }} />
);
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
      .select('*, driver:profiles!jobs_driver_id_fkey(name,phone), mechanic:profiles!jobs_mechanic_id_fkey(name,phone)')
      .in('status', ['waiting', 'accepted']).order('created_at', { ascending: false });
    if (j.data) setJobs(j.data);
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [user]);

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
    if (f.charge) changes.visit_charge = Number(f.charge);
    if (check(await db.from('profiles').update(changes).eq('id', user.id))) { Alert.alert('Saved'); load(); }
  }
  const move = async (job, action) => { check(await db.rpc('move_job', { job, action })); load(); };

  let body;
  if (!user) body = (<>
    <Input placeholder="Email" autoCapitalize="none" keyboardType="email-address" onChangeText={set('email')} />
    <Input placeholder="Password (6+ characters)" secureTextEntry onChangeText={set('password')} />
    <Button title="Log in" onPress={async () => check(await db.auth.signInWithPassword({ email: f.email, password: f.password }))} />
    <Button title="Create account" on={false} onPress={async () => check(await db.auth.signUp({ email: f.email, password: f.password }))} />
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
      <Button title="Save my charge and current location" on={false} onPress={saveShop} />
    </>)}
    {me.role === 'driver' && jobs.length === 0 && (<>
      {PROBLEMS.map((p) => <Button key={p} title={p} on={f.problem === p} onPress={() => set('problem')(p)} />)}
      <Input placeholder="Highway, km stone or dhaba" onChangeText={set('place')} />
      <Button title="Find nearby mechanics" onPress={find} />
      {f.list?.map((m) => <Button key={m.id} on={false} title={`Book ${m.name}: ${m.km} km, visit ₹${m.visit_charge}`} onPress={() => book(m.id)} />)}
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
        {me.role === 'mechanic' && j.status === 'accepted' && <Button title="Repair done" onPress={() => move(j.id, 'done')} />}
        {me.role === 'driver' && <Button title="Cancel request" on={false} onPress={() => move(j.id, 'cancel')} />}
      </ScrollView>);
    })}
    <Button title="Log out" on={false} onPress={() => { db.auth.signOut(); setMe(null); setJobs([]); }} />
  </>);

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingTop: 60 }} style={{ backgroundColor: '#fff' }}>
      <Text style={{ fontSize: 30, fontWeight: 'bold', marginBottom: 12 }}>Truck Help</Text>
      {body}
    </ScrollView>
  );
}
