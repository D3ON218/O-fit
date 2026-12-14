import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

import { C } from '@/theme';

/**
 * Landing route for ofit://auth-callback (email confirmation and Google sign-in).
 * The account provider reads the tokens from the link; this screen just steps back to where the user was.
 */
export default function AuthCallback() {
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);
  return <View style={{ flex: 1, backgroundColor: C.bosque }} />;
}
