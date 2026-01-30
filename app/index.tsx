import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { io } from 'socket.io-client';
import { styles, themes } from './style/style';

const socket = io('https://nfp.techsize.com.br', {
  transports: ['websocket'],
  autoConnect: true,
});

type Theme = 'dark' | 'light';
type Screen = 'qrConnect' | 'list';

interface NFItem {
  id: string;
  code: string;
  timestamp: number;
}

const STORAGE_KEY = '@nf_manager_items';
const CONNECTION_KEY = '@nf_manager_connected_token';

export default function App() {
  const [theme, setTheme] = useState<Theme>('dark');
  const [screen, setScreen] = useState<Screen>('qrConnect');
  const [isConnected, setIsConnected] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [items, setItems] = useState<NFItem[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [fabScale] = useState(new Animated.Value(1));
  const [connectedToken, setConnectedToken] = useState<string | null>(null);

  const t = themes[theme];

  const loadData = useCallback(async () => {
    try {
      const [storedItems, storedToken] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY),
        AsyncStorage.getItem(CONNECTION_KEY),
      ]);

      if (storedItems) setItems(JSON.parse(storedItems));

      if (storedToken) {
        setConnectedToken(storedToken);
        setIsConnected(true);
        setScreen('list');
        socket.emit('mobile-connect-to-pc', storedToken);
      }
    } catch (error) {
      console.error('Error loading data:', error);
    }
  }, []);

  useEffect(() => {
    loadData();

    socket.on('connection-confirmed', async (data) => {
      await AsyncStorage.setItem(CONNECTION_KEY, data.token);
      setConnectedToken(data.token);
      setIsConnected(true);
      setScreen('list');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    });

    socket.on('connection-error', (msg) => {
      Alert.alert('Erro', msg);
    });

    return () => {
      socket.off('connection-confirmed');
      socket.off('connection-error');
    };
  }, [loadData]);

  const saveItems = async (newItems: NFItem[]) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newItems));
      setItems(newItems);
    } catch (error) {
      console.error('Error saving items:', error);
    }
  };

  const handleConnectionScan = ({ data }: { data: string }) => {
    if (!data) return;
    setIsScanning(false);
    const token = data.trim().toUpperCase();
    socket.emit('mobile-connect-to-pc', token);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  };

  const handleNFScan = async ({ data }: { data: string }) => {
    setIsScanning(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    const code = extractNFCode(data);

    if (code) {
      const exists = items.some((item) => item.code === code);
      if (exists) {
        Alert.alert('Aviso', 'Esta nota fiscal já foi adicionada.');
        return;
      }

      const newItem: NFItem = {
        id: Date.now().toString(),
        code,
        timestamp: Date.now(),
      };

      const newItems = [newItem, ...items];
      await saveItems(newItems);
    } else {
      Alert.alert('Erro', 'QR Code inválido para Nota Fiscal.');
    }
  };

  const extractNFCode = (data: string): string | null => {
    if (data.includes('p=')) {
      const key = data.split('p=')[1]?.split('|')[0]?.replace(/\D/g, '');
      if (key && key.length >= 20) return key;
    }
    const numeric = data.replace(/\D/g, '');
    if (numeric.length >= 20) return numeric;
    if (data.includes('-') || data.includes('/')) return data;
    return null;
  };

  const handleSendAll = async () => {
    if (items.length === 0 || !connectedToken) return;
    setIsSending(true);

    socket.emit('send-invoices', {
      token: connectedToken,
      items: items,
    });

    setTimeout(async () => {
      await saveItems([]);
      setIsSending(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Sucesso', 'Notas enviadas para o PC!');
    }, 1000);
  };

  const handleDisconnect = async () => {
    Alert.alert('Desconectar', 'Deseja realmente desconectar o dispositivo?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desconectar',
        style: 'destructive',
        onPress: async () => {
          await AsyncStorage.removeItem(CONNECTION_KEY);
          setIsConnected(false);
          setConnectedToken(null);
          setScreen('qrConnect');
        },
      },
    ]);
  };

  const handleDeleteItem = (id: string) => {
    Alert.alert('Remover', 'Deseja remover esta nota da lista?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          const newItems = items.filter((item) => item.id !== id);
          await saveItems(newItems);
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        },
      },
    ]);
  };

  const animateFab = () => {
    Animated.sequence([
      Animated.timing(fabScale, { toValue: 0.9, duration: 100, useNativeDriver: true }),
      Animated.timing(fabScale, { toValue: 1, duration: 100, useNativeDriver: true }),
    ]).start();
  };

  const toggleTheme = () => setTheme(theme === 'dark' ? 'light' : 'dark');

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (isScanning) {
    return (
      <View style={styles.cameraContainer}>
        <StatusBar barStyle="light-content" />
        <CameraView
          style={StyleSheet.absoluteFill}
          onBarcodeScanned={isConnected ? handleNFScan : handleConnectionScan}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        />
        <View style={styles.scannerOverlay}>
          <View style={styles.scannerTop} />
          <View style={styles.scannerMiddle}>
            <View style={styles.scannerSide} />
            <View style={styles.scannerFrame}>
              <View style={[styles.corner, styles.cornerTL]} />
              <View style={[styles.corner, styles.cornerTR]} />
              <View style={[styles.corner, styles.cornerBL]} />
              <View style={[styles.corner, styles.cornerBR]} />
            </View>
            <View style={styles.scannerSide} />
          </View>
          <View style={styles.scannerBottom}>
            <Text style={styles.scannerText}>
              {isConnected ? 'Aponte para a Nota Fiscal' : 'Aponte para o Token do PC'}
            </Text>
            <TouchableOpacity style={styles.cancelScanButton} onPress={() => setIsScanning(false)}>
              <Text style={styles.cancelScanText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  if (screen === 'qrConnect') {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: t.bg }]}>
        <StatusBar barStyle={theme === 'dark' ? 'light-content' : 'dark-content'} />
        <View style={[styles.header, { backgroundColor: t.bgSecondary, borderBottomColor: t.border }]}>
          <View style={styles.headerLeft}>
            <View style={[styles.appIcon, { backgroundColor: t.accent }]}>
              <Text style={styles.appIconText}>TN</Text>
            </View>
            <Text style={[styles.headerTitle, { color: t.textHeader }]}>TechSize Notas</Text>
          </View>
          <TouchableOpacity onPress={toggleTheme} style={[styles.themeButton, { backgroundColor: t.bgTertiary }]}>
            <Text style={{ fontSize: 18 }}>{theme === 'dark' ? '☀️' : '🌙'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.centerContent}>
          <View style={[styles.qrPlaceholder, { backgroundColor: t.bgSecondary, borderColor: t.border }]}>
            <Text style={{ fontSize: 50 }}>🔗</Text>
          </View>
          <Text style={[styles.titleText, { color: t.textHeader }]}>Conectar Dispositivo</Text>
          <Text style={[styles.subtitleText, { color: t.textMuted }]}>
            Escaneie o QR Code exibido no sistema desktop para conectar este dispositivo
          </Text>
          <TouchableOpacity
            style={[styles.primaryButton, { backgroundColor: t.accent }]}
            onPress={() => setIsScanning(true)}
          >
            <Text style={styles.buttonText}>Escanear QR Code</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: t.bg }]}>
      <StatusBar barStyle={theme === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={[styles.header, { backgroundColor: t.bgSecondary, borderBottomColor: t.border }]}>
        <View style={styles.headerLeft}>
          <View style={[styles.appIcon, { backgroundColor: t.accent }]}>
            <Text style={styles.appIconText}>NF</Text>
          </View>
          <View>
            <Text style={[styles.headerTitle, { color: t.textHeader }]}>Notas Fiscais</Text>
            <View style={styles.statusRow}>
              <View style={[styles.statusDot, { backgroundColor: t.success }]} />
              <Text style={[styles.statusText, { color: t.textMuted }]}>Conectado</Text>
            </View>
          </View>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity onPress={toggleTheme} style={[styles.iconButton, { backgroundColor: t.bgTertiary }]}>
            <Text>{theme === 'dark' ? '☀️' : '🌙'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleDisconnect} style={[styles.iconButton, { backgroundColor: t.bgTertiary }]}>
            <Text>🔌</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={[styles.counterBar, { backgroundColor: t.bgSecondary, borderBottomColor: t.border }]}>
        <Text style={[styles.counterText, { color: t.textMuted }]}>
          {items.length} {items.length === 1 ? 'nota' : 'notas'} na fila
        </Text>
      </View>

      {items.length === 0 ? (
        <View style={styles.emptyState}>
          <View style={[styles.emptyIcon, { backgroundColor: t.bgSecondary }]}>
            <Text style={{ fontSize: 40 }}>📄</Text>
          </View>
          <Text style={[styles.emptyTitle, { color: t.textHeader }]}>Nenhuma nota na fila</Text>
          <Text style={[styles.emptySubtitle, { color: t.textMuted }]}>
            Escaneie QR codes de notas fiscais para adicioná-las à lista
          </Text>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.listItem, { backgroundColor: t.card, borderColor: t.border }]}
              onLongPress={() => handleDeleteItem(item.id)}
              delayLongPress={500}
            >
              <View style={[styles.itemIcon, { backgroundColor: t.accent + '20' }]}>
                <Text style={{ fontSize: 20 }}>📄</Text>
              </View>
              <View style={styles.itemContent}>
                <Text style={[styles.itemCode, { color: t.textHeader }]} numberOfLines={1}>
                  {item.code}
                </Text>
                <Text style={[styles.itemDate, { color: t.textMuted }]}>
                  {formatDate(item.timestamp)}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.deleteButton, { backgroundColor: t.danger + '20' }]}
                onPress={() => handleDeleteItem(item.id)}
              >
                <Text style={{ color: t.danger, fontSize: 16 }}>✕</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          )}
        />
      )}

      <TouchableOpacity
        style={[styles.scanFab, { backgroundColor: t.accent }]}
        onPress={() => setIsScanning(true)}
      >
        <Text style={styles.fabIcon}>📷</Text>
      </TouchableOpacity>

      {items.length > 0 && (
        <Animated.View style={[styles.sendFabContainer, { transform: [{ scale: fabScale }] }]}>
          <TouchableOpacity
            style={[styles.sendFab, { backgroundColor: t.success }]}
            onPress={() => {
              animateFab();
              handleSendAll();
            }}
            disabled={isSending}
          >
            {isSending ? (
              <Text style={styles.fabText}>Enviando...</Text>
            ) : (
              <>
                <Text style={styles.fabIcon}>📤</Text>
                <Text style={styles.fabText}>Enviar ({items.length})</Text>
              </>
            )}
          </TouchableOpacity>
        </Animated.View>
      )}
    </SafeAreaView>
  );
}