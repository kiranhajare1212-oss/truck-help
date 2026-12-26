# Truck Help: setup
1. Install Node.js (LTS) on a computer, and Expo Go on your Android phone.
2. Create a free project at supabase.com. In SQL Editor, paste all of database.sql and run it. Then run upgrade.sql and then upgrade2.sql the same way.
3. In Authentication settings for Email, turn off "Confirm email" (testing only).
4. In a terminal:
   npx create-expo-app@latest truckhelp --template blank
   cd truckhelp
   npx expo install @supabase/supabase-js @react-native-async-storage/async-storage react-native-url-polyfill expo-location react-native-maps
5. Replace App.js with the one from this zip. Paste your project URL and anon key in it.
   Never put the service_role key in the app.
6. Run: npx expo start   then scan the QR code with Expo Go.
7. To verify a mechanic: Supabase > Table Editor > profiles > set verified = true.
