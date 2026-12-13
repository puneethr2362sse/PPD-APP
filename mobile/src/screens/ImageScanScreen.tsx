import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { useAuth } from '../context/AuthContext';
import { useHistory } from '../context/HistoryContext';
import { api } from '../services/api';

// Stay well under Vercel's 4.5 MB serverless request payload limit after JSON + Base64 encoding
const MAX_VERCEL_SAFE_DATAURL_CHARS = 3_200_000;

const SAMPLE_IMAGES = [
  {
    name: 'paris_landmark_sample.jpg',
    label: 'Landmark Photo Sample',
    type: 'FAKE' as const,
    url: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=800&auto=format&fit=crop&q=80',
    description: 'Urban landmark photo for provenance & context inspection.',
  },
  {
    name: 'space_nebula_sample.jpg',
    label: 'Astronomy Photo Sample',
    type: 'REAL' as const,
    url: 'https://images.unsplash.com/photo-1614728894747-a83421e2b9c9?w=800&auto=format&fit=crop&q=80',
    description: 'Space imagery sample for metadata and claim verification.',
  },
];

async function compressAndEncodeImage(
  uri: string,
  width?: number,
  height?: number
): Promise<{ dataUrl: string; width: number; height: number }> {
  const resizeAction =
    width && height
      ? width >= height && width > 1400
        ? [{ resize: { width: 1400 } }]
        : height > width && height > 1400
          ? [{ resize: { height: 1400 } }]
          : []
      : [{ resize: { width: 1280 } }];

  const firstPass = await ImageManipulator.manipulateAsync(uri, resizeAction, {
    compress: 0.78,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });

  if (!firstPass.base64) {
    throw new Error('Could not encode selected image as Base64.');
  }

  let dataUrl = `data:image/jpeg;base64,${firstPass.base64}`;
  let finalWidth = firstPass.width;
  let finalHeight = firstPass.height;

  if (dataUrl.length > MAX_VERCEL_SAFE_DATAURL_CHARS) {
    const secondPass = await ImageManipulator.manipulateAsync(
      firstPass.uri,
      [{ resize: { width: 1024 } }],
      {
        compress: 0.6,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      }
    );
    if (!secondPass.base64) {
      throw new Error('Could not compress selected image for upload.');
    }
    dataUrl = `data:image/jpeg;base64,${secondPass.base64}`;
    finalWidth = secondPass.width;
    finalHeight = secondPass.height;
  }

  if (dataUrl.length > 4_100_000) {
    throw new Error(
      'Image payload exceeds Vercel 4.5MB limit even after compression. Please select a smaller image.'
    );
  }

  return { dataUrl, width: finalWidth, height: finalHeight };
}

export const ImageScanScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const [selectedImage, setSelectedImage] = useState<{
    uri: string;
    dataUrl?: string;
    width?: number;
    height?: number;
    name: string;
  } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [scanning, setScanning] = useState(false);

  const { currentUser } = useAuth();
  const { addScan } = useHistory();

  const processPickedAsset = async (
    asset: ImagePicker.ImagePickerAsset,
    fallbackName: string
  ) => {
    setPreparing(true);
    try {
      const prepared = await compressAndEncodeImage(
        asset.uri,
        asset.width || undefined,
        asset.height || undefined
      );
      setSelectedImage({
        uri: asset.uri,
        dataUrl: prepared.dataUrl,
        width: prepared.width,
        height: prepared.height,
        name: asset.fileName || fallbackName,
      });
    } catch (err: any) {
      if (asset.base64 && asset.base64.length <= MAX_VERCEL_SAFE_DATAURL_CHARS) {
        const mime = asset.mimeType || 'image/jpeg';
        setSelectedImage({
          uri: asset.uri,
          dataUrl: `data:${mime};base64,${asset.base64}`,
          width: asset.width || undefined,
          height: asset.height || undefined,
          name: asset.fileName || fallbackName,
        });
      } else {
        Alert.alert(
          'Image Preparation Error',
          err?.message || 'Unable to process selected image.'
        );
      }
    } finally {
      setPreparing(false);
    }
  };

  const pickImageFromGallery = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Denied', 'Photo library permissions are required to select images.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.85,
      base64: true,
    });

    if (!result.canceled && result.assets[0]) {
      await processPickedAsset(result.assets[0], 'photo_upload.jpg');
    }
  };

  const takePhotoWithCamera = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Denied', 'Camera permissions are required to take photos.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: false,
      quality: 0.85,
      base64: true,
    });

    if (!result.canceled && result.assets[0]) {
      await processPickedAsset(result.assets[0], 'camera_capture.jpg');
    }
  };

  const handleSelectSample = (sample: (typeof SAMPLE_IMAGES)[0]) => {
    setSelectedImage({
      uri: sample.url,
      name: sample.name,
    });
  };

  const handleScan = async () => {
    if (!selectedImage) {
      Alert.alert('No Image', 'Please pick or take a photo first.');
      return;
    }

    setScanning(true);
    try {
      let finalDataUrl = selectedImage.dataUrl;
      let finalWidth = selectedImage.width;
      let finalHeight = selectedImage.height;

      if (!finalDataUrl) {
        const prepared = await compressAndEncodeImage(selectedImage.uri);
        finalDataUrl = prepared.dataUrl;
        finalWidth = prepared.width;
        finalHeight = prepared.height;
      }

      if (!finalDataUrl || !finalDataUrl.startsWith('data:image/')) {
        throw new Error('Invalid image encoding. Please re-select the image.');
      }

      const payload: Record<string, any> = {
        name: selectedImage.name,
        dataUrl: finalDataUrl,
        ...(finalWidth ? { width: finalWidth } : {}),
        ...(finalHeight ? { height: finalHeight } : {}),
      };
      if (currentUser?.email) {
        payload.email = currentUser.email;
      }

      const res = await api.post('/verify/image', payload);
      if (res.success && res.result) {
        addScan(res.result);
        navigation.navigate('Result', { result: res.result });
      } else {
        Alert.alert('Scan Failed', res.error || 'Could not verify image.');
      }
    } catch (err: any) {
      Alert.alert(
        'Image Verification Error',
        err?.message || 'Could not reach image verification server.'
      );
    } finally {
      setScanning(false);
    }
  };

  const canGoBack = Boolean(navigation?.canGoBack?.());

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          {canGoBack ? (
            <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
              <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 34 }} />
          )}
          <Text style={styles.headerTitle}>Image &amp; Deepfake Forensics</Text>
          <View style={{ width: 34 }} />
        </View>

        {/* Upload / Preview Card */}
        <View style={styles.card}>
          {preparing ? (
            <View style={styles.pickerBox}>
              <ActivityIndicator size="large" color="#818cf8" />
              <Text style={[styles.pickerTitle, { marginTop: 12 }]}>Optimizing Image...</Text>
              <Text style={styles.pickerSub}>
                Resizing and encoding safely for mobile upload.
              </Text>
            </View>
          ) : !selectedImage ? (
            <View style={styles.pickerBox}>
              <View style={styles.pickerIconCircle}>
                <Ionicons name="scan" size={32} color="#818cf8" />
              </View>

              <Text style={styles.pickerTitle}>Select Image to Investigate</Text>
              <Text style={styles.pickerSub}>
                Upload screenshots or photos for OCR claim extraction, temporal context analysis, and provenance checks.
              </Text>

              <View style={styles.pickerActions}>
                <TouchableOpacity style={styles.galleryBtn} onPress={() => void pickImageFromGallery()}>
                  <Ionicons name="images" size={18} color="#FFFFFF" />
                  <Text style={styles.galleryText}>Photo Library</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.cameraBtn} onPress={() => void takePhotoWithCamera()}>
                  <Ionicons name="camera" size={18} color="#090D16" />
                  <Text style={styles.cameraText}>Take Photo</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.previewBox}>
              <View style={styles.imageWrapper}>
                <Image
                  source={{ uri: selectedImage.uri }}
                  style={styles.previewImage}
                  resizeMode="contain"
                />
                <TouchableOpacity style={styles.removeBtn} onPress={() => setSelectedImage(null)}>
                  <Ionicons name="close-circle" size={24} color="#f43f5e" />
                </TouchableOpacity>
              </View>

              <View style={styles.previewMeta}>
                <Ionicons name="image-outline" size={14} color="#818cf8" />
                <Text style={styles.metaText} numberOfLines={1}>
                  {selectedImage.name}
                  {selectedImage.width && selectedImage.height
                    ? ` (${selectedImage.width}x${selectedImage.height})`
                    : ''}
                </Text>
              </View>

              <View style={styles.previewActions}>
                <TouchableOpacity
                  style={styles.changeBtn}
                  onPress={() => void pickImageFromGallery()}
                  disabled={scanning}
                >
                  <Text style={styles.changeText}>Change Photo</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.scanBtn, scanning && styles.btnDisabled]}
                  onPress={() => void handleScan()}
                  disabled={scanning}
                >
                  {scanning ? (
                    <ActivityIndicator color="#090D16" size="small" />
                  ) : (
                    <>
                      <Ionicons name="search" size={16} color="#090D16" />
                      <Text style={styles.scanBtnText}>Verify Image</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* Sample Images */}
        <Text style={styles.sampleHeader}>Sample Images (Tap to load):</Text>

        <View style={styles.samplesList}>
          {SAMPLE_IMAGES.map((sample, idx) => (
            <TouchableOpacity
              key={idx}
              style={styles.sampleCard}
              onPress={() => handleSelectSample(sample)}
              activeOpacity={0.8}
            >
              <Image source={{ uri: sample.url }} style={styles.sampleThumb} />
              <View style={styles.sampleInfo}>
                <View style={styles.sampleTopRow}>
                  <Text
                    style={[
                      styles.sampleBadgeText,
                      { color: sample.type === 'REAL' ? '#34d399' : '#fb7185' },
                    ]}
                  >
                    {sample.label}
                  </Text>
                  <Text style={styles.loadText}>Load ↗</Text>
                </View>
                <Text style={styles.sampleDesc} numberOfLines={1}>
                  {sample.description}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#090D16',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  backBtn: {
    padding: 6,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  card: {
    backgroundColor: '#0F1626',
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: 20,
  },
  pickerBox: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  pickerIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 22,
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  pickerSub: {
    fontSize: 11,
    color: '#94a3b8',
    textAlign: 'center',
    paddingHorizontal: 16,
    marginBottom: 20,
    lineHeight: 16,
  },
  pickerActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  galleryBtn: {
    flex: 1,
    height: 46,
    backgroundColor: '#1e293b',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  galleryText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  cameraBtn: {
    flex: 1,
    height: 46,
    backgroundColor: '#818cf8',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cameraText: {
    color: '#090D16',
    fontSize: 13,
    fontWeight: '800',
  },
  previewBox: {
    gap: 12,
  },
  imageWrapper: {
    position: 'relative',
    height: 220,
    backgroundColor: '#090D16',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  removeBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: '#090D16',
    borderRadius: 14,
  },
  previewMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    fontSize: 11,
    color: '#cbd5e1',
    flex: 1,
  },
  previewActions: {
    flexDirection: 'row',
    gap: 10,
  },
  changeBtn: {
    flex: 1,
    height: 46,
    backgroundColor: '#1e293b',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeText: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '700',
  },
  scanBtn: {
    flex: 1.5,
    height: 46,
    backgroundColor: '#818cf8',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  scanBtnText: {
    color: '#090D16',
    fontSize: 13,
    fontWeight: '800',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  sampleHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94a3b8',
    marginBottom: 10,
  },
  samplesList: {
    gap: 10,
  },
  sampleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F1626',
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    gap: 12,
  },
  sampleThumb: {
    width: 52,
    height: 52,
    borderRadius: 12,
  },
  sampleInfo: {
    flex: 1,
  },
  sampleTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  sampleBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  loadText: {
    fontSize: 11,
    color: '#818cf8',
    fontWeight: '700',
  },
  sampleDesc: {
    fontSize: 11,
    color: '#94a3b8',
  },
});
