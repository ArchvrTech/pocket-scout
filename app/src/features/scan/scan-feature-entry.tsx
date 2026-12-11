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
      setError('Paste a Solana token address (mint) to check first.')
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
      setError(err instanceof Error ? err.message : 'Server unreachable. Try again.')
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
            Paste a Solana token address (mint) or scan its QR code, then check whether its pool passes screening.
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
          placeholder="Token address, e.g. 7jHGjfwer6d7eMjvPuHJdxpRxsQk7TDZ7BxVyHEFpump"
          value={address}
        />
        {error ? <Text className="text-sm text-red-600 dark:text-red-400">{error}</Text> : null}
        <View className="gap-3">
          <Button isDisabled={!address.trim() || isLoading} onPress={() => void submit(address)}>
            {isLoading ? 'Checking...' : 'Check'}
          </Button>
          <Button variant="outline" onPress={() => void openCamera()}>
            Scan QR
          </Button>
        </View>
      </Card>

      {showCamera && permission?.granted ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Title className="text-xl font-bold">Scan QR</Card.Title>
            <Card.Description className="leading-relaxed">
              Point the camera at a QR code containing a token address.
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
            Close camera
          </Button>
        </Card>
      ) : null}

      {cameraDenied ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Title className="text-xl font-bold">Camera permission denied</Card.Title>
            <Card.Description className="leading-relaxed">
              Without camera permission, QR codes cannot be scanned. You can still paste a token address manually above, or
              enable camera permission for this app in your phone settings and try again.
            </Card.Description>
          </Card.Body>
          <Button variant="outline" onPress={() => void openCamera()}>
            Ask for permission again
          </Button>
        </Card>
      ) : null}
    </>
  )
}
