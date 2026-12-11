import React from 'react';

const host =
  (tag: string) =>
  (props: any = {}) =>
    React.createElement(tag, { 'data-rn': tag }, props.children);

export const View = host('div');
export const Text = host('span');
export const TouchableOpacity = host('button');
export const ScrollView = host('div');
export const KeyboardAvoidingView = host('div');

export const TextInput = (props: any = {}) =>
  React.createElement('input', {
    'data-rn': 'TextInput',
    defaultValue: props.value || '',
    placeholder: props.placeholder || '',
  });

export const Image = () => React.createElement('img', { 'data-rn': 'Image', alt: 'mobile-img' });

export const Modal = (props: any = {}) =>
  props.visible ? React.createElement('div', { 'data-rn': 'Modal' }, props.children) : null;

export const ActivityIndicator = () =>
  React.createElement('span', { 'data-rn': 'ActivityIndicator' }, 'Loading');

export const FlatList = (props: any = {}) => {
  const items = Array.isArray(props.data) ? props.data : [];
  if (items.length === 0 && props.ListEmptyComponent) {
    return React.createElement('div', { 'data-rn': 'FlatList-empty' }, props.ListEmptyComponent);
  }
  return React.createElement(
    'div',
    { 'data-rn': 'FlatList' },
    items.map((item: any, index: number) =>
      React.createElement(
        'div',
        { key: props.keyExtractor ? props.keyExtractor(item, index) : index },
        props.renderItem ? props.renderItem({ item, index }) : null
      )
    )
  );
};

export const StyleSheet = {
  create: <T extends Record<string, any>>(styles: T): T => styles,
};

export const Platform = {
  OS: 'ios',
  select: <T>(obj: { ios?: T; android?: T; default?: T }): T | undefined => obj.ios ?? obj.default,
};

export const Alert = {
  alert: (..._args: any[]) => {},
};

export const Share = {
  share: async () => ({ action: 'sharedAction' }),
};

// react-native-safe-area-context
export const SafeAreaView = (props: any = {}) =>
  React.createElement('div', { 'data-rn': 'SafeAreaView' }, props.children);

// @expo/vector-icons
export const Ionicons = (props: any = {}) =>
  React.createElement('i', { 'data-ionicon': props.name || 'icon' });

// expo-image-picker
export const requestMediaLibraryPermissionsAsync = async () => ({ status: 'granted' });
export const requestCameraPermissionsAsync = async () => ({ status: 'granted' });
export const launchImageLibraryAsync = async () => ({ canceled: true, assets: [] });
export const launchCameraAsync = async () => ({ canceled: true, assets: [] });

// @react-navigation/*
export const NavigationContainer = (props: any = {}) =>
  React.createElement('div', { 'data-nav': 'NavigationContainer' }, props.children);

export const createNativeStackNavigator = () => ({
  Navigator: (props: any = {}) => React.createElement('div', { 'data-nav': 'Stack' }, props.children),
  Screen: (props: any = {}) => React.createElement('div', { 'data-screen': props.name }),
});

export const createBottomTabNavigator = () => ({
  Navigator: (props: any = {}) => React.createElement('div', { 'data-nav': 'Tabs' }, props.children),
  Screen: (props: any = {}) => React.createElement('div', { 'data-tab': props.name }),
});

// @react-native-async-storage/async-storage
const memoryStore = new Map<string, string>();
export const asyncStorageShim = {
  getItem: async (k: string) => memoryStore.get(k) ?? null,
  setItem: async (k: string, v: string) => {
    memoryStore.set(k, v);
  },
  removeItem: async (k: string) => {
    memoryStore.delete(k);
  },
  clear: async () => {
    memoryStore.clear();
  },
};

export default asyncStorageShim;
