import React from 'react';
import { View, StyleSheet, Platform, Image as RNImage } from 'react-native';
import { Image as ExpoImage } from 'expo-image';

// Bundled asset (native)
const SWIQ_LOGO = require('../assets/branding/swiq_app_icon.png');
// CDN URL (web — known-good direct URL, avoids RN-Web's asset registry issue)
const SWIQ_LOGO_WEB = 'https://customer-assets.emergentagent.com/job_wait-status-live/artifacts/u02zxmjr_IMG_5530.PNG';

interface Props {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;
  rounded?: boolean;
  shadow?: boolean;
  testID?: string;
}

const SIZE_MAP = { xs: 28, sm: 40, md: 56, lg: 88, xl: 140 };

// On web, render a literal <img> tag via createElement — this bypasses
// RN-Web's asset registry (which silently fails under expo-router SSG).
function WebImg({ size }: { size: number }) {
  return React.createElement('img', {
    src: SWIQ_LOGO_WEB,
    width: size,
    height: size,
    alt: 'SWIQ',
    style: {
      width: size,
      height: size,
      objectFit: 'contain',
      display: 'block',
    },
  });
}

export default function SwiqLogo({ size = 'md', rounded = true, shadow = false, testID }: Props) {
  const dim = typeof size === 'number' ? size : SIZE_MAP[size];
  const radius = rounded ? dim * 0.22 : 0;

  return (
    <View
      testID={testID || 'swiq-logo'}
      style={[
        styles.wrap,
        {
          width: dim,
          height: dim,
          borderRadius: radius,
          overflow: 'hidden',
        },
        shadow && styles.shadow,
      ]}
    >
      {Platform.OS === 'web' ? (
        <WebImg size={dim} />
      ) : (
        <ExpoImage
          source={SWIQ_LOGO}
          style={{ width: dim, height: dim }}
          contentFit="contain"
          transition={200}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  shadow: {
    shadowColor: '#0E2E8A',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
});
