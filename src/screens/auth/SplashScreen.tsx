import React, { useEffect, useRef, useState } from 'react';
import { Animated, View, Image, StyleSheet, ActivityIndicator, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';
import { AuthStackParamList } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { COLORS } from '../../constants/colors';
import { SPLASH_FACTS } from '../../constants/splashFacts';

type SplashScreenNavigationProp = StackNavigationProp<AuthStackParamList, 'Splash'>;

// Session restoration itself - waiting for Firebase, validating the current
// user, and refreshing the token if needed - all happens inside AuthContext's
// onIdTokenChanged listener before it ever reports isLoading: false. This
// screen's only job is to wait for that to settle and then navigate once,
// so there is exactly one place deciding when auth restoration is "done."
// Pick a random starting index so each launch feels fresh.
function randomIndex(length: number): number {
  return Math.floor(Math.random() * length);
}

// How long a rotating fact stays fully visible before the next fade begins.
const FACT_ROTATE_INTERVAL_MS = 3000;
// Fade-out/fade-in duration used both when swapping facts and on the final
// exit below. Unchanged from before - only the minimum display time changes.
const FADE_DURATION_MS = 400;
// Floor on how long the splash stays up even when auth restoration resolves
// almost instantly (e.g. a warm start with an already-valid cached Firebase
// token). Previously 1500ms, which - combined with the fixed 400ms exit delay
// below - could clear the splash at ~1.9s: before the first fact had even
// completed one FACT_ROTATE_INTERVAL_MS (3000ms) cycle, so users only ever
// saw a single fact flash by, sometimes cut off mid-fade. 4000ms guarantees
// at least one full rotation (3000ms) plus its fade-in (ending at 3800ms) has
// finished - landing the cutoff in the next fact's steady state, never
// mid-transition - while keeping total presentation (this + the 400ms exit
// delay = ~4.4s) inside the ~3-5s target. This is purely a display-time floor:
// when auth restoration legitimately takes longer, the screen already stays
// up until isLoading/firebaseReady say the app is ready (see the effect
// below) - that behavior is unchanged.
const MIN_DISPLAY_TIME_MS = 4000;

export default function SplashScreen() {
  const navigation = useNavigation<SplashScreenNavigationProp>();
  const { isLoading, isAuthenticated, keepLoggedIn, firebaseReady } = useAuth();
  const [statusText, setStatusText] = useState('Just a moment while we restore your secure session.');
  const [minDisplayTimeElapsed, setMinDisplayTimeElapsed] = useState(false);

  // ── Rotating facts ──────────────────────────────────────────────────────────
  const [factIndex, setFactIndex] = useState(() => randomIndex(SPLASH_FACTS.length));
  const fadeAnim = useRef(new Animated.Value(1)).current;
  // Track whether we should keep rotating (stop as soon as navigation begins).
  const rotatingRef = useRef(true);

  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval>;

    const rotateFact = () => {
      if (!rotatingRef.current) return;
      // Fade out → swap fact → fade in.
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: FADE_DURATION_MS,
        useNativeDriver: true,
      }).start(() => {
        if (!rotatingRef.current) return;
        setFactIndex((prev) => {
          // Advance by a non-zero step to avoid showing the same fact twice.
          const next = (prev + 1 + Math.floor(Math.random() * (SPLASH_FACTS.length - 1))) % SPLASH_FACTS.length;
          return next;
        });
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: FADE_DURATION_MS,
          useNativeDriver: true,
        }).start();
      });
    };

    intervalId = setInterval(rotateFact, FACT_ROTATE_INTERVAL_MS);

    return () => {
      rotatingRef.current = false;
      clearInterval(intervalId);
    };
  }, [fadeAnim]);

  // ── Auth status text ────────────────────────────────────────────────────────
  // Minimum display time keeps the splash from flashing on/off on fast warm starts.
  useEffect(() => {
    const timer = setTimeout(() => setMinDisplayTimeElapsed(true), MIN_DISPLAY_TIME_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!firebaseReady) {
      setStatusText('Just a moment while we restore your secure session.');
      return;
    }
    if (isAuthenticated && keepLoggedIn) {
      setStatusText('Welcome back!');
    }
  }, [firebaseReady, isAuthenticated, keepLoggedIn]);

  useEffect(() => {
    if (isLoading || !firebaseReady || !minDisplayTimeElapsed) return;

    // Stop rotating the moment we decide to navigate.
    rotatingRef.current = false;

    const destination = isAuthenticated ? 'MainApp' : 'SignIn';
    const timer = setTimeout(() => {
      if (destination === 'MainApp') {
        navigation.getParent()?.navigate('MainApp');
      } else {
        navigation.replace('SignIn');
      }
    }, FADE_DURATION_MS);

    return () => clearTimeout(timer);
  }, [isLoading, firebaseReady, minDisplayTimeElapsed, isAuthenticated, navigation]);

  return (
    <View style={styles.container}>
      <Image
        source={require('../../../assets/images/xslogo.png')}
        style={styles.logo}
        resizeMode="contain"
      />
      <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      <Text style={styles.statusText}>{statusText}</Text>

      {/* Rotating application fact */}
      <Animated.Text
        style={[styles.factText, { opacity: fadeAnim }]}
        accessibilityLabel={`Did you know: ${SPLASH_FACTS[factIndex]}`}
        accessibilityLiveRegion="polite"
      >
        {SPLASH_FACTS[factIndex]}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  logo: {
    width: 150,
    height: 150,
  },
  loader: {
    marginTop: 30,
  },
  statusText: {
    color: '#000000',
    fontSize: 14,
    marginTop: 20,
    opacity: 0.8,
    textAlign: 'center',
  },
  factText: {
    color: '#000000',
    fontSize: 13,
    marginTop: 32,
    opacity: 0.55,
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 36,
  },
});
