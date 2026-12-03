import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { View } from 'react-native';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { DriveProvider, useDrive } from '../../src/DriveProvider';
import { NoticesProvider, useNotices } from '../../src/NoticesProvider';
import { tabActiveTint, theme } from '../../src/theme';
import { NoticeAnnouncer, RideAnnouncer } from '../../src/voice/Announcers';
import { CaptionBar } from '../../src/voice/CaptionBar';
import { VoiceProvider } from '../../src/voice/VoiceProvider';

type IconName = ComponentProps<typeof Ionicons>['name'];

function tabIcon(name: IconName) {
  return ({ color, size }: { color: ColorValue; size: number }) => (
    <Ionicons name={name} size={size} color={color} />
  );
}

function TabsWithBadge() {
  const { unseen } = useNotices();
  const { openCount } = useDrive();
  return (
    <View style={{ flex: 1 }}>
      <CaptionBar />
      <RideAnnouncer />
      <NoticeAnnouncer />
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: theme.background },
          headerTintColor: theme.textPrimary,
          headerShadowVisible: false,
          tabBarStyle: { backgroundColor: theme.surface, borderTopColor: theme.border },
          tabBarActiveTintColor: tabActiveTint,
          tabBarInactiveTintColor: theme.textSecondary,
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Ride', tabBarIcon: tabIcon('car-outline') }} />
        <Tabs.Screen
          name="drive"
          options={{
            title: 'Drive',
            tabBarIcon: tabIcon('speedometer-outline'),
            ...(openCount > 0 ? { tabBarBadge: openCount } : {}),
            tabBarAccessibilityLabel:
              openCount > 0 ? `Drive, ${openCount} waiting for an answer` : 'Drive',
          }}
        />
        <Tabs.Screen
          name="trips"
          options={{ title: 'Trips', tabBarIcon: tabIcon('time-outline') }}
        />
        <Tabs.Screen
          name="updates"
          options={{
            title: 'Updates',
            tabBarIcon: tabIcon('notifications-outline'),
            ...(unseen > 0 ? { tabBarBadge: unseen } : {}),
            tabBarAccessibilityLabel: unseen > 0 ? `Updates, ${unseen} new` : 'Updates',
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{ title: 'Profile', tabBarIcon: tabIcon('person-outline') }}
        />
      </Tabs>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <VoiceProvider>
      <NoticesProvider>
        <DriveProvider>
          <TabsWithBadge />
        </DriveProvider>
      </NoticesProvider>
    </VoiceProvider>
  );
}
