import Ionicons from '@expo/vector-icons/Ionicons'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Input } from 'heroui-native/input'
import { useRef, useState } from 'react'
import { Text, View } from 'react-native'

import { scanToken } from '@/features/scout/data-access/api'
import { useTheme } from '@/features/shell/data-access/use-theme'

// Scan card only (no page wrapper) — composed with the feed inside one
// ShellUiPage on the Scout tab. Behaviour unchanged from ScanFeatureEntry.
export function ScanCard() {
  const router = useRouter()
  const { tintColor } = useTheme()
  const [permission, requestPermission] = useCameraPermissions()
  const [address, setAddress] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [showCamera, setShowCamera] = useState(false)
  const [cameraDenied, setCameraDenied] = useState(false)
  const scannedRef = useRef(false)

  async function submit(value: string) {
    const trimmed = value.trim()
    if (!trimmed) {
      setError('Tempel dulu address token Solana (mint) yang mau dicek.')
      return
    }
    setError(null)
    setIsLoading(true)
    try {
      // Validate reachability + address first; the verdict screen re-fetches
      // the live result itself (scanToken returns a verdict even on 404).
      await scanToken(trimmed)
      router.push({ params: { mint: trimmed }, pathname: '/verdict' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Server tidak terjangkau. Coba lagi.')
    } finally {
      setIsLoading(false)
    }
  }

  async function openCamera() {
    scannedRef.current = false
    if (!permission?.granted) {
      const result = await requestPermission()
      if (!result.granted) {
        setCameraDenied(true)
        return
      }
    }
    setCameraDenied(false)
    setShowCamera(true)
  }

  function handleBarcodeScanned({ data }: { data: string }) {
    if (scannedRef.current) {
      return
    }
    scannedRef.current = true
    const scanned = data.trim()
    setShowCamera(false)
    setAddress(scanned)
    void submit(scanned)
  }

  return (
    <>
      <Card className="gap-4 p-5">
        <Card.Body className="gap-1">
          <View className="flex-row items-center gap-2">
            <Ionicons color={tintColor} name="scan-outline" size={22} />
            <Card.Title className="text-xl font-bold">Scan Token</Card.Title>
          </View>
          <Card.Description className="leading-relaxed">
            Tempel address token Solana (mint) atau pindai QR-nya, lalu cek apakah pool-nya lolos screening.
          </Card.Description>
        </Card.Body>
        <Input
          autoCapitalize="none"
          autoCorrect={false}
          editable={!isLoading}
          onChangeText={(value) => {
            setAddress(value)
            setError(null)
          }}
          placeholder="Address token, contoh: 7jHGjfwer6d7eMjvPuHJdxpRxsQk7TDZ7BxVyHEFpump"
          value={address}
        />
        {error ? <Text className="text-sm text-red-600 dark:text-red-400">{error}</Text> : null}
        <View className="gap-3">
          <Button isDisabled={!address.trim() || isLoading} onPress={() => void submit(address)}>
            {isLoading ? 'Mengecek...' : 'Cek'}
          </Button>
          <Button variant="outline" onPress={() => void openCamera()}>
            Scan QR
          </Button>
        </View>
      </Card>

      {showCamera && permission?.granted ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Title className="text-xl font-bold">Pindai QR</Card.Title>
            <Card.Description className="leading-relaxed">
              Arahkan kamera ke QR code yang berisi address token.
            </Card.Description>
          </Card.Body>
          <CameraView
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            className="h-80 w-full overflow-hidden rounded-2xl"
            facing="back"
            onBarcodeScanned={handleBarcodeScanned}
          />
          <Button
            variant="ghost"
            onPress={() => {
              setShowCamera(false)
            }}
          >
            Tutup kamera
          </Button>
        </Card>
      ) : null}

      {cameraDenied ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Title className="text-xl font-bold">Izin kamera ditolak</Card.Title>
            <Card.Description className="leading-relaxed">
              Tanpa izin kamera, QR tidak bisa dipindai. Kamu tetap bisa tempel address token manual di atas, atau
              aktifkan izin kamera untuk aplikasi ini di Pengaturan HP lalu coba lagi.
            </Card.Description>
          </Card.Body>
          <Button variant="outline" onPress={() => void openCamera()}>
            Coba minta izin lagi
          </Button>
        </Card>
      ) : null}
    </>
  )
}
