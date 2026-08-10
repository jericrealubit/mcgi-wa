"use client"

import { useCallback, useState } from "react"
import { Scanner, type IDetectedBarcode } from "@yudiel/react-qr-scanner"
import { CameraOff } from "lucide-react"

import { Button } from "@/components/ui/button"
import { parseScannedId } from "@/lib/mobile"

/**
 * Camera view for step 3.1 — reads the QR on the member's physical ID.
 * Payload is {"publicDigitalId":"M21060436E"}; parseScannedId also tolerates
 * a bare ID string in case a different badge batch encodes it that way.
 *
 * Two audiences share this camera: a member registering themselves, and staff
 * scanning a queue at /admin/check-in. The behaviour is identical for both, so
 * the difference is carried by the three copy props below — each defaulted to
 * the member-facing wording this component shipped with. Nothing about the
 * scanning itself is configurable; keep it that way.
 */
export function IdScanner({
  onDetected,
  onCancel,
  idleHint = "Point your camera at the QR code on your ID.",
  manualFallbackLabel = "your mobile number",
  cancelLabel = "Cancel",
}: {
  onDetected: (publicDigitalId: string) => void
  onCancel: () => void
  /** Line under the camera when nothing is wrong. */
  idleHint?: string
  /**
   * What the input below the camera is, named in the two failure messages.
   * The member flow falls back to a mobile number; staff type a member ID.
   */
  manualFallbackLabel?: string
  /** The escape hatch reads as "Cancel" mid-registration, "Stop camera" at a door. */
  cancelLabel?: string
}) {
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [unreadable, setUnreadable] = useState(false)

  const handleScan = useCallback(
    (codes: IDetectedBarcode[]) => {
      const raw = codes[0]?.rawValue
      if (!raw) return

      const id = parseScannedId(raw)

      if (!id) {
        setUnreadable(true)
        return
      }

      setUnreadable(false)
      onDetected(id)
    },
    [onDetected]
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-lg border bg-black">
        {cameraError ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <CameraOff className="size-6 text-muted-foreground" />
            <p className="text-sm text-white">{cameraError}</p>
            <p className="text-xs text-white/70">
              Allow camera access, or enter {manualFallbackLabel} below instead.
            </p>
          </div>
        ) : (
          <Scanner
            onScan={handleScan}
            onError={() =>
              setCameraError("We couldn't start the camera on this device.")
            }
            formats={["qr_code"]}
            scanDelay={400}
            components={{ finder: true }}
            constraints={{ facingMode: "environment" }}
            styles={{ container: { width: "100%" } }}
          />
        )}
      </div>

      <p
        className="text-center text-sm text-muted-foreground"
        aria-live="polite"
      >
        {unreadable
          ? `That code isn't a member ID. Try again, or enter ${manualFallbackLabel} below.`
          : idleHint}
      </p>

      <Button variant="outline" size="lg" onClick={onCancel} className="w-full">
        {cancelLabel}
      </Button>
    </div>
  )
}
